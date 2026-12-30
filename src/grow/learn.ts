// 特能を覚える候補の決まり（spec.md「特能の覚え方」）。特訓・合宿・試合・本・相手校のどれも、ここの決まりを使う。描画は知らない。

import type { Rng } from '../sim/rng';
import { canDo, defaultHolders, hasTrait, TRAITS, type TraitDef } from '../sim/traits';
import type { Player, Role, TrainKey } from '../sim/types';
import { BOOKS, PERSONALITY_PAIRS, UNLOCK_ABILITY } from './constants';
import { bestRole } from './role';
import { easeChance } from './traitEase';

const ALL = Object.values(TRAITS);
const isGold = (t: TraitDef) => t.kind === 'stat' && t.color === 'gold';
/** 後から覚えられる特能（青と解禁型）。緑・個性は入学時だけ、金特は別 */
export const LEARNABLE: TraitDef[] = ALL.filter(t => t.kind === 'unlock' || (t.kind === 'stat' && t.color === 'blue'));
export const GOLDS: TraitDef[] = ALL.filter(isGold);
/** サーブの特能（リベロは打たないので出さない） */
const SERVE_TRAITS = new Set(['jumpFloat', 'spikeServe', 'jumpFloatPro', 'spikeServePro', 'weakSnipe', 'pinchServer', 'serveStreak', 'magicBall', 'cannonServe']);

/** 緑・個性の組（対になる2つ） */
export const PERSONALITIES: [string, string][] = [
  ...Object.values(ALL.reduce<Record<string, string[]>>((m, t) => { if (t.kind === 'style') (m[t.axis] ??= []).push(t.id); return m; }, {})) as [string, string][],
  ...PERSONALITY_PAIRS,
];

/** その選手が、その特能を覚えられるか（持っていない・位置に合う・◎は◯が、金特は元の青が要る） */
export function canLearn(p: Player, id: string, role: Role = bestRole(p)): boolean {
  const t = TRAITS[id];
  if (!t || hasTrait(p, id)) return false;
  if (t.roles && !t.roles.includes(role)) return false;
  if (role === 'L' && SERVE_TRAITS.has(id)) return false;
  if (t.kind !== 'stat') return true;
  if (isGold(t)) return t.upgradeOf ? hasTrait(p, t.upgradeOf) : true;
  if (t.alsoUnlocks && !canDo(p, t.alsoUnlocks)) return false;
  return !t.over || hasTrait(p, t.over);
}

/** 本を使えるか：覚えられる選手だけ。エースの風格の本は、使える位置が決まっている */
export function canUseBook(p: Player, id: string): boolean {
  const role = bestRole(p);
  const t = TRAITS[id];
  if (t?.kind === 'stat' && isGold(t) && !t.upgradeOf && !BOOKS.auraRoles.includes(role)) return false;
  return canLearn(p, id, role);
}

/** その能力の練習で覚えられる候補（青は効く能力、解禁型は決めた能力で合わせる） */
export function learnPool(p: Player, abilities: readonly TrainKey[], role: Role = bestRole(p)): TraitDef[] {
  return LEARNABLE.filter(t => canLearn(p, t.id, role)
    && (t.kind === 'stat' ? t.effects.some(e => abilities.includes(e.ability as TrainKey)) : abilities.includes(UNLOCK_ABILITY[t.id])));
}

/** 個性を決める（入学時）。組ごとに取りやすさの段階の確率で付き、どちらになるかは半々 */
export function rollPersonality(rng: Rng, role: Role): string[] {
  const out: string[] = [];
  for (const [a, b] of PERSONALITIES) {
    if (!defaultHolders(TRAITS[a]).includes(role)) continue;
    if (rng.chance(easeChance(a))) out.push(rng.chance(0.5) ? a : b);
  }
  return out;
}
