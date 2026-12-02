import { describe, expect, it } from 'vitest';
import { rollPath, ROLL } from '../src/view/ballRoll';
import type { BallSegment } from '../src/sim/types';

const spike: BallSegment = { t0: 0, t1: 0.5, from: { x: -2, y: 0, z: 3 }, to: { x: 4, y: 2, z: 0.11 }, bulge: 0, kind: 'spike' };

describe('ラリーの後のボール（見た目だけ）', () => {
  it('床に落ちたボールは、弾むたびに低くなり、転がって止まる。壁の外へは出ない', () => {
    const { pts } = rollPath(spike, { xMin: -10, xMax: 10, yMin: -8, yMax: 8, obstacles: [] });
    expect(pts.length).toBeGreaterThan(10);
    // 弾みの高さ（いちばん高いところ）が、次の弾みでは低い
    const peaks: number[] = [];
    for (let i = 1; i < pts.length - 1; i++) if (pts[i].z > pts[i - 1].z && pts[i].z >= pts[i + 1].z) peaks.push(pts[i].z);
    expect(peaks.length).toBeGreaterThan(0);
    for (let i = 1; i < peaks.length; i++) expect(peaks[i]).toBeLessThan(peaks[i - 1]);
    for (const p of pts) { expect(p.x).toBeLessThanOrEqual(10); expect(p.y).toBeLessThanOrEqual(8); expect(p.z).toBeGreaterThanOrEqual(ROLL.r - 1e-9); }
    const end = pts[pts.length - 1];
    expect(end.z).toBeCloseTo(ROLL.r, 5);
  });

  it('ベンチなどに当たると、その手前で止まる', () => {
    const { pts } = rollPath(spike, { xMin: -30, xMax: 30, yMin: -30, yMax: 30, obstacles: [{ x0: 7, x1: 8, y0: -5, y1: 10 }] });
    expect(Math.max(...pts.map(p => p.x))).toBeLessThan(7);
  });

  it('床に落ちていない時（ネットに掛かったままなど）は動かさない', () => {
    expect(rollPath({ ...spike, to: { x: 0, y: 0, z: 1.5 } }).pts).toEqual([]);
  });
});
