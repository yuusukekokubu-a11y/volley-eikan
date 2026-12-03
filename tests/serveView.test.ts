import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RECORD } from '../src/sim/constants';
import { simulateRally } from '../src/sim/rally';
import { makeTeam } from '../src/sim/sample';
import { HEAD, HeadTracker } from '../src/view/figure';
import { Playback, SERVE_AIR } from '../src/view/playback';

describe('ジャンプサーブの見せ方', () => {
  it('打つ瞬間、ボールは体の前・打つ腕の側に来る（試合の記録は変えない）', () => {
    const A = makeTeam(1, 'A', 'male', 55), B = makeTeam(2, 'B', 'male', 55);
    let n = 0;
    for (let s = 1; s <= 200; s++) {
      const rec = simulateRally({ gender: 'male', teams: { A, B }, serving: s % 2 ? 'A' : 'B', seed: s });
      const sv = rec.events.find(e => e.type === 'action' && e.action === 'serve');
      if (!sv || sv.type !== 'action' || sv.info?.serveType === 'float') continue;
      const before = JSON.stringify(rec.events);
      const p = new Playback(rec).frame(sv.t).players.find(q => q.id === sv.playerId)!;
      const fx = sv.team === 'A' ? 1 : -1;
      expect((sv.pos.x - p.x) * fx).toBeCloseTo(SERVE_AIR.front, 2);
      expect(Math.abs(sv.pos.y - p.y)).toBeCloseTo(RECORD.hitSide, 2);
      expect(JSON.stringify(rec.events)).toBe(before);
      n++;
    }
    expect(n).toBeGreaterThan(10);
  });
});

describe('頭の向き', () => {
  const setup = () => {
    const upper = new THREE.Object3D(), head = new THREE.Object3D();
    upper.add(head);
    upper.updateMatrixWorld(true);
    return { upper, head, tr: new HeadTracker() };
  };
  const fr = (t: number, x: number, y: number, z: number) => ({ t, ball: { x, y, z }, ballVisible: true }) as never;

  it('小さなボールの動きには反応しない', () => {
    const { upper, head, tr } = setup();
    tr.update(upper, head, fr(0, 5, 0, 1));
    const a = head.rotation.y;
    for (let i = 1; i <= 30; i++) tr.update(upper, head, fr(i / 60, 5, 0.3 * Math.sin(i), 1));
    expect(head.rotation.y).toBeCloseTo(a, 5);
  });

  it('大きく動いたら、ゆっくり向きを変える（1コマで回りきらない）', () => {
    const { upper, head, tr } = setup();
    tr.update(upper, head, fr(0, 5, 0, 1));
    const a = head.rotation.y;
    tr.update(upper, head, fr(1 / 60, 3, 3, 1));
    expect(Math.abs(head.rotation.y - a)).toBeLessThanOrEqual(HEAD.maxSpeed / 60 + 1e-9);
    for (let i = 2; i <= 90; i++) tr.update(upper, head, fr(i / 60, 3, 3, 1));
    expect(Math.abs(head.rotation.y - a)).toBeGreaterThan(0.5);
  });
});
