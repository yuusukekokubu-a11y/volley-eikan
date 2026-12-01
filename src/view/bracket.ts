// 大会の山：8校ずつのブロック（A〜D）と、決勝（各ブロックの勝者4校の準決勝・決勝）を、線つきの山で描く（SVG）。
// 勝った側の線を太く、自校の勝ち上がりは赤。勝ち上がると誰と当たるかが線でたどれる。

import type { Tournament } from '../grow/tournament';
import { abilityRank } from './common';

export type BracketTab = 0 | 1 | 2 | 3 | 'final';
export const BLOCK_NAMES = ['Aブロック', 'Bブロック', 'Cブロック', 'Dブロック'];

interface Slot { label: string; own: boolean; idx: number | null }
interface BoutView { a: number | null; b: number | null; winner?: number; sets?: string }

/** 自校のいるブロック */
export function ownBlock(t: Tournament): 0 | 1 | 2 | 3 {
  return Math.floor(t.entries.findIndex(e => e.own) / 8) as 0 | 1 | 2 | 3;
}

function bout(t: Tournament, round: number, i: number): BoutView | null {
  const b = t.rounds[round]?.[i];
  return b ? { a: b.a, b: b.b, winner: b.winner, sets: b.sets } : null;
}

export function bracketSvg(t: Tournament, tab: BracketTab): string {
  const slot = (idx: number | null): Slot => {
    if (idx === null) return { label: '', own: false, idx: null };
    const e = t.entries[idx];
    return { label: `${e.name}（${abilityRank(e.strength)}）`, own: !!e.own, idx };
  };
  let slots: Slot[];
  let levels: (BoutView | null)[][];
  if (tab === 'final') {
    // 準決勝（4回戦）・決勝（5回戦）。出る4校は各ブロックの勝者
    slots = [0, 1, 2, 3].map(k => slot(t.rounds[2]?.[k]?.winner ?? null));
    levels = [[bout(t, 3, 0), bout(t, 3, 1)], [bout(t, 4, 0)]];
  } else {
    const k = tab;
    slots = Array.from({ length: 8 }, (_, i) => slot(8 * k + i));
    levels = [0, 1, 2].map(r => Array.from({ length: 4 >> r }, (_, j) => bout(t, r, k * (4 >> r) + j)));
  }
  const W = 780, H = 268, nameW = 200, padY = 10;
  const rowH = (H - padY * 2) / slots.length;
  const step = (W - nameW - 140) / levels.length;
  const x = (l: number) => nameW + l * step;
  // 各段の線の高さと、そこを通る学校
  let ys = slots.map((_, i) => padY + rowH * (i + 0.5));
  let who: (number | null)[] = slots.map(s => s.idx);
  const ownIdx = t.entries.findIndex(e => e.own);
  const parts: string[] = [];
  const line = (x1: number, y1: number, x2: number, y2: number, cls: string) =>
    parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${cls}"/>`);
  levels.forEach((lv, l) => {
    const nys: number[] = [];
    const nwho: (number | null)[] = [];
    lv.forEach((bv, j) => {
      const ya = ys[2 * j], yb = ys[2 * j + 1];
      const wa = who[2 * j], wb = who[2 * j + 1];
      const win = bv?.winner;
      const cls = (w: number | null) => (win === undefined || w === null ? 'ln' : win === w ? (w === ownIdx ? 'ln won own' : 'ln won') : 'ln lost');
      line(x(l), ya, x(l + 1), ya, cls(wa));
      line(x(l), yb, x(l + 1), yb, cls(wb));
      const ym = (ya + yb) / 2;
      // 縦の線：勝った側の半分を太く
      line(x(l + 1), ya, x(l + 1), ym, win !== undefined && win === wa ? cls(wa) : 'ln');
      line(x(l + 1), ym, x(l + 1), yb, win !== undefined && win === wb ? cls(wb) : 'ln');
      if (bv?.sets) parts.push(`<text x="${x(l + 1) + 6}" y="${ym - 5}" class="sets">${bv.sets}</text>`);
      nys.push(ym);
      nwho.push(win ?? null);
    });
    ys = nys;
    who = nwho;
  });
  // 勝ち残った学校（ブロックの勝者・優勝）への線
  const last = who[0];
  line(x(levels.length), ys[0], W - 96, ys[0], last === null ? 'ln' : last === ownIdx ? 'ln won own' : 'ln won');
  if (last !== null) parts.push(`<text x="${W - 92}" y="${ys[0] + 5}" class="champ ${last === ownIdx ? 'own' : ''}">${tab === 'final' ? '優勝' : '勝ち上がり'}</text>`);
  // 学校の名前（負けた学校は薄く）
  // 負けた学校は薄く（この山の中で負けたものだけ。ブロックの勝者は、後で負けても濃いまま）
  const lostSet = new Set<number>();
  for (const lv of levels) for (const b of lv) if (b?.winner !== undefined && b.a !== null && b.b !== null) lostSet.add(b.winner === b.a ? b.b : b.a);
  slots.forEach((s, i) => {
    const y = padY + rowH * (i + 0.5) + 5;
    const cls = ['nm', s.own ? 'own' : '', s.idx !== null && lostSet.has(s.idx) ? 'lost' : ''].join(' ');
    parts.push(`<text x="${nameW - 8}" y="${y}" text-anchor="end" class="${cls}">${s.label || '－'}</text>`);
  });
  return `<svg class="bracketSvg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${parts.join('')}</svg>`;
}
