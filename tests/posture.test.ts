import { describe, expect, it } from 'vitest';
import { RECOVER, RECOVER_SPEED } from '../src/sim/constants';
import { simulateRally } from '../src/sim/rally';
import { makeTeam, rotate } from '../src/sim/sample';
import type { Gender, RallyEvent, RallyRecord } from '../src/sim/types';

type Ev<T extends RallyEvent['type']> = Extract<RallyEvent, { type: T }>;

function rallies(n: number): RallyRecord[] {
  const out: RallyRecord[] = [];
  for (let s = 1; s <= n; s++) {
    const g: Gender = s % 2 ? 'male' : 'female';
    let A = makeTeam(1, 'A', g, 55), B = makeTeam(2, 'B', g, 55);
    for (let i = 0; i < s % 6; i++) A = rotate(A);
    for (let i = 0; i < (s >> 3) % 6; i++) B = rotate(B);
    out.push(simulateRally({ gender: g, teams: { A, B }, serving: s % 2 ? 'A' : 'B', seed: s }));
  }
  return out;
}

/** ありえない続き方：立ち直る前に次の動きを始める・倒れたまま動く・跳んでいる間に横へ動く */
function impossible(rec: RallyRecord): string[] {
  const bad: string[] = [];
  const ev = rec.events;
  for (const p of ev.filter((e): e is Ev<'posture'> => e.type === 'posture')) {
    const mine = ev.filter(e => 'playerId' in e && e.playerId === p.playerId && e.type !== 'posture' && e.type !== 'point');
    for (const e of mine) {
      if (e.t > p.t + 1e-6 && e.t < p.until - 1e-6) bad.push(`${p.kind}→${e.type}`);
      if (e.type === 'move' && e.t < p.t - 1e-6 && e.t + e.dur > p.t + 0.01) bad.push(`${p.kind}→続く移動`);
    }
  }
  for (const j of ev.filter((e): e is Ev<'jump'> => e.type === 'jump')) {
    if (j.oneFoot) continue; // ブロードは空中で横に流れて打つ
    const air = ev.filter((e): e is Ev<'move'> => e.type === 'move' && e.playerId === j.playerId && e.t < j.t + j.dur - 0.02 && e.t + e.dur > j.t + 0.02);
    if (air.length) bad.push('空中で移動');
  }
  return bad;
}

describe('体勢と立ち直り', () => {
  const recs = rallies(300);
  it('ありえない続き方が起きない', () => {
    const bad = recs.flatMap(impossible);
    expect(bad).toEqual([]);
  });
  it('着地・崩れたレシーブ・倒れた体勢が記録に残り、立ち直る時間は定数 × スピードによる幅の中', () => {
    const ps = recs.flatMap(r => r.events.filter((e): e is Ev<'posture'> => e.type === 'posture'));
    for (const k of ['land', 'lunge', 'dive'] as const) {
      const xs = ps.filter(p => p.kind === k);
      expect(xs.length).toBeGreaterThan(0);
      for (const p of xs) {
        expect(p.until - p.t).toBeGreaterThan(RECOVER[k] * RECOVER_SPEED.min - 0.01);
        expect(p.until - p.t).toBeLessThan(RECOVER[k] * RECOVER_SPEED.max + 0.01);
      }
    }
  });
  it('倒れた選手は、立ち直るまでスパイクの助走に入らない（トスが上がらない）', () => {
    for (const r of recs) {
      for (const p of r.events.filter((e): e is Ev<'posture'> => e.type === 'posture' && e.kind === 'dive')) {
        const sp = r.events.find(e => e.type === 'action' && e.playerId === p.playerId && e.action === 'spike' && e.t > p.t && e.t < p.until + 0.5);
        expect(sp).toBeUndefined();
      }
    }
  });
});
