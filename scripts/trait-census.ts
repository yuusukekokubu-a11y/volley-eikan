// 特能の偏りの確認用：何年分かを自動で回して、特能ごとに持っている選手の数と、特能の付き方（入学時・合宿・特訓など）を数える。
// 進め方は grow-career.ts の「指示あり・機材を買う」と同じ。選択肢はいつも1つ目を選ぶ（特訓も1つ目の選手・1つ目の特能）。
// 自チーム：入学から卒業まで3年間いた選手の、卒業した時の特能。相手校：県内31校と本戦の31校の登録選手。
// お金の使い方：both＝年の始めに機材、残りで本（既定）／gear＝機材がそろうまで本を買わない／book＝本を先に買う
//   npx tsx scripts/trait-census.ts [種の数] [年数] [male|female] [both|gear|book] [始めの種] [書き出すファイル]
//   環境変数 SQUADS=1 を付けると、各年の春高予選の前（10月の終わり）の部員も書き出す（team-balance.ts で使う）
//   分けて並べて回し、合わせる時：npx tsx scripts/trait-census.ts 0 [年数] [male|female] merge ファイル…

import { readFileSync, writeFileSync } from 'node:fs';
import { bookPrice } from '../src/grow/books';
import { Career } from '../src/grow/career';
import { EQUIPMENT } from '../src/grow/practice';
import { MONEY } from '../src/grow/constants';
import { bestRole, enroll } from '../src/grow/roster';
import { makeNationals, makeSchoolPlayers, type School } from '../src/grow/school';
import { autoCard, finishStep, useQuickBouts } from '../src/grow/season';
import { Rng } from '../src/sim/rng';
import { TRAITS, type TraitDef } from '../src/sim/traits';
import type { Gender, Player, Role, Squad, TrainKey } from '../src/sim/types';

useQuickBouts();
const SEEDS = Number(process.argv[2] || 30);
const YEARS = Number(process.argv[3] || 6);
const GENDER = (process.argv[4] || 'male') as Gender;
const MODE = process.argv[5] || 'both';
const FROM = Number(process.argv[6] || 1);
const OUT = process.argv[7];
const MERGE = MODE === 'merge' ? process.argv.slice(6) : [];
type Holder = { role: Role; traits: string[] };
const FOCUS: Record<Role, TrainKey> = { S: 'technique', OH: 'power', MB: 'block', OP: 'jump', L: 'speed' };

function startSquad(seed: number): Squad {
  const sq: Squad = { players: [], captainId: null };
  const rng = new Rng(seed * 17 + 5);
  enroll(sq, -1, GENDER, rng);
  enroll(sq, 0, GENDER, rng);
  return sq;
}

const colorOf = (d: TraitDef) => (d.kind === 'stat' ? { blue: '青', red: '赤', gold: '金', other: '他' }[d.color] : d.kind === 'style' ? '緑' : '解禁');
const rolesOk = (d: TraitDef, r: Role) => !d.roles || d.roles.includes(r);

// ---- 自チーム ----
interface YearMoney { income: number; gear: number; books: number; shown: number; unusable: number; bought: number; missed: number; ob: number; wins: number; matches: number }
interface Data { teams: number; grads: Holder[]; pref: Holder[]; nat: Holder[]; route: Record<string, number>; gains: Record<string, Record<string, number>>; trained: number; money: YearMoney[]; squads: { seed: number; year: number; rep: number; players: Player[] }[] }
const data: Data = { squads: [], teams: 0, grads: [], pref: [], nat: [], route: {}, gains: {}, trained: 0, money: Array.from({ length: YEARS }, () => ({ income: 0, gear: 0, books: 0, shown: 0, unusable: 0, bought: 0, missed: 0, ob: 0, wins: 0, matches: 0 })) };

