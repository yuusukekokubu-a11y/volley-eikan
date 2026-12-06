// 特能の取りやすさ（第5段階 2）。特能ごとに5段階のどれかを割り当て、段階ごとに決まった確率を持つ。
// 確率は「特能を覚える機会が来た時に、実際に覚えられる確率」。
//   合宿：選ばれた特能を、この確率で覚える
//   特訓：この確率 × 信頼の倍率 で成功する
//   新入生・相手校の選手が持って入ってくる特能：どれになるかを、この確率の重みで選ぶ
// 段階は、効き方の一覧（docs/trait-table.md）で測った効き方（青・金）・害の大きさ（赤）で大まかに分けたもの。
// 試合のバランス（第5段階 4）の後に見直す。
import { TRAIT_EASE } from './constants';
import type { Rng } from '../sim/rng';
import { TRAITS } from '../sim/traits';

export type EaseTier = 1 | 2 | 3 | 4 | 5;

/** 特能の取りやすさの段階（1＝取りやすい 〜 5＝取りにくい）。金特はいつも5、一覧にないものは既定の段階 */
export function easeTier(id: string): EaseTier {
  const t = TRAITS[id];
  if (t?.kind === 'stat' && t.color === 'gold') return 5;
  return (TRAIT_EASE.tier[id] ?? TRAIT_EASE.defaultTier) as EaseTier;
}

/** 覚える機会が来た時に、覚えられる確率 */
export function easeChance(id: string): number {
  return TRAIT_EASE.chance[easeTier(id) - 1];
}

/** 候補の中から、取りやすさの重みで1つ選ぶ */
export function pickByEase(rng: Rng, ids: readonly string[]): string | undefined {
  return rng.weighted(ids.map(id => ({ item: id, w: easeChance(id) })));
}
