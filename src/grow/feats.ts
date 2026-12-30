// 試合の活躍で特能を覚える（spec.md「特能の覚え方」2・4）。活躍の数は計算の側（sim/feats.ts）が数える。描画は知らない。

import type { MatchLine } from '../sim/player';
import type { Rng } from '../sim/rng';
import { gainTrait } from '../sim/traits';
import type { Player, Role } from '../sim/types';
import type { FeatKey } from '../sim/feats';
import { FEAT_ROLLS, FEATS, GOLD_FEATS, type FeatRule } from './constants';
import { canLearn } from './learn';
import { easeChance } from './traitEase';

export type Lines = Record<string, MatchLine>;
export interface Learned { player: Player; traitId: string }

/** その試合で主についた位置 */
function mainRole(l: MatchLine): Role | undefined {
  return (Object.entries(l.roles) as [Role, number][]).sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** 選手 id が条件を満たしたか。own：自分のチームの選手の記録 */
export function featOk(f: FeatRule, id: string, own: Lines, win: boolean): boolean {
  const l = own[id];
  if (!l || l.sets === 0) return false;
  const c = l.feats ?? {};
  if (f.win && !win) return false;
  if (f.roles && !f.roles.includes(mainRole(l)!)) return false;
  if ((Object.entries(f.need) as [FeatKey, number][]).some(([k, n]) => (c[k] ?? 0) < n)) return false;
  if (f.none?.some(k => (c[k] ?? 0) > 0)) return false;
  if (f.share && (c[f.share.a] ?? 0) < (c[f.share.b] ?? 0) * f.share.min) return false;
  if (f.teamBlock && Object.values(own).reduce((n, x) => n + x.blockPoints, 0) < f.teamBlock) return false;
  return true;
}

/** 条件を満たし、まだ覚えていない「選手と特能」の組 */
export function achieved(list: Record<string, FeatRule>, players: Player[], own: Lines, win: boolean): Learned[] {
  return players.flatMap(p => Object.keys(list).filter(t => featOk(list[t], p.id, own, win) && canLearn(p, t)).map(traitId => ({ player: p, traitId })));
}

/** 試合の活躍で覚える：組の中から決まった数だけ選び、段階の確率で覚える */
export function learnFromMatch(rng: Rng, players: Player[], own: Lines, win: boolean): Learned[] {
  const pool = achieved(FEATS, players, own, win);
  const out: Learned[] = [];
  for (let i = 0; i < FEAT_ROLLS && pool.length; i++) {
    const x = pool.splice(Math.floor(rng.next() * pool.length), 1)[0];
    if (canLearn(x.player, x.traitId) && rng.chance(easeChance(x.traitId))) { gainTrait(x.player, x.traitId); out.push(x); }
  }
  return out;
}

/** 本戦の活躍で金特を覚える：当てはまる選手全員を判定する */
export function learnGold(rng: Rng, players: Player[], own: Lines, win: boolean): Learned[] {
  return achieved(GOLD_FEATS, players, own, win).filter(x => {
    if (!rng.chance(easeChance(x.traitId))) return false;
    gainTrait(x.player, x.traitId);
    return true;
  });
}
