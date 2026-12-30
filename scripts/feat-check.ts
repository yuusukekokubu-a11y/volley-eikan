// 試合の活躍の確認用：特能を覚えるきっかけの活躍（constants.ts の FEATS）が、1試合でどのくらい起きるかを数える（男女別）。
// 同じ強さの学校どうしの3セットマッチ。割合は、その位置で2セット以上出て、その特能をこれから覚えられる選手のうち、条件を満たした選手。
//   npx tsx scripts/feat-check.ts [試合数（既定 60）] [male|female|both] [強さ（既定 54）] [raw＝数そのものの分布も出す]
import { FEATS, GOLD_FEATS } from '../src/grow/constants';
import { canLearn } from '../src/grow/learn';
import { featOk } from '../src/grow/feats';
import { autoLineup, makeSchoolPlayers, randomTactics } from '../src/grow/school';
import { runMatch } from '../src/grow/matchplay';
import { Rng } from '../src/sim/rng';
import { TRAITS } from '../src/sim/traits';
import type { Gender, Role } from '../src/sim/types';

const N = Number(process.argv[2] || 60);
const genders: Gender[] = process.argv[3] === 'male' || process.argv[3] === 'female' ? [process.argv[3]] : ['male', 'female'];
const strength = Number(process.argv[4] || 54);
const raw = process.argv[5] === 'raw';
const ROLES: Role[] = ['S', 'OH', 'MB', 'OP', 'L'];

for (const g of genders) {
  const n: Partial<Record<Role, number>> = {};
  const hit: Record<string, Partial<Record<Role, number>>> = {}, base: typeof hit = {};
  const dist: Record<string, Partial<Record<Role, number[]>>> = {};
  let subs = 0;
  const seen: Record<string, number> = {};
  for (let s = 1; s <= N; s++) {
    const mk = (id: string, i: number) => autoLineup(makeSchoolPlayers({ id, strength }, g, s * 10 + i, 1), id, randomTactics(new Rng(s * 3 + i)));
    const a = mk('a', 1), b = mk('b', 2);
    const m = runMatch({ gender: g, bestOf: 3, seed: s, teams: { A: a.team, B: b.team }, bench: { A: a.bench, B: b.bench } });
    const lines = m.lines;
    const all = new Map([a, b].flatMap(x => [...x.team.rotation.map(r => r.player), ...(x.team.libero ? [x.team.libero] : []), ...x.bench]).map(p => [p.id, p]));
    for (const side of ['a', 'b']) {
      const own = Object.fromEntries(Object.entries(lines).filter(([id]) => id.startsWith(`${side}-`)));
      for (const [id, l] of Object.entries(own)) {
        const role = (Object.entries(l.roles) as [Role, number][]).sort((x, y) => y[1] - x[1])[0][0];
        if (l.feats?.subServeRun !== undefined) { subs++; seen[`途中出場${l.feats.subServeRun}`] = (seen[`途中出場${l.feats.subServeRun}`] ?? 0) + 1; }
        if (l.sets < 2) continue;
        n[role] = (n[role] ?? 0) + 1;
        for (const [k, v] of Object.entries(l.feats ?? {})) { const h = ((dist[k] ??= {})[role] ??= []); h[v] = (h[v] ?? 0) + 1; }
        for (const [name, list] of [['青', FEATS], ['金', GOLD_FEATS]] as const) {
          for (const [t, f] of Object.entries(list)) {
            if (!canLearn(all.get(id)!, t)) continue;
            const d = (base[`${name}:${t}`] ??= {}); d[role] = (d[role] ?? 0) + 1;
            if (featOk(f, id, own, m.winner === (side === 'a' ? 'A' : 'B'))) { const h = (hit[`${name}:${t}`] ??= {}); h[role] = (h[role] ?? 0) + 1; }
          }
        }
      }
    }
  }
  console.log(`== ${g === 'male' ? '男子' : '女子'}（${N}試合）　途中出場でサーブを打った選手 ${subs}人 ${JSON.stringify(seen)}`);
  for (const [name, list] of [['青', FEATS], ['金', GOLD_FEATS]] as const) {
    for (const t of Object.keys(list)) console.log(`${name}｜${TRAITS[t].name}｜${ROLES.map(r => { const d = base[`${name}:${t}`]?.[r]; return `${r} ${d ? `${(100 * (hit[`${name}:${t}`]?.[r] ?? 0) / d).toFixed(0)}%` : '－'}`; }).join('　')}`);
  }
  if (raw) for (const k of Object.keys(dist).sort()) {
    console.log(k.padEnd(14), ROLES.map(r => {
      const h = dist[k][r] ?? []; let tot = 0; const out: string[] = [];
      for (let i = h.length - 1; i >= 1; i--) { tot += h[i] ?? 0; const v = 100 * tot / (n[r] ?? 1); if (v >= 1 && v <= 60) out.unshift(`${i}:${v.toFixed(0)}`); }
      return `${r}[${out.join(' ')}]`;
    }).join(' '));
  }
}
