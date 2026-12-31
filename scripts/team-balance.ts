// 試合のバランスの確認用（第5段階 4）：実際に育てたチームと、相手校（makeSchoolPlayers）の試合で測る。直さずに数値だけ見る。
// 育てたチームは trait-census.ts を SQUADS=1 で回して書き出したファイル（各年の春高予選の前の部員）。
//   npx tsx scripts/team-balance.ts [male|female] [stats|gap|ability|trait|strength] [量] [何番目の組/組の数（例 1/2。分けて並べて回す）] ファイル…
//   stats：同じ強さの相手との試合の数値（量＝1チームあたりのセット数）
//   gap：相手との強さの差ごとの、得点率・セットと試合の勝率（量＝1チーム・1つの差あたりの試合数。環境変数 GAPS で差を選ぶ）
//   ability：能力を +10 した時の得点率の差（量＝1チームあたりのラリー数）
//   trait：特能を持たせた時の得点率の差（同じ。環境変数 TRAITS で特能を選ぶ）
//   strength：育てたチームの強さと能力（年ごと）
import { readFileSync } from 'node:fs';
import { autoLineup, makeSchoolPlayers, randomTactics, teamStrength } from '../src/grow/school';
import { runMatch } from '../src/grow/matchplay';
import { SetGame } from '../src/sim/match';
import { simulateRally } from '../src/sim/rally';
import { Rng } from '../src/sim/rng';
import { rotate } from '../src/sim/sample';
import { defaultHolders, hasTrait, TRAITS } from '../src/sim/traits';
import type { Gender, Player, Role, TeamState, TrainKey } from '../src/sim/types';
import { balanceStats } from './balance-stats';

const [, , gArg, mode, nArg, partArg, ...files] = process.argv;
const g = gArg as Gender;
const N = Number(nArg);
const [part, parts] = (partArg || '1/1').split('/').map(Number);
interface Squad { seed: number; year: number; rep: number; players: Player[] }
const all = files.flatMap(f => (JSON.parse(readFileSync(f, 'utf8')) as { squads: Squad[] }).squads)
  .map(s => ({ ...s, players: s.players.map(p => ({ ...p, condition: 0 })) }));
// 測るのは、部員が全員育てた選手になる3年目から
const squads = all.filter(s => s.year >= 3).filter((_, i) => i % parts === part - 1);
const name = g === 'male' ? '男子' : '女子';
const KEYS: TrainKey[] = ['jump', 'power', 'speed', 'technique', 'block', 'stamina'];
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const err = (a: number[]) => { const m = mean(a); return 2 * Math.sqrt(mean(a.map(x => (x - m) ** 2)) / Math.max(1, a.length)); };
const pt = (x: number) => `${x >= 0 ? '+' : ''}${(100 * x).toFixed(2)}`;

/** その部員のチーム（A）と、強さの差が gap の相手（B） */
function pair(s: Squad, k: number, gap = 0) {
  const seed = s.seed * 1000 + s.year * 100 + k;
  const strength = Math.max(20, Math.min(90, teamStrength(s.players) + gap));
  const A = autoLineup(s.players, 'A', randomTactics(new Rng(seed + 7)));
  const B = autoLineup(makeSchoolPlayers({ id: 'opp', strength }, g, seed, 1), 'B', randomTactics(new Rng(seed + 13)));
  return { A, B, seed };
}

const change = (f: (p: Player, role: Role) => Player) => (t: TeamState): TeamState => ({
  ...t, rotation: t.rotation.map(s => ({ ...s, player: f(s.player, s.role) })), libero: t.libero ? f(t.libero, 'L') : t.libero,
});
/** 調子をばらけさせる（安定感など、調子に効くものも測るため） */
const withCondition = (t: TeamState, seed: number): TeamState => {
  const rng = new Rng(seed);
  return change(p => ({ ...p, condition: Math.round(rng.range(-2.4, 2.4)) }))(t);
};
/** 変える前の結果（何度も使うので覚えておく） */
const baseWins = new Map<string, boolean>();
/** 同じ種で、変える前と後の得点率を比べる（1チームごとの差を返す） */
function compare(mod: (t: TeamState) => TeamState): number[] {
  return squads.map((s, i) => {
    const { A, B, seed } = pair(s, i);
    const A0 = withCondition(A.team, seed + 1), A1 = mod(A0), B0 = withCondition(B.team, seed + 2);
    let d = 0;
    for (let r = 1; r <= N; r++) {
      let a0 = A0, a1 = A1, b = B0;
      for (let k = 0; k < r % 6; k++) { a0 = rotate(a0); a1 = rotate(a1); }
      for (let k = 0; k < (r >> 3) % 6; k++) b = rotate(b);
      const sa = (r * 7) % 25;
      const base = {
        gender: g, serving: (r % 2 ? 'A' : 'B') as 'A' | 'B', seed: s.seed * 1000003 + s.year * 10007 + r,
        context: { setNumber: 1, isFinalSet: false, score: { A: sa, B: Math.max(0, Math.min(24, sa + ((r * 13) % 9) - 4)) }, serveStreak: r % 5, subbedIn: [] as string[] },
      };
      const key = `${s.seed}-${s.year}-${r}`;
      if (!baseWins.has(key)) baseWins.set(key, simulateRally({ ...base, teams: { A: a0, B: b } }).winner === 'A');
      d += (simulateRally({ ...base, teams: { A: a1, B: b } }).winner === 'A' ? 1 : 0) - (baseWins.get(key) ? 1 : 0);
    }
    return d / N;
  });
}
/** 分けて回した結果を合わせられるよう、数も出す：名前｜差｜ばらつき｜チーム数 */
const row = (label: string, d: number[]) => console.log(`${label}｜${pt(mean(d))}｜±${(100 * err(d)).toFixed(2)}｜${d.length}`);

