// 相手校の自動生成と、部員から試合の並びを決める仕組み。描画は知らない。
// 県内の学校は育成全体（Career）で一度作り、毎年同じ学校を使う（強さは成績で少しずつ変わる）。
// 本戦の相手（他県の代表）と練習試合の相手は、その都度作る。

import { LOOK_VERSION, makeLook } from '../sim/look';
import { OPPONENT_TRAITS, SCHOOLS, SQUAD_LIMIT, TRAIT_EASE } from './constants';
import { canLearn, GOLDS, LEARNABLE, rollPersonality } from './learn';
import { schoolRank } from './reputation';
import { bestRole } from './roster';
import { SURNAMES } from './names';
import { pickByEase } from './traitEase';
import { PREFECTURES, prefectureById } from './prefectures';
import { makePlayer } from '../sim/sample';
import { Rng } from '../sim/rng';
import { gainTrait, TRAITS } from '../sim/traits';
import { aptitudeFactor } from '../sim/ability';
import type { Gender, LineupSlot, Player, Role, Tactics, TeamState, TrainKey } from '../sim/types';

/** 学校（自チーム以外） */
export interface School {
  id: string;
  name: string;
  /** 強さ＝選手の能力の平均の目安（0〜100）。段階は能力と同じ（S〜G） */
  strength: number;
  /** 作った時の強さ（成績で動いても、ここへ少しずつ戻る） */
  base: number;
}

const KEYS: TrainKey[] = ['jump', 'power', 'speed', 'technique', 'block', 'stamina'];

/** 地名から学校の名前を作る。地名が足りない時は「〇〇東」「〇〇中央」などの形も使う。used の名前は避ける */
export function schoolNames(rng: Rng, places: string[], n: number, used: Set<string> = new Set()): string[] {
  const shuffled = [...places];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng.range(0, i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const out: string[] = [];
  const add = (name: string) => { if (out.length < n && !used.has(name) && !out.includes(name)) out.push(name); };
  for (const p of shuffled) add(`${p}高校`);
  for (const suffix of SCHOOLS.nameSuffixes) for (const p of shuffled) add(`${p}${suffix}高校`);
  return out;
}

/** 県内の学校を作る（自チームを除く31校）。名前はその県の地名から。名門は少なく、中堅・弱小が多い */
export function makePrefecture(seed: number, prefectureId = 'tokyo'): School[] {
  const rng = new Rng(seed * 53 + 11);
  const names = schoolNames(rng, prefectureById(prefectureId).places, 31);
  const out: School[] = [];
  for (const band of SCHOOLS.bands) {
    for (let i = 0; i < band.count; i++) {
      const s = Math.round((band.strength + rng.normal() * SCHOOLS.spread) * 10) / 10;
      out.push({ id: `pref${out.length + 1}`, name: names[out.length], strength: s, base: s });
    }
  }
  return out;
}

/** 本戦の相手（他県の代表）を作る。名前はそれぞれの県の地名から（県の名前も添える） */
export function makeNationals(rng: Rng, n: number, used: Set<string>, ownPrefectureId = 'tokyo'): School[] {
  const others = PREFECTURES.filter(p => p.id !== ownPrefectureId);
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(rng.range(0, i + 1));
    [others[i], others[j]] = [others[j], others[i]];
  }
  const out: School[] = [];
  for (let i = 0; i < n; i++) {
    const pref = others[i % others.length];
    const s = Math.round(rng.range(SCHOOLS.national.min, SCHOOLS.national.max) * 10) / 10;
    const [name] = schoolNames(rng, pref.places, 1, used);
    used.add(name);
    out.push({ id: `nat${i + 1}`, name: `${name}（${pref.name.replace(/[都府県]$/, '')}）`, strength: s, base: s });
  }
  return out;
}

