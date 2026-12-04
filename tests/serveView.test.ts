import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RECORD } from '../src/sim/constants';
import { simulateRally } from '../src/sim/rally';
import { makeTeam } from '../src/sim/sample';
import { HEAD, HeadTracker } from '../src/view/figure';
import { BLOCK_VIEW, Playback, SERVE_AIR } from '../src/view/playback';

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

describe('ブロックの見せ方', () => {
  const A = makeTeam(1, 'A', 'male', 55), B = makeTeam(2, 'B', 'male', 55);
  const recs = Array.from({ length: 120 }, (_, i) => simulateRally({ gender: 'male', teams: { A, B }, serving: i % 2 ? 'A' : 'B', seed: i + 1 }));

  it('手はネットの上から相手側へ出し、2枚・3枚では内側の手が寄る', () => {
    let multi = 0;
    for (const rec of recs) {
      const pb = new Playback(rec);
      const blocks = rec.events.filter(e => e.type === 'action' && e.action === 'block');
      for (const b of blocks) {
        if (b.type !== 'action') continue;
        const p = pb.frame(b.t).players.find(q => q.id === b.playerId)!;
        const hp = p.contact?.handPos;
        expect(hp).toBeDefined();
        const fx = b.team === 'A' ? 1 : -1;
        for (const h of hp!) expect(h.x * fx).toBeCloseTo(BLOCK_VIEW.over, 5);
        const mates = blocks.filter(m => m !== b && m.type === 'action' && m.team === b.team && Math.abs(m.t - b.t) < 0.05);
        if (mates.length) {
          multi++;
          const nm = mates.reduce((x, y) => (Math.abs((y as typeof b).pos.y - b.pos.y) < Math.abs((x as typeof b).pos.y - b.pos.y) ? y : x)) as typeof b;
          const near = Math.abs(nm.pos.y - b.pos.y);
          // 内側の手（一番近い隣の側の手）は、隣との間の真ん中近くまで寄る（離れすぎていなければ）
          if (near > 0.01 && near < 2 * (BLOCK_VIEW.spreadMax + BLOCK_VIEW.meet / 2)) {
            const dir = Math.sign(nm.pos.y - b.pos.y);
            const reachY = Math.max(...hp!.filter(h => Math.sign(h.y - b.pos.y) === dir).map(h => Math.abs(h.y - b.pos.y)));
            expect(reachY).toBeCloseTo(Math.max(BLOCK_VIEW.spread, near / 2 - BLOCK_VIEW.meet / 2), 5);
          }
        }
      }
    }
    expect(multi).toBeGreaterThan(5);
  });

  it('着地したら、ボールの方へ素早く振り向く', () => {
    let n = 0;
    for (const rec of recs) {
      const pb = new Playback(rec);
      for (const b of rec.events) {
        if (b.type !== 'action' || b.action !== 'block') continue;
        const j = rec.events.find(e => e.type === 'jump' && e.playerId === b.playerId && e.t <= b.t + 0.05 && b.t <= e.t + e.dur);
        if (!j || j.type !== 'jump' || j.t + j.dur + 0.1 > rec.duration) continue;
        const p = pb.frame(j.t + j.dur + 0.1).players.find(q => q.id === b.playerId)!;
        expect(p.quickTurn).toBe(true);
        expect(p.pose).not.toBe('block');
        n++;
      }
    }
    expect(n).toBeGreaterThan(5);
  });
});

describe('ブロックの跳び方', () => {
  it('空中では体が横に動かない（真上に上がって下りる）', () => {
    const A = makeTeam(1, 'A', 'male', 55), B = makeTeam(2, 'B', 'male', 55);
    let n = 0;
    for (let s = 1; s <= 150; s++) {
      const rec = simulateRally({ gender: s % 3 ? 'male' : 'female', teams: { A, B }, serving: s % 2 ? 'A' : 'B', seed: s });
      const before = JSON.stringify(rec.events);
      const pb = new Playback(rec);
      for (const b of rec.events) {
        if (b.type !== 'action' || b.action !== 'block') continue;
        const j = rec.events.find(e => e.type === 'jump' && e.playerId === b.playerId && e.t <= b.t + 0.05 && b.t <= e.t + e.dur);
        if (!j || j.type !== 'jump') continue;
        const at = (t: number) => pb.frame(t).players.find(q => q.id === b.playerId)!;
        const p0 = at(j.t);
        for (const k of [0.25, 0.5, 0.75, 1]) {
          const p = at(j.t + j.dur * k);
          expect(Math.hypot(p.x - p0.x, p.y - p0.y)).toBeLessThan(0.01);
        }
        n++;
      }
      expect(JSON.stringify(rec.events)).toBe(before);
    }
    expect(n).toBeGreaterThan(100);
  });
});