if (mode === 'strength') {
  for (let y = 1; y <= Math.max(...all.map(s => s.year)); y++) {
    const ss = all.filter(s => s.year === y).map(s => s.players);
    const st = ss.map(teamStrength).sort((a, b) => a - b);
    const starters = ss.map(p => autoLineup(p, '', { attack: 'balance', block: 'spread', receive: 'back' }).team).flatMap(t => [...t.rotation.map(r => r.player), ...(t.libero ? [t.libero] : [])]);
    console.log(`${name}${y}年目　強さ 平均${mean(st).toFixed(1)}（${st[0].toFixed(0)}〜${st[st.length - 1].toFixed(0)}）　先発の能力 ${KEYS.map(k => `${k} ${mean(starters.map(p => p[k])).toFixed(0)}`).join(' ')}　特能 ${mean(starters.map(p => p.traits.length)).toFixed(1)}個`);
  }
} else if (mode === 'stats') {
  const st = balanceStats(true);
  let win = 0, sets = 0, pa = 0, pb = 0;
  squads.forEach(s => {
    for (let k = 0; k < N; k++) {
      const { A, B, seed } = pair(s, k);
      const set = new SetGame({ gender: g, seed, serving: k % 2 ? 'A' : 'B', teams: { A: A.team, B: B.team }, bench: { A: A.bench, B: B.bench } });
      while (!set.over) st.one(set.next().rec);
      sets++; if (set.score.A > set.score.B) win++;
      pa += set.score.A; pb += set.score.B;
    }
  });
  st.print(`${name}：育てたチーム（3年目から、${squads.length}チーム）と同じ強さの相手　${sets}セット`);
  console.log(`育てた側のセットの勝率 ${(100 * win / sets).toFixed(1)}%　得点率 ${(100 * pa / (pa + pb)).toFixed(1)}%`);
} else if (mode === 'gap') {
  for (const gap of (process.env.GAPS ?? '-15,-10,-5,0,5,10,15').split(',').map(Number)) {
    let m = 0, w = 0, sets = 0, sw = 0, pa = 0, pb = 0;
    squads.forEach(s => {
      for (let k = 0; k < N; k++) {
        const { A, B, seed } = pair(s, k, -gap);
        const r = runMatch({ gender: g, bestOf: 3, seed, teams: { A: A.team, B: B.team }, bench: { A: A.bench, B: B.bench } });
        m++; if (r.winner === 'A') w++;
        for (const x of r.results) { sets++; if (x.A > x.B) sw++; pa += x.A; pb += x.B; }
      }
    });
    console.log(`${name}｜育てた側が ${gap >= 0 ? '+' : ''}${gap}｜${m}試合｜得点率 ${(100 * pa / (pa + pb)).toFixed(1)}%｜セット ${(100 * sw / sets).toFixed(0)}%｜試合 ${(100 * w / m).toFixed(0)}%`);
  }
} else if (mode === 'ability') {
  const up = (k: TrainKey, roles?: Role[]) => change((p, role) => (!roles || roles.includes(role) ? { ...p, [k]: p[k] + 10 } : p));
  for (const k of KEYS) if (k !== 'stamina') row(`全員 ${k}`, compare(up(k)));
  row('全員 height+5cm', compare(change(p => ({ ...p, height: p.height + 5 }))));
  for (const k of ['power', 'technique', 'jump'] as const) row(`打つ選手（OH・OP・MB） ${k}`, compare(up(k, ['OH', 'OP', 'MB'])));
  row('セッター technique', compare(up('technique', ['S'])));
  row('リベロ technique', compare(up('technique', ['L'])));
  row('リベロ speed', compare(up('speed', ['L'])));
} else if (mode === 'trait') {
  const ids = (process.env.TRAITS ?? 'brute,finesse,activeDefense,passiveDefense,straightPref,crossPref,clutch,stable,showman,digger,quickHit,defenseCore,backAttack,dump,broad,rebound').split(',');
  for (const id of ids) {
    const roles = defaultHolders(TRAITS[id]);
    row(TRAITS[id].name, compare(change((p, role) => (roles.includes(role) && !hasTrait(p, id) ? { ...p, traits: [...p.traits, id] } : p))));
  }
}