function runTeam(seed: number) {
  data.teams++;
  const c = new Career({ seed, squad: startSquad(seed), gender: GENDER });
  const known = new Map<string, Set<string>>();
  // 前に見た時から増えた特能を数える
  const scan = (how: string) => {
    for (const p of c.season.squad.players) {
      const old = known.get(p.id);
      for (const id of p.traits) {
        if (old?.has(id)) continue;
        const color = colorOf(TRAITS[id]);
        const by = !old ? '入学時' : how === '試合' && color === '金' ? '本戦' : how;
        const k = `${by}・${color}`;
        data.route[k] = (data.route[k] ?? 0) + 1;
        if (by !== '入学時') { const g = (data.gains[id] ??= {}); g[by] = (g[by] ?? 0) + 1; }
      }
      known.set(p.id, new Set(p.traits));
    }
  };
  const lib = c.library;
  let shelf: string[] = [], seenOwned = 0;
  for (let y = 0; y < YEARS; y++) {
    const M = data.money[y];
    const before = y > 0 ? c.season.money : 0;
    if (y > 0) c.nextYear();
    const s = c.season;
    let spent = 0;
    const gear = () => {
      for (const eq of [...EQUIPMENT].sort((a, b) => (a.equipment === 'basic' ? 0 : 1) - (b.equipment === 'basic' ? 0 : 1))) {
        const price = MONEY.price[eq.equipment as 'basic' | 'advanced'];
        if (!s.equipment.includes(eq.id) && s.money >= price) { s.buy(eq.id); spent += price; M.gear += price; }
      }
    };
    // 本を使う：使える選手のうち、いちばん下の学年の、体力も能力も見ずに最初の1人
    const use = (id: string, how: string) => {
      const to = [...s.bookTargets(id)].sort((a, b) => b.enrollYear - a.enrollYear)[0];
      if (!to) return false;
      s.useBook(id, to.id);
      scan(how);
      return true;
    };
    const books = () => {
      // OBがくれた本
      if (lib.owned.length > seenOwned) M.ob += lib.owned.length - seenOwned;
      for (const id of [...lib.owned]) use(id, '本（OB）');
      seenOwned = lib.owned.length;
      // 買い物：入れ替わった時に、前の棚で買えずに残った本を数える
      if (lib.shelf.some(id => !shelf.includes(id)) || lib.shelf.length > shelf.length) {
        M.missed += shelf.filter(id => s.bookTargets(id).length).length;
        M.shown += lib.shelf.length;
        M.unusable += lib.shelf.filter(id => !s.bookTargets(id).length).length;
      }
      if (MODE === 'gear' && s.equipment.length < EQUIPMENT.length) { shelf = [...lib.shelf]; return; }
      for (const id of [...lib.shelf].sort((a, b) => bookPrice(b) - bookPrice(a))) {
        if (s.money < bookPrice(id) || !s.bookTargets(id).length) continue;
        s.buyBook(id); spent += bookPrice(id); M.books += bookPrice(id); M.bought++;
        use(id, '本（買い物）');
      }
      shelf = [...lib.shelf];
    };
    if (MODE === 'book') { books(); }
    gear();
    const choose = () => {
      while (s.pending) {
        const special = s.pending.def.special;
        if (special === 'trainingTrait') data.trained++;
        s.choose(0);
        scan(special ? '特訓' : 'イベント');
      }
    };
    let guard = 0, saved = !process.env.SQUADS;
    const wins0 = lib.wins;
    while (!s.over && guard++ < 1000) {
      if (!saved && s.date.month >= 10 && (s.date.month > 10 || s.date.day >= 26)) {
        saved = true;
        data.squads.push({ seed, year: y + 1, rep: s.reputation.points, players: JSON.parse(JSON.stringify(s.squad.players.filter(p => !p.retired))) });
      }
      if (s.practiceOpen) for (const p of s.squad.players) if (!p.retired && p.practice.focus === 'auto') s.setPractice(p.id, { focus: FOCUS[p.practice.position] });
      finishStep(s, s.useCard(autoCard(s)));
      scan('合宿');
      choose();
      if (s.skillOffer) s.answerSkill(null);
      while (s.pendingMatch) { s.playMatch(); M.matches++; scan('試合'); choose(); if (s.skillOffer) s.answerSkill(null); }
      books();
      if (MODE === 'gear') gear();
      if (s.matchChoices) s.chooseMatch(0);
      if (s.matchInvite) s.answerInvite(true);
      if (s.date.month === 3 && s.date.day === 31) break;
    }
    M.wins += lib.wins - wins0;
    M.income += s.money - before + spent;
    data.grads.push(...s.graduates.filter(g => g.enrollYear >= 1).map(g => ({ role: g.role, traits: g.traits })));
  }
}

// ---- 相手校 ----
function runOpponents(seed: number) {
  const c = new Career({ seed: seed + 1000, squad: startSquad(seed), gender: GENDER });
  const gen = (list: School[], out: Holder[]) => list.forEach((s, i) => out.push(...makeSchoolPlayers(s, GENDER, seed * 1000 + i, 1).map(p => ({ role: bestRole(p), traits: p.traits }))));
  gen(c.schools, data.pref);
  gen(makeNationals(new Rng(seed), 31, new Set()), data.nat);
}

