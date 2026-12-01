// 選手の見た目（部品の組み合わせ）。計算には使わない、見た目だけのデータ。
// 入学の時にランダムで決まる（選手の ID から決めるので、セーブを読み込んでも、相手校の選手でも、いつも同じ見た目になる）。
// 3D の人形（view/figureB.ts）と、名簿・詳細の顔のアイコンが、同じ見た目を出す。

import { Rng } from './rng';
import type { Gender, Player } from './types';

export interface Look {
  /** 体格 0細め 1普通 2がっしり */
  build: number;
  /** 肌の色 0〜3 */
  skin: number;
  /** 髪型 0〜5（男女で別の6種） */
  hair: number;
  /** 髪の色 0黒 1こげ茶 2茶 */
  hairColor: number;
  /** 目 0点 1たれ目 2つり目 3細目 */
  eyes: number;
  /** 眉 0なし 1細い 2太い */
  brows: number;
  /** ヘアバンド 0なし 1白 2黒 3チームの色 */
  headband: number;
  /** リストバンド・アームスリーブ（手の根元の輪） 0なし 1白 2黒 3チームの色 */
  wrist: number;
  /** 靴下（靴の上の帯） 0白 1黒 2チームの色 */
  socks: number;
  /** 膝のサポーター（靴の上に浮いた帯） 0なし 1黒 2白 */
  knee: number;
  /** シューズの色 0白 1黒 2赤 3青 4蛍光イエロー 5オレンジ */
  shoes: number;
  /** メガネ 0なし 1スポーツメガネ 2ふつうのメガネ */
  glasses: number;
  /** 指のテーピング（浮いた手に白い線） */
  tape: boolean;
}

/** 部品の出やすさ（重み）。並びは上の番号の順 */
export const LOOK_WEIGHTS = {
  build: [1, 2, 1],
  skin: [2, 3, 2, 1],
  hair: [1, 1, 1, 1, 1, 1],
  hairColor: [6, 3, 1],
  eyes: [1, 1, 1, 1],
  brows: [1, 2, 2],
  headband: [6, 1, 1, 1],
  wrist: [8, 2, 2, 1],
  socks: [5, 3, 2],
  knee: [3, 2, 1],
  shoes: [3, 3, 1, 1, 1, 1],
  glasses: [18, 1, 1],
  /** 指のテーピングをしている確率 */
  tape: 0.2,
};

function pickW(rng: Rng, w: number[]): number {
  const sum = w.reduce((a, b) => a + b, 0);
  let r = rng.next() * sum;
  for (let i = 0; i < w.length; i++) {
    r -= w[i];
    if (r < 0) return i;
  }
  return w.length - 1;
}

export function randomLook(rng: Rng): Look {
  const W = LOOK_WEIGHTS;
  return {
    build: pickW(rng, W.build), skin: pickW(rng, W.skin), hair: pickW(rng, W.hair), hairColor: pickW(rng, W.hairColor),
    eyes: pickW(rng, W.eyes), brows: pickW(rng, W.brows), headband: pickW(rng, W.headband), wrist: pickW(rng, W.wrist),
    socks: pickW(rng, W.socks), knee: pickW(rng, W.knee), shoes: pickW(rng, W.shoes), glasses: pickW(rng, W.glasses),
    tape: rng.chance(W.tape),
  };
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** 選手の見た目（持っていなければ ID から決める。同じ選手はいつも同じ見た目） */
export function lookOf(p: Pick<Player, 'id'> & { look?: Look }): Look {
  return p.look ?? randomLook(new Rng(hash(`look-${p.id}`)));
}

/** 男女で髪型の名前が変わる（見本ページ用） */
export const HAIR_NAMES: Record<Gender, string[]> = {
  male: ['坊主', '短髪', 'スポーツ刈り', '前髪あり', 'センター分け', 'ツンツン'],
  female: ['ショート', 'ボブ', 'ポニーテール', 'お団子', '一つ結び', '前髪ぱっつん'],
};
