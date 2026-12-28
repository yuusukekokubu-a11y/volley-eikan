// 特能の偏りの確認用：何年分かを自動で回して、特能ごとに持っている選手の数と、特能の付き方（入学時・合宿・特訓など）を数える。
// 進め方は grow-career.ts の「指示あり・機材を買う」と同じ。選択肢はいつも1つ目を選ぶ（特訓も1つ目の選手・1つ目の特能）。
// 自チーム：入学から卒業まで3年間いた選手の、卒業した時の特能。相手校：県内31校と本戦の31校の登録選手。
//   npx tsx scripts/trait-census.ts [種の数] [年数] [male|female]

import { Career } from '../src/grow/career';
import { EQUIPMENT } from '../src/grow/practice';
import { MONEY } from '../src/grow/constants';
import { bestRole, enroll, type Graduate } from '../src/grow/roster';
import { makeNationals, makeSchoolPlayers, type School } from '../src/grow/school';
import { autoCard, finishStep, useQuickBouts } from '../src/grow/season';
import { Rng } from '../src/sim/rng';
import { TRAITS, type TraitDef } from '../src/sim/traits';
import type { Gender, Player, Role, Squad, TrainKey } from '../src/sim/types';

useQuickBouts();
const SEEDS = Number(process.argv[2] || 30);
const YEARS = Number(process.argv[3] || 6);
const GENDER = (process.argv[4] || 'male') as Gender;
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
const grads: Graduate[] = [];
const route: Record<string, number> = {};
const add = (k: string, n = 1) => { route[k] = (route[k] ?? 0) + n; };
let trained = 0;
for (let seed = 1; seed <= SEEDS; seed++) {
  const c = new Career({ seed, squad: startSquad(seed), gender: GENDER });
  const known = new Map<string, Set<string>>();
  // 前に見た時から増えた特能を数える
  const scan = (how: string) => {
    for (const p of c.season.squad.players) {
      const old = known.get(p.id);
      for (const id of p.traits) if (!old?.has(id)) add(`${old ? how : '入学時'}・${TRAITS[id] ? colorOf(TRAITS[id]) : '?'}`);
      known.set(p.id, new Set(p.traits));
    }
  };
  for (let y = 0; y < YEARS; y++) {
    if (y > 0) c.nextYear();
    const s = c.season;
    for (const eq of [...EQUIPMENT].sort((a, b) => (a.equipment === 'basic' ? 0 : 1) - (b.equipment === 'basic' ? 0 : 1))) {
      if (!s.equipment.includes(eq.id) && s.money >= MONEY.price[eq.equipment as 'basic' | 'advanced']) s.buy(eq.id);
    }
    const choose = () => {
      while (s.pending) {
        const special = s.pending.def.special;
        if (special === 'trainingTrait') trained++;
        s.choose(0);
        scan(special ? '特訓' : 'イベント');
      }
    };
    let guard = 0;
    while (!s.over && guard++ < 1000) {
      if (s.practiceOpen) for (const p of s.squad.players) if (!p.retired && p.practice.focus === 'auto') s.setPractice(p.id, { focus: FOCUS[p.practice.position] });
      finishStep(s, s.useCard(autoCard(s)));
      scan('合宿');
      choose();
      if (s.skillOffer) s.answerSkill(null);
      while (s.pendingMatch) { s.playMatch(); choose(); if (s.skillOffer) s.answerSkill(null); }
      if (s.matchChoices) s.chooseMatch(0);
      if (s.matchInvite) s.answerInvite(true);
      if (s.date.month === 3 && s.date.day === 31) break;
    }
    grads.push(...s.graduates.filter(g => g.enrollYear >= 1 && !grads.includes(g)));
  }
}

// ---- 相手校 ----
const pref: Player[] = [], nat: Player[] = [];
for (let seed = 1; seed <= SEEDS; seed++) {
  const c = new Career({ seed: seed + 1000, squad: startSquad(seed), gender: GENDER });
  const gen = (list: School[], out: Player[]) => list.forEach((s, i) => out.push(...makeSchoolPlayers(s, GENDER, seed * 1000 + i, 1)));
  gen(c.schools, pref);
  gen(makeNationals(new Rng(seed), 31, new Set()), nat);
}

type Holder = { role: Role; traits: string[] };
const G: Holder[] = grads.map(g => ({ role: g.role, traits: g.traits }));
const P: Holder[] = pref.map(p => ({ role: bestRole(p), traits: p.traits }));
const N: Holder[] = nat.map(p => ({ role: bestRole(p), traits: p.traits }));
const pct = (a: number, b: number) => (b ? `${(100 * a / b).toFixed(1)}%` : '－');
const share = (hs: Holder[], d: TraitDef) => { const ok = hs.filter(h => rolesOk(d, h.role)); return pct(ok.filter(h => h.traits.includes(d.id)).length, ok.length); };
const count = (hs: Holder[], c: string) => hs.reduce((n, h) => n + h.traits.filter(id => TRAITS[id] && colorOf(TRAITS[id]) === c).length, 0) / Math.max(1, hs.length);

console.log(`== ${GENDER === 'male' ? '男子' : '女子'}（${SEEDS}チーム × ${YEARS}年。3年間いた卒業生 ${G.length}人、県内の相手 ${P.length}人、本戦の相手 ${N.length}人）`);
for (const [name, hs] of [['卒業生', G], ['県内の相手', P], ['本戦の相手', N]] as const) {
  console.log(`${name}：1人あたり ${['青', '赤', '解禁', '緑', '金', '他'].map(c => `${c} ${count(hs, c).toFixed(2)}個`).join('　')}`);
}
const dist = [0, 1, 2, 3, 4, 5].map(k => pct(G.filter(h => (k === 5 ? h.traits.length >= 5 : h.traits.length === k)).length, G.length));
console.log(`卒業生の特能の数：0個 ${dist[0]}　1個 ${dist[1]}　2個 ${dist[2]}　3個 ${dist[3]}　4個 ${dist[4]}　5個以上 ${dist[5]}`);
const ty = SEEDS * YEARS;
console.log(`1チーム1年あたりの付いた数：${Object.entries(route).sort().map(([k, n]) => `${k} ${(n / ty).toFixed(2)}`).join('　')}`);
const tr = Object.entries(route).filter(([k]) => k.startsWith('特訓')).reduce((a, [, n]) => a + n, 0);
console.log(`特訓：1チーム1年あたり ${(trained / ty).toFixed(2)}回、成功 ${pct(tr, trained)}`);
console.log('特能｜色｜卒業生｜県内の相手｜本戦の相手（その特能を持てるポジションの選手のうち、持っている割合）');
const rows = Object.values(TRAITS).map(d => ({ d, g: G.filter(h => h.traits.includes(d.id)).length / Math.max(1, G.filter(h => rolesOk(d, h.role)).length) }));
for (const { d } of rows.sort((a, b) => b.g - a.g)) console.log(`${d.name}｜${colorOf(d)}｜${share(G, d)}｜${share(P, d)}｜${share(N, d)}`);
