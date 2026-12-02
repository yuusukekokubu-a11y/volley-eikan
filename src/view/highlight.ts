// ハイライトの見せ場の判定（描画側。試合の計算の記録を見て決めるだけ）。
// 見せ場：追いかけて触ったラリー、セットの終盤（点差が近い時）、長いラリー、ブロックの上から打ち抜いたスパイク、止まる直前のラリー

import type { RallyRecord } from '../sim/types';
import { HIGHLIGHT } from './common';

/** ボールがネットを越えた回数（触ったチームが入れ替わった回数） */
export function netCrossings(rec: RallyRecord): number {
  let n = 0;
  let last: string | null = null;
  for (const e of rec.events) {
    if (e.type !== 'action') continue;
    if (last !== null && e.team !== last) n++;
    last = e.team;
  }
  return n;
}

/**
 * そのラリーを3Dで再生するか。before はラリーの前の得点、finalSet は最終セット（15点）、stopAfter はこのラリーの後に止まる
 */
export function isHighlight(rec: RallyRecord, before: { A: number; B: number }, finalSet: boolean, stopAfter: boolean): boolean {
  if (stopAfter) return true;
  // 乱れたボールを走って追いかけて触った
  if (rec.events.some(e => e.type === 'action' && e.info?.chase)) return true;
  const from = finalSet ? HIGHLIGHT.finalEndgameFrom : HIGHLIGHT.endgameFrom;
  if (Math.max(before.A, before.B) >= from && Math.abs(before.A - before.B) <= HIGHLIGHT.endgameGap) return true;
  if (netCrossings(rec) >= HIGHLIGHT.longRallyCrossings) return true;
  return rec.events.some(e => e.type === 'action' && e.action === 'spike' && e.info?.overBlock && e.team === rec.winner);
}
