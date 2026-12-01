// 選手の見た目（部品の組み合わせ）。計算には使わない、見た目だけのデータ。
// ・部品は名前つきの一覧（LOOK_PARTS）で持つ。一覧に1つ足すだけで増やせる（足した部品には since に新しい版の番号を付ける）
// ・入学した時に決めた見た目（部品の名前）を、選手のデータとしてセーブに残す。部品を足しても、今いる選手の見た目は変わらない
// ・決める時は、部品の種類ごとに別の乱数を使う（種類を足しても、ほかの種類の決まり方がずれない）
// ・相手校の選手は、その年度の初めの版（Season.lookVersion）の一覧で決める（部品を足しても、その年の見た目は変わらない）
// 3D の人形（view/figureB.ts）と、顔のアイコン（view/faceIcon.ts）が、同じ見た目を出す。

import { Rng } from './rng';
import type { Gender } from './types';

export interface PartDef {
  /** 部品の名前（セーブに残す。あとで変えない） */
  id: string;
  /** 見本ページで出す呼び名 */
  name: string;
  /** 出やすさ（重み） */
  w: number;
  /** この部品を足した版（最初の部品は1） */
  since: number;
}

const p = (id: string, name: string, w: number, since = 1): PartDef => ({ id, name, w, since });

/** 今の部品の一覧の版。部品を足したら1つ上げ、足した部品の since にこの番号を付ける */
export const LOOK_VERSION = 1;

/**
 * 部品の一覧。種類ごとに、1つ目はその種類を持っていない時の見た目（あとで種類を足した時、前からいる選手はこれになる）。
 * 髪型は男女で別の一覧（hairMale・hairFemale）で、見た目には hair として残す
 */
export const LOOK_PARTS = {
  build: [p('normal', '普通', 2), p('slim', '細め', 1), p('stocky', 'がっしり', 1)],
  skin: [p('normal', '普通', 3), p('light', '明るめ', 2), p('tan', 'やや濃い', 2), p('deep', '日焼け', 1)],
  hairMale: [p('short', '短髪', 1), p('buzz', '坊主', 1), p('crew', 'スポーツ刈り', 1), p('bangs', '前髪あり', 1), p('center', 'センター分け', 1), p('spiky', 'ツンツン', 1)],
  hairFemale: [p('short', 'ショート', 1), p('bob', 'ボブ', 1), p('pony', 'ポニーテール', 1), p('bun', 'お団子', 1), p('low', '一つ結び', 1), p('blunt', '前髪ぱっつん', 1)],
  hairColor: [p('black', '黒', 6), p('darkBrown', 'こげ茶', 3), p('brown', '茶', 1)],
  eyes: [p('dot', '点', 1), p('droopy', 'たれ目', 1), p('sharp', 'つり目', 1), p('narrow', '細目', 1)],
  brows: [p('none', 'なし', 1), p('thin', '細い', 2), p('thick', '太い', 2)],
  headband: [p('none', 'なし', 6), p('white', '白', 1), p('black', '黒', 1), p('team', 'チームの色', 1)],
  wrist: [p('none', 'なし', 8), p('white', '白', 2), p('black', '黒', 2), p('team', 'チームの色', 1)],
  tape: [p('none', 'なし', 8), p('tape', 'あり', 2)],
  socks: [p('white', '白', 5), p('black', '黒', 3), p('team', 'チームの色', 2)],
  knee: [p('none', 'なし', 3), p('black', '黒', 2), p('white', '白', 1)],
  shoes: [p('white', '白', 3), p('black', '黒', 3), p('red', '赤', 1), p('blue', '青', 1), p('yellow', '蛍光イエロー', 1), p('orange', 'オレンジ', 1)],
  glasses: [p('none', 'なし', 18), p('sport', 'スポーツメガネ', 1), p('round', 'ふつうのメガネ', 1)],
} satisfies Record<string, PartDef[]>;

/** 見た目の種類（髪型は hair にまとめる） */
export type LookKey = 'build' | 'skin' | 'hair' | 'hairColor' | 'eyes' | 'brows' | 'headband' | 'wrist' | 'tape' | 'socks' | 'knee' | 'shoes' | 'glasses';
/** 見た目：種類ごとの部品の名前。持っていない種類は、その種類の1つ目の部品として描く */
export type Look = Partial<Record<LookKey, string>>;

/** 種類ごとの部品の一覧（髪型は男女で分かれる） */
export function partsOf(key: LookKey, gender: Gender): PartDef[] {
  if (key === 'hair') return gender === 'female' ? LOOK_PARTS.hairFemale : LOOK_PARTS.hairMale;
  return LOOK_PARTS[key];
}
export const LOOK_KEYS: LookKey[] = ['build', 'skin', 'hair', 'hairColor', 'eyes', 'brows', 'headband', 'wrist', 'tape', 'socks', 'knee', 'shoes', 'glasses'];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * 見た目を決める。key（選手の ID など）が同じなら同じ見た目。version までの部品だけから選ぶ。
 * 種類ごとに別の乱数を使うので、種類を足しても、ほかの種類の決まり方はずれない
 */
export function makeLook(key: string, gender: Gender, version = LOOK_VERSION): Look {
  const look: Look = {};
  for (const k of LOOK_KEYS) {
    const list = partsOf(k, gender).filter(x => x.since <= version);
    const rng = new Rng(hash(`look-${k}-${key}`));
    const sum = list.reduce((a, b) => a + b.w, 0);
    let r = rng.next() * sum;
    let pick = list[list.length - 1];
    for (const x of list) { r -= x.w; if (r < 0) { pick = x; break; } }
    look[k] = pick.id;
  }
  return look;
}

/** 見た目の部品の名前（持っていない種類・知らない名前は、その種類の1つ目） */
export function partOf(look: Look, key: LookKey, gender: Gender): string {
  const list = partsOf(key, gender);
  const id = look[key];
  return id && list.some(x => x.id === id) ? id : list[0].id;
}

/** 選手の見た目（持っていなければ ID から決める。試合だけの確認用ページの選手など） */
export function lookOf(pl: { id: string; look?: Look }, gender: Gender): Look {
  return pl.look ?? makeLook(pl.id, gender);
}
