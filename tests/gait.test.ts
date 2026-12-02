import { describe, expect, it } from 'vitest';
import { Gait, GAIT } from '../src/view/gait';

const home: [{ fwd: number; side: number }, { fwd: number; side: number }] = [{ fwd: 0.03, side: -0.14 }, { fwd: 0.03, side: 0.14 }];

/** 一定の速さで走らせて、足の世界座標を追う */
function run(v: number, yaw: number, dirAngle: number, secs = 3, dt = 1 / 60) {
  const g = new Gait();
  const vx = v * Math.cos(dirAngle), vy = v * Math.sin(dirAngle);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const out: { t: number; feet: { x: number; y: number; lift: number }[] }[] = [];
  g.update(0, 0, 0, vx, vy, yaw, home);
  for (let t = dt; t <= secs; t += dt) {
    const x = vx * t, y = vy * t;
    const f = g.update(dt, x, y, vx, vy, yaw, home);
    out.push({ t, feet: f.map(p => ({ x: x + p.fwd * c - p.side * s, y: y + p.fwd * s + p.side * c, lift: p.lift })) });
  }
  return out;
}

describe('足の運び', () => {
  it('床に着いている足は動かない（靴が滑らない）', () => {
    for (const [v, dir] of [[1.5, 0], [4, 0], [6.5, 0], [2.5, Math.PI / 2], [2, Math.PI]] as [number, number][]) {
      const fr = run(v, 0, dir);
      for (let i = 1; i < fr.length; i++) {
        for (const k of [0, 1]) {
          const a = fr[i - 1].feet[k], b = fr[i].feet[k];
          if (a.lift === 0 && b.lift === 0) expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThan(1e-9);
        }
      }
    }
  });

  it('速いほど一歩が大きく、足が体から離れすぎない', () => {
    for (const v of [1, 3, 6]) {
      const fr = run(v, 0, 0);
      const len = Math.min(GAIT.stepMax, GAIT.stepBase + GAIT.stepPerSpeed * v);
      for (const f of fr.slice(30)) {
        const x = v * f.t;
        // 床に着いている足は、体の前後一歩の範囲にある
        for (const p of f.feet) if (p.lift === 0) expect(Math.abs(p.x - x)).toBeLessThan(len * 1.2);
      }
    }
  });

  it('止まると足が戻る位置にそろう', () => {
    const g = new Gait();
    g.update(0, 0, 0, 0, 0, 0, home);
    let x = 0;
    for (let i = 0; i < 40; i++) { x += 3 / 60; g.update(1 / 60, x, 0, 3, 0, 0, home); }
    let f = g.update(1 / 60, x, 0, 0, 0, 0, home);
    for (let i = 0; i < 90; i++) f = g.update(1 / 60, x, 0, 0, 0, 0, home);
    for (const k of [0, 1]) {
      expect(Math.abs(f[k].fwd - home[k].fwd)).toBeLessThan(GAIT.settle);
      expect(Math.abs(f[k].side - home[k].side)).toBeLessThan(GAIT.settle);
      expect(f[k].lift).toBe(0);
    }
  });
});