if (MERGE.length) {
  for (const f of MERGE) {
    const d = JSON.parse(readFileSync(f, 'utf8')) as Data;
    data.teams += d.teams; data.trained += d.trained;
    data.grads.push(...d.grads); data.pref.push(...d.pref); data.nat.push(...d.nat);
    for (const [k, n] of Object.entries(d.route)) data.route[k] = (data.route[k] ?? 0) + n;
    for (const [t, r] of Object.entries(d.gains)) for (const [k, n] of Object.entries(r)) { const g = (data.gains[t] ??= {}); g[k] = (g[k] ?? 0) + n; }
    d.money.forEach((m, y) => { for (const k of Object.keys(m) as (keyof YearMoney)[]) data.money[y][k] += m[k]; });
  }
} else {
  for (let seed = FROM; seed < FROM + SEEDS; seed++) { runTeam(seed); runOpponents(seed); }
  if (OUT) { writeFileSync(OUT, JSON.stringify(data)); process.exit(0); }
}
const G = data.grads, P = data.pref, N = data.nat;
const pct = (a: number, b: number) => (b ? `${(100 * a / b).toFixed(1)}%` : '－');
const share = (hs: Holder[], d: TraitDef) => { const ok = hs.filter(h => rolesOk(d, h.role)); return pct(ok.filter(h => h.traits.includes(d.id)).length, ok.length); };
const count = (hs: Holder[], c: string) => hs.reduce((n, h) => n + h.traits.filter(id => TRAITS[id] && colorOf(TRAITS[id]) === c).length, 0) / Math.max(1, hs.length);

console.log(`== ${GENDER === 'male' ? '男子' : '女子'}（${data.teams}チーム × ${YEARS}年。3年間いた卒業生 ${G.length}人、県内の相手 ${P.length}人、本戦の相手 ${N.length}人）`);
for (const [name, hs] of [['卒業生', G], ['県内の相手', P], ['本戦の相手', N]] as const) {
  console.log(`${name}：1人あたり ${['青', '赤', '解禁', '緑', '金', '他'].map(c => `${c} ${count(hs, c).toFixed(2)}個`).join('　')}`);
}
const skills = (h: Holder, colors: string[]) => h.traits.filter(id => TRAITS[id] && colors.includes(colorOf(TRAITS[id]))).length;
for (const [name, colors] of [['全部', ['青', '赤', '解禁', '緑', '金', '他']], ['後から覚えるもの（青・解禁・金）', ['青', '解禁', '金']]] as const) {
  console.log(`卒業生の数（${name}）：${[0, 1, 2, 3, 4, 5].map(k => `${k}個${k === 5 ? '以上' : ''} ${pct(G.filter(h => { const n = skills(h, [...colors]); return k === 5 ? n >= 5 : n === k; }).length, G.length)}`).join('　')}`);
}
const ty = data.teams * YEARS;
console.log(`1チーム1年あたりの付いた数：\n  ${Object.entries(data.route).sort().map(([k, n]) => `${k} ${(n / ty).toFixed(2)}`).join('\n  ')}`);
const tr = Object.entries(data.route).filter(([k]) => k.startsWith('特訓')).reduce((x, [, n]) => x + n, 0);
console.log(`特訓：1チーム1年あたり ${(data.trained / ty).toFixed(2)}回、成功 ${pct(tr, data.trained)}`);
console.log('お金（1チームの平均）：年｜試合｜勝ち｜入ったお金｜機材に使った｜本に使った｜並んだ本｜うち使える選手がいない｜買った本｜買えずに入れ替わった本｜OBの本');
const man = (v: number) => `${(v / data.teams / 10000).toFixed(1)}万`;
data.money.forEach((m, y) => console.log(`${y + 1}年目｜${[m.matches, m.wins].map(v => (v / data.teams).toFixed(1)).join('｜')}｜${man(m.income)}｜${man(m.gear)}｜${man(m.books)}｜${[m.shown, m.unusable, m.bought, m.missed, m.ob].map(v => (v / data.teams).toFixed(2)).join('｜')}`));
const HOW = ['合宿', '特訓', '試合', '本戦', '本（買い物）', '本（OB）'];
console.log(`特能｜色｜卒業生｜県内の相手｜本戦の相手（その特能を持てるポジションの選手のうち、持っている割合）｜${HOW.join('｜')}（全チームの合計の数）`);
const rows = Object.values(TRAITS).map(d => ({ d, g: G.filter(h => h.traits.includes(d.id)).length / Math.max(1, G.filter(h => rolesOk(d, h.role)).length) }));
for (const { d } of rows.sort((x, y) => y.g - x.g)) console.log(`${d.name}｜${colorOf(d)}｜${share(G, d)}｜${share(P, d)}｜${share(N, d)}｜${HOW.map(h => data.gains[d.id]?.[h] ?? 0).join('｜')}`);
