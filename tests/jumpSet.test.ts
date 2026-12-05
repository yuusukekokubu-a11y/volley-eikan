import { describe, expect, it } from 'vitest';
import { JUMP_SET } from '../src/sim/constants';
import { simulateRally } from '../src/sim/rally';
import { makeTeam, rotate } from '../src/sim/sample';
import type { Gender, RallyEvent } from '../src/sim/types';

type Ev<T extends RallyEvent['type']> = Extract<RallyEvent, { type: T }>;

describe('ジャンプトス', () => {
  it('良い返球の時に跳んで上げ、着地の体勢を記録する。テクニックの基準に届かないセッターはしない', () => {
    let n = 0;
    for (let s = 1; s <= 400; s++) {
      const g: Gender = s % 2 ? 'male' : 'female';
      let A = makeTeam(1 + (s % 7), 'A', g, 60), B = makeTeam(20 + (s % 5), 'B', g, 60);
      for (let i = 0; i < s % 6; i++) A = rotate(A);
      const rec = simulateRally({ gender: g, teams: { A, B }, serving: s % 2 ? 'A' : 'B', seed: s });
      const players = [A, B].flatMap(t => [...t.rotation.map(r => r.player), t.libero]);
      for (const a of rec.events.filter((e): e is Ev<'action'> => e.type === 'action' && e.action === 'set' && !!e.info?.jumpSet)) {
        n++;
        const p = players.find(x => x?.id === a.playerId)!;
        expect(p.technique).toBeGreaterThanOrEqual(JUMP_SET.techMin - 15); // 特能・調子の上下を見込んだ余裕
        const j = rec.events.find((e): e is Ev<'jump'> => e.type === 'jump' && e.playerId === a.playerId && e.t <= a.t && e.t + e.dur >= a.t);
        expect(j).toBeTruthy();
        const land = rec.events.find((e): e is Ev<'posture'> => e.type === 'posture' && e.playerId === a.playerId && e.kind === 'land' && Math.abs(e.t - j!.t - j!.dur) < 0.01);
        expect(land).toBeTruthy();
      }
    }
    expect(n).toBeGreaterThan(0);
  });
});