/** 学校の部員（登録の人数分）を作る。同じ seed なら同じ部員 */
/** lookVersion：見た目を決める部品の一覧の版（その年度の初めの版。部品を足しても、その年の見た目は変わらない） */
export function makeSchoolPlayers(school: { id: string; strength: number }, gender: Gender, seed: number, year: number, lookVersion = LOOK_VERSION): Player[] {
  const rng = new Rng(seed);
  const roles: Role[] = ['S', 'OH', 'MB', 'OP', 'OH', 'MB', 'L', 'S', 'OH', 'MB', 'OH', 'L'];
  const out: Player[] = [];
  roles.slice(0, SQUAD_LIMIT.size).forEach((role, i) => {
    // 控えほど少し弱い
    const avg = school.strength - (i >= 7 ? SCHOOLS.benchGap : 0);
    const p = makePlayer(rng, `${school.id}-${i + 1}`, i + 1, role, gender, avg);
    p.look = makeLook(`${school.id}-${year}-${i + 1}`, gender, lookVersion);
    // 6能力の平均が avg（＋ばらつき）になるように全体をずらす（位置ごとの得意・不得意の形は残す）
    const target = avg + rng.normal() * SCHOOLS.playerSpread;
    const shift = target - KEYS.reduce((x, k) => x + p[k], 0) / KEYS.length;
    for (const k of KEYS) p[k] = Math.round(Math.max(1, Math.min(99, p[k] + shift)));
    // 名前は新入生と同じ名字の一覧から（チームの中でかぶらないもの優先）
    const names = new Set(out.map(x => x.name));
    let name = rng.pick(SURNAMES);
    for (let k = 0; k < 20 && names.has(name); k++) name = rng.pick(SURNAMES);
    p.name = name;
    p.enrollYear = year - Math.min(2, Math.floor(rng.range(0, 3)));
    // 特能：強い学校ほど、解禁型・サーブの◎・金特を持ちやすく、青が多い
    p.traits = [];
    const rank = schoolRank(school.strength);
    const tierChance = (tier: number) => tier > 0 && rng.chance(TRAIT_EASE.chance[tier - 1]);
    for (const id of ['jumpFloat', 'spikeServe', 'backAttack', 'broad', 'dump', 'rebound'] as const) {
      if (canLearn(p, id, role) && tierChance(OPPONENT_TRAITS[id][rank])) gainTrait(p, id);
    }
    for (const id of ['jumpFloatPro', 'spikeServePro']) {
      if (canLearn(p, id, role) && tierChance(OPPONENT_TRAITS.servePro[rank])) gainTrait(p, id);
    }
    const red = Object.values(TRAITS).filter(t => t.kind === 'stat' && t.color === 'red' && (!t.roles || t.roles.includes(role)));
    const nBlue = Math.max(0, Math.round((school.strength - SCHOOLS.traitFrom) / SCHOOLS.traitPer + rng.normal() * 0.7));
    // どの特能になるかは、取りやすさの重みで選ぶ
    const redIds = red.map(t => t.id);
    for (let k = 0; k < nBlue; k++) {
      const ids = LEARNABLE.filter(t => t.kind === 'stat' && !t.alsoUnlocks && canLearn(p, t.id, role)).map(t => t.id);
      if (ids.length) gainTrait(p, pickByEase(rng, ids)!);
    }
    // 金特：元の青を持つ選手だけ（元の青がないエースの風格は持たない）
    for (const t of GOLDS) {
      if (t.kind === 'stat' && t.upgradeOf && canLearn(p, t.id, role) && tierChance(OPPONENT_TRAITS.gold[rank])) gainTrait(p, t.id);
    }
    if (redIds.length && rng.chance(SCHOOLS.redChance)) p.traits.push(pickByEase(rng, redIds)!);
    p.traits.push(...rollPersonality(rng, role));
    out.push(p);
  });
  // チームの強さ（teamStrength）が学校の強さになるように、全員の能力をそろえてずらす
  for (let k = 0; k < 3; k++) {
    const d = school.strength - teamStrength(out);
    if (Math.abs(d) < 0.3) break;
    for (const p of out) for (const key of KEYS) p[key] = Math.round(Math.max(1, Math.min(99, p[key] + d)));
  }
  return out;
}

/** 作戦（相手校はランダム） */
export function randomTactics(rng: Rng): Tactics {
  return {
    attack: rng.pick(['ace', 'balance', 'quick'] as const),
    block: rng.pick(['bunch', 'spread', 'dedicate'] as const),
    receive: rng.pick(['front', 'back'] as const),
  };
}

const ROLE_KEYS: Record<Role, TrainKey[]> = {
  S: ['technique', 'speed'],
  OH: ['power', 'jump', 'technique'],
  MB: ['block', 'jump', 'speed'],
  OP: ['power', 'jump', 'block'],
  L: ['technique', 'speed'],
};

