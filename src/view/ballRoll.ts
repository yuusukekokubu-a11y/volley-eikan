// ラリーが終わった後のボールの動き（見た目だけ）：最後に床に落ちたボールが、弾んでから転がっていく。
// 試合の計算の記録（最後のボールの飛び方）から、描画側で決まった形に計算する（乱数は使わない）。
// 得点や勝敗には関係しない。次のラリーが始まると、ボールはサーブの選手の手元に戻る（新しい記録の再生）。

import type { BallSegment, Vec3 } from '../sim/types';

/** 転がる範囲（会場の壁）と、当たると止まる物（ベンチなど）。試合の座標（m） */
export interface RollBounds {
  xMin: number; xMax: number; yMin: number; yMax: number;
  obstacles: { x0: number; x1: number; y0: number; y1: number }[];
}

/** 弾み方・転がり方（見た目の調整はここ） */
export const ROLL = {
  /** 弾んだ時に残る上向きの速さ・横向きの速さの割合 */
  bounceUp: 0.5, bounceAlong: 0.72,
  /** これより上向きの速さが小さくなったら転がる（m/s） */
  minBounce: 0.9,
  /** 転がる時の減り方（m/s²）と、壁に当たった時に残る速さの割合 */
  rollFriction: 1.1, wall: 0.45,
  g: 9.8, r: 0.11,
  /** 計算する長さ（秒）と刻み */
  maxTime: 6, dt: 1 / 60,
};

export const DEFAULT_BOUNDS: RollBounds = { xMin: -15, xMax: 15, yMin: -12, yMax: 9.5, obstacles: [] };

/**
 * 最後の飛び方のあとの、ボールの位置の並び（t0 から dt ごと）。床に落ちていない時（ネットに掛かったままなど）は空
 */
export function rollPath(last: BallSegment, bounds: RollBounds = DEFAULT_BOUNDS): { t0: number; pts: Vec3[] } {
  const dur = last.t1 - last.t0;
  if (dur <= 0 || last.to.z > 0.4) return { t0: last.t1, pts: [] };
  // 最後の瞬間の速さ（飛び方の式の傾き）
  let vx = (last.to.x - last.from.x) / dur;
  let vy = (last.to.y - last.from.y) / dur;
  let vz = (last.to.z - last.from.z - 4 * last.bulge) / dur;
  let x = last.to.x, y = last.to.y, z = Math.max(ROLL.r, last.to.z);
  // 床に当たった最初の弾み
  if (vz < 0) { vz = -vz * ROLL.bounceUp; vx *= ROLL.bounceAlong; vy *= ROLL.bounceAlong; }
  const pts: Vec3[] = [];
  let rolling = vz < ROLL.minBounce;
  for (let t = 0; t < ROLL.maxTime; t += ROLL.dt) {
    if (!rolling) {
      vz -= ROLL.g * ROLL.dt;
      z += vz * ROLL.dt;
      if (z <= ROLL.r) {
        z = ROLL.r;
        if (-vz * ROLL.bounceUp < ROLL.minBounce) { rolling = true; vz = 0; }
        else { vz = -vz * ROLL.bounceUp; vx *= ROLL.bounceAlong; vy *= ROLL.bounceAlong; }
      }
    } else {
      const sp = Math.hypot(vx, vy);
      const k = sp > 0 ? Math.max(0, sp - ROLL.rollFriction * ROLL.dt) / sp : 0;
      vx *= k; vy *= k;
    }
    x += vx * ROLL.dt;
    y += vy * ROLL.dt;
    // 壁：はね返って弱くなる
    if (x < bounds.xMin + ROLL.r) { x = bounds.xMin + ROLL.r; vx = -vx * ROLL.wall; }
    if (x > bounds.xMax - ROLL.r) { x = bounds.xMax - ROLL.r; vx = -vx * ROLL.wall; }
    if (y < bounds.yMin + ROLL.r) { y = bounds.yMin + ROLL.r; vy = -vy * ROLL.wall; }
    if (y > bounds.yMax - ROLL.r) { y = bounds.yMax - ROLL.r; vy = -vy * ROLL.wall; }
    // ベンチなど：低いところで当たったら、その手前で止まる
    if (z < 0.6 && bounds.obstacles.some(o => x > o.x0 - ROLL.r && x < o.x1 + ROLL.r && y > o.y0 - ROLL.r && y < o.y1 + ROLL.r)) {
      x -= vx * ROLL.dt; y -= vy * ROLL.dt;
      vx = 0; vy = 0; rolling = true; z = ROLL.r; vz = 0;
    }
    pts.push({ x, y, z });
    if (rolling && Math.hypot(vx, vy) < 0.02) break;
  }
  return { t0: last.t1, pts };
}
