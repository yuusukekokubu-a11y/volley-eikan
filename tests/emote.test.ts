import { describe, expect, it } from 'vitest';
import { simulateRally } from '../src/sim/rally';
import { makeTeam } from '../src/sim/sample';
import { EMOTE } from '../src/view/emote';
import { Playback } from '../src/view/playback';

const A = makeTeam(1, 'A', 'male', 55), B = makeTeam(2, 'B', 'male', 55);
const rally = (s: number) => simulateRally({ gender: 'male', teams: { A, B }, serving: s % 2 ? 'A' : 'B', seed: s });

describe('得点の後の喜ぶ・悔しがる動き', () => {
  it('得点した側は喜び、取られた側は悔しがる。得点の前は何もしない', () => {
    for (let s = 1; s <= 40; s++) {
      const rec = rally(s);
      const pt = rec.events.find(e => e.type === 'point')!;
      if (pt.type !== 'point') continue;
      const pb = new Playback(rec);
      expect(pb.frame(pt.t).players.every(p => !p.emote)).toBe(true);
      const fr = pb.frame(pt.t + EMOTE.total);
      for (const p of fr.players) {
        if (!p.emote) continue;
        const cheer = ['fist', 'raise', 'clap', 'highFive', 'jump'].includes(p.emote.kind);
        expect(cheer).toBe(p.team === pt.winner);
      }
      // ほとんどの選手が、得点から1.5秒のうちに形を取っている
      expect(fr.players.filter(p => p.emote).length).toBeGreaterThanOrEqual(8);
    }
  });

  it('試合の記録（得点・ボール・触った時刻と位置）は変わらず、同じラリーは同じ動き', () => {
    const rec = rally(8);
    const before = JSON.stringify(rec);
    const a = new Playback(rec), b = new Playback(rec);
    const t = rec.duration + 1;
    expect(JSON.stringify(a.frame(t).players.map(p => p.emote))).toBe(JSON.stringify(b.frame(t).players.map(p => p.emote)));
    expect(JSON.stringify(rec)).toBe(before);
    // 得点の前の見た目は、動きがない時と同じ
    const off = new Playback(rec, undefined, null);
    const pt = rec.events.find(e => e.type === 'point')!;
    expect(JSON.stringify(a.frame(pt.t - 0.1))).toBe(JSON.stringify(off.frame(pt.t - 0.1)));
  });

  it('セットや試合が決まった時は、得点した側の全員が集まって跳ぶ', () => {
    const rec = rally(8);
    const pt = rec.events.find(e => e.type === 'point')!;
    const fr = new Playback(rec, undefined, 2).frame(pt.t + EMOTE.total);
    const w = fr.players.filter(p => p.team === pt.winner);
    expect(w.every(p => p.emote?.kind === 'jump')).toBe(true);
    const cx = w.reduce((s, p) => s + p.x, 0) / w.length, cy = w.reduce((s, p) => s + p.y, 0) / w.length;
    expect(Math.max(...w.map(p => Math.hypot(p.x - cx, p.y - cy)))).toBeLessThan(3);
  });
});
