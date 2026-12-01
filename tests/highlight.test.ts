import { describe, expect, it } from 'vitest';
import { Match } from '../src/sim/game';
import { makeBench, makeTeam } from '../src/sim/sample';
import { HIGHLIGHT } from '../src/view/common';
import { isHighlight, netCrossings } from '../src/view/highlight';
import type { RallyRecord } from '../src/sim/types';

/** 1試合のラリーを、前の得点・最終セットか・後で止まるかと一緒に集める */
function rallies(seed: number) {
  const m = new Match({
    gender: 'male', bestOf: 3, seed,
    teams: { A: makeTeam(1, 'A', 'male', 55), B: makeTeam(2, 'B', 'male', 55) },
    bench: { A: makeBench(1, 'A', 'male', 55), B: makeBench(2, 'B', 'male', 55) },
  });
  const out: { rec: RallyRecord; before: { A: number; B: number }; final: boolean; stop: boolean }[] = [];
  while (m.phase !== 'over') {
    const g = m.startSet();
    g.takePendingStop();
    while (!g.over) {
      const before = { ...g.score };
      const { rec, stop } = g.next();
      out.push({ rec, before, final: g.target === 15, stop: !!stop });
    }
    m.finishSet();
  }
  return out;
}

describe('ハイライトの見せ場', () => {
  it('止まる直前・終盤・長いラリー・ブロックの上からは見せ場。それ以外の序盤の短いラリーは流す', () => {
    const list = rallies(3);
    for (const r of list) {
      const hl = isHighlight(r.rec, r.before, r.final, r.stop);
      if (r.stop) expect(hl).toBe(true);
      if (Math.max(r.before.A, r.before.B) >= (r.final ? HIGHLIGHT.finalEndgameFrom : HIGHLIGHT.endgameFrom)
        && Math.abs(r.before.A - r.before.B) <= HIGHLIGHT.endgameGap) expect(hl).toBe(true);
      if (netCrossings(r.rec) >= HIGHLIGHT.longRallyCrossings) expect(hl).toBe(true);
    }
    const shown = list.filter(r => isHighlight(r.rec, r.before, r.final, r.stop)).length;
    // 全部でも、ほとんどなしでもない
    expect(shown).toBeGreaterThan(list.length * 0.1);
    expect(shown).toBeLessThan(list.length * 0.6);
  });
});
