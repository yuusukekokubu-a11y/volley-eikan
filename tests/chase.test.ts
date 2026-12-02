import { describe, expect, it } from 'vitest';
import { Match } from '../src/sim/game';
import { makeBench, makeTeam } from '../src/sim/sample';
import type { RallyRecord } from '../src/sim/types';
import { isHighlight } from '../src/view/highlight';

function rallies(seed: number, gender: 'male' | 'female'): RallyRecord[] {
  const m = new Match({ gender, bestOf: 3, seed, teams: { A: makeTeam(1, 'A', gender, 55), B: makeTeam(2, 'B', gender, 55) }, bench: { A: makeBench(1, 'A', gender, 55), B: makeBench(2, 'B', gender, 55) } });
  const out: RallyRecord[] = [];
  while (m.phase !== 'over') {
    const g = m.startSet(); g.takePendingStop();
    while (!g.over) out.push(g.next().rec);
    m.finishSet();
  }
  return out;
}

describe('乱れたボールを走って追いかける', () => {
  it('追いかけるのは触った本人以外で、飛びついて低いところで触る。追いついた後は相手コートへ返すか、味方につなぐ。見せ場になる', () => {
    let chases = 0, returned = 0, connected = 0;
    for (let seed = 1; seed <= 6; seed++) for (const r of rallies(seed, 'male')) {
      const acts = r.events.filter((e): e is Extract<typeof e, { type: 'action' }> => e.type === 'action');
      acts.forEach((a, i) => {
        if (!a.info?.chase) return;
        chases++;
        const prev = acts[i - 1];
        expect(prev && prev.playerId).not.toBe(a.playerId); // 同じ選手が続けて触らない
        expect(a.pos.z).toBeLessThan(0.5); // 走って飛びつき、低いところで触る
        const next = acts[i + 1];
        if (next) {
          const sameTeam = r.placements.find(p => p.playerId === next.playerId)!.team === r.placements.find(p => p.playerId === a.playerId)!.team;
          if (sameTeam) connected++; else returned++;
        }
        expect(isHighlight(r, { A: 0, B: 0 }, false, false)).toBe(true);
      });
    }
    expect(chases).toBeGreaterThan(5);
    expect(returned).toBeGreaterThan(connected);
  });
});