/** その位置での使いやすさ（適性の段階と、その位置で大事な能力） */
export function roleScore(p: Player, role: Role): number {
  const ab = ROLE_KEYS[role].reduce((a, k) => a + p[k], 0) / ROLE_KEYS[role].length;
  return p.aptitude[role] * 12 + ab;
}

export const isLibero = (p: Player): boolean => bestRole(p) === 'L';

/** 部員から先発の並び（5-1：S, OH, MB, OP, OH, MB）とリベロ、控えを決める */
export function autoLineup(players: Player[], name: string, tactics: Tactics): { team: TeamState; bench: Player[] } {
  const left = [...players];
  const take = (role: Role): Player | undefined => {
    if (!left.length) return undefined;
    let best = 0;
    for (let i = 1; i < left.length; i++) if (roleScore(left[i], role) > roleScore(left[best], role)) best = i;
    return left.splice(best, 1)[0];
  };
  // 大事な位置から選ぶ
  const s = take('S');
  const libero = players.length > 6 ? take('L') : undefined;
  const mb1 = take('MB'), mb2 = take('MB'), oh1 = take('OH'), oh2 = take('OH'), op = take('OP');
  const order: [Exclude<Role, 'L'>, Player | undefined][] = [['S', s], ['OH', oh1], ['MB', mb1], ['OP', op], ['OH', oh2], ['MB', mb2]];
  if (order.some(([, p]) => !p)) throw new Error('試合に出られる人数が足りません');
  const rotation: LineupSlot[] = order.map(([role, p]) => ({ role, player: p! }));
  return { team: { name, rotation, libero, tactics }, bench: left };
}

/** チームの強さ：自動で決めた先発7人の6能力の平均 */
export function teamStrength(players: Player[]): number {
  const { team } = autoLineup(players, '', { attack: 'balance', block: 'spread', receive: 'back' });
  const slots: [Player, Role][] = [...team.rotation.map(s => [s.player, s.role] as [Player, Role]), ...(team.libero ? [[team.libero, 'L'] as [Player, Role]] : [])];
  return slots.reduce((a, [p, role]) => a + playerValue(p, role), 0) / slots.length;
}

/** その位置での選手の値打ち：その位置で大事な能力の平均 × 適性の効き（試合の計算と同じ割合） */
export function playerValue(p: Player, role: Role): number {
  const ab = ROLE_KEYS[role].reduce((a, k) => a + p[k], 0) / ROLE_KEYS[role].length;
  return ab * aptitudeFactor(p, role);
}

/** 大会の登録（自動）：リベロ（一番適性の高い位置がリベロの選手）は上手い順に決まった人数まで。先発7人を先に入れ、残りは使いやすさの順 */
export function autoRegister(players: Player[]): string[] {
  const libs = players.filter(isLibero).sort((a, b) => roleScore(b, 'L') - roleScore(a, 'L')).slice(0, SQUAD_LIMIT.libero);
  const pool = players.filter(p => !isLibero(p) || libs.includes(p));
  const { team } = autoLineup(pool, '', { attack: 'balance', block: 'spread', receive: 'back' });
  const ids = [...team.rotation.map(s => s.player.id), ...(team.libero ? [team.libero.id] : [])];
  const best = (p: Player) => Math.max(...(['S', 'OH', 'MB', 'OP', 'L'] as Role[]).map(r => roleScore(p, r)));
  for (const p of pool.filter(x => !ids.includes(x.id)).sort((a, b) => best(b) - best(a))) {
    if (ids.length >= SQUAD_LIMIT.size) break;
    ids.push(p.id);
  }
  return ids;
}

/** 登録が決まりに合っているか（人数・リベロの数）。合っていなければ理由 */
export function checkRegistration(players: Player[], ids: string[]): string | null {
  if (ids.length > SQUAD_LIMIT.size) return `登録は${SQUAD_LIMIT.size}人までです`;
  const ps = players.filter(p => ids.includes(p.id));
  if (ps.length < 6) return '6人以上を登録してください';
  if (ps.filter(isLibero).length > SQUAD_LIMIT.libero) return `リベロは${SQUAD_LIMIT.libero}人までです`;
  return null;
}
