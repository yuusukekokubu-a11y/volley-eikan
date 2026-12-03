import { describe, expect, it } from 'vitest';
import { simulateRally } from '../src/sim/rally';
import { makeTeam } from '../src/sim/sample';
import { Playback, SPLIT } from '../src/view/playback';

const A = makeTeam(1, 'A', 'male', 55), B = makeTeam(2, 'B', 'male', 55);
const recs = Array.from({ length: 40 }, (_, i) => simulateRally({ gender: 'male', teams: { A, B }, serving: i % 2 ? 'A' : 'B', seed: i + 1 }));

describe('構え', () => {
  it('サーブの前は、受ける側（セッター以外）がサーブレシーブの構え、打つ側は構えない', () => {
    for (const r of recs) {
      const fr = new Playback(r).frame(0.05);
      for (const p of fr.players) {
        if (p.team === r.serving) expect(p.stance).toBeUndefined();
        else if (p.role !== 'S') expect(p.stance).toBe('receive');
      }
    }
  });

  it('相手が打つ瞬間に、止まって構えている選手は小さく跳ぶ（スプリットステップ）', () => {
    let n = 0;
    for (const r of recs) {
      const pb = new Playback(r);
      const serve = r.events.find(e => e.type === 'action' && e.action === 'serve')!;
      const fr = pb.frame(serve.t - SPLIT.before + SPLIT.dur / 2);
      for (const p of fr.players) {
        if (p.team === r.serving || !p.stance || p.speed >= SPLIT.moving) continue;
        expect(p.z).toBeGreaterThan(SPLIT.h * 0.9);
        n++;
      }
    }
    expect(n).toBeGreaterThan(40);
  });

  it('相手が攻撃を組み立てている間、ネット前の選手は手を上げて構え、後ろの選手は守備の構え', () => {
    let net = 0, defend = 0;
    for (const r of recs) {
      const pb = new Playback(r);
      const sets = r.events.filter(e => e.type === 'action' && e.action === 'set');
      for (const s of sets) {
        const fr = pb.frame(s.t);
        for (const p of fr.players) {
          if (p.team === (s as any).team || p.pose !== 'ready' || p.jumpPhase !== 'none') continue;
          expect(p.stance).toBe(Math.abs(p.x) < 2 ? 'net' : 'defend');
          if (p.stance === 'net') net++; else defend++;
        }
      }
    }
    expect(net).toBeGreaterThan(20);
    expect(defend).toBeGreaterThan(20);
  });
});
