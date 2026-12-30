// 特能の本（spec.md「特能の覚え方」3）。買い物に並ぶ本と、持っている本。育成全体で持ち、年度をまたいで引き継ぐ。描画は知らない。

import type { Rng } from '../sim/rng';
import { TRAITS } from '../sim/traits';
import { BOOKS } from './constants';
import { GOLDS, LEARNABLE } from './learn';
import { easeTier } from './traitEase';

export interface Library {
  /** 持っている本（特能の ID。同じ本を何冊も持てる） */
  owned: string[];
  /** 買い物に並んでいる本 */
  shelf: string[];
  /** 勝った試合の数（本が入れ替わる区切り） */
  wins: number;
}

export const emptyLibrary = (): Library => ({ owned: [], shelf: [], wins: 0 });

export const isGoldBook = (id: string): boolean => GOLDS.some(t => t.id === id);

export const bookName = (id: string): string => `「${TRAITS[id].name}」の${isGoldBook(id) ? '極意' : '本'}`;

export const bookPrice = (id: string): number => (isGoldBook(id) ? BOOKS.goldPrice : BOOKS.price[easeTier(id) - 1]);

export const randomBook = (rng: Rng): string => rng.pick(LEARNABLE).id;
export const randomGoldBook = (rng: Rng): string => rng.pick(GOLDS).id;

/** 1勝する。決まった数に届くたびに、並ぶ本が入れ替わる */
export function countWin(lib: Library, rng: Rng) {
  lib.wins++;
  if (lib.wins % BOOKS.perWins !== 0) return;
  const ids = LEARNABLE.map(t => t.id);
  lib.shelf = [];
  while (lib.shelf.length < BOOKS.shelf && ids.length) lib.shelf.push(ids.splice(Math.floor(rng.next() * ids.length), 1)[0]);
  if (rng.chance(BOOKS.goldChance)) lib.shelf.push(randomGoldBook(rng));
}
