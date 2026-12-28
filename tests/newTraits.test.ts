import { describe, expect, it } from 'vitest';
import { simulateRally } from '../src/sim/rally';
import { makeTeam, rotate } from '../src/sim/sample';
import { gainTrait, hasTrait, traitDefs } from '../src/sim/traits';
import type { RallyRecord, Role, TeamState } from '../src/sim/types';
import { blueTraitsFor } from '../src/grow/season';

const edit = (t: TeamState, id: string | null, roles: Role[], tech?: number): TeamState => {
  const f = (p: TeamState['rotation'][0]['player'], r: Role) => (roles.includes(r) ? { ...p, ...(tech ? { technique: tech } : {}), traits: id ? [...p.traits, id] : p.traits } : p);
  return { ...t, rotation: t.rotation.map(s => ({ ...s, player: f(s.player, s.role) })), libero: t.libero && f(t.libero, 'L') };
};
function rallies(id: string | null, roles: Role[], n: number, tech?: number): RallyRecord[] {
  return Array.from({ length: n }, (_, i) => {
    const s = i + 1;
    let A = edit(makeTeam(21, 'A', 'male', 55), id, roles, tech), B = makeTeam(22, 'B', 'male', 55);
    for (let k = 0; k < s % 6; k++) A = rotate(A);
    for (let k = 0; k < (s >> 3) % 6; k++) B = rotate(B);
    return simulateRally({ gender: 'male', teams: { A, B }, serving: s % 2 ? 'A' : 'B', seed: s });
  });
}
const sets = (rs: RallyRecord[]) => rs.flatMap(r => r.events.flatMap(e => (e.type === 'action' && e.action === 'set' && e.team === 'A' ? [e] : [])));

describe('新しい特能', () => {
  it('ジャンプトス◯・◎・空中司令塔：テクニックが低くてもジャンプトスができる。なければできない', () => {
    expect(sets(rallies(null, ['S'], 500, 40)).some(e => e.info?.jumpSet)).toBe(false);
    for (const id of ['jumpSetOk', 'jumpSetPro', 'airCommander']) expect(sets(rallies(id, ['S'], 500, 40)).some(e => e.info?.jumpSet), id).toBe(true);
  });
  it('◎を覚えると◯は外れ、◎があれば◯は覚えない。金は◎も◯も置き換える', () => {
    const p = { ...makeTeam(1, 'A', 'male', 55).rotation.find(s => s.role === 'S')!.player, traits: ['jumpSetOk'] };
    gainTrait(p, 'jumpSetPro');
    expect(p.traits).toEqual(['jumpSetPro']);
    gainTrait(p, 'jumpSetOk');
    expect(p.traits).toEqual(['jumpSetPro']);
    expect(blueTraitsFor(p, ['technique'], 'S').some(t => t.id === 'jumpSetOk')).toBe(false);
    const q = { ...p, traits: ['jumpSetOk', 'jumpSetPro', 'airCommander'] };
    expect(traitDefs(q).map(d => d.id)).toEqual(['airCommander']);
    expect(hasTrait(q, 'jumpSetOk')).toBe(true);
  });
  it('立て直し◯は立ち直りが早く、起き上がりが遅いは遅い', () => {
    const all: Role[] = ['S', 'OH', 'MB', 'OP', 'L'];
    const avg = (id: string | null) => {
      const v = rallies(id, all, 200).flatMap(r => r.events.flatMap(e => (e.type === 'posture' && e.kind === 'land' && r.placements.find(p => p.playerId === e.playerId)!.team === 'A' ? [e.until - e.t] : [])));
      return v.reduce((a, b) => a + b, 0) / v.length;
    };
    const base = avg(null);
    expect(avg('quickRecover')).toBeLessThan(base);
    expect(avg('slowRecover')).toBeGreaterThan(base);
  });
  it('二段アンダー派は、二段トスをアンダーハンドで上げ、トスの反則をしない', () => {
    const second = sets(rallies('secondUnderhand', ['OH', 'MB', 'OP', 'L'], 800)).filter(e => e.info?.secondary);
    expect(second.length).toBeGreaterThan(10);
    expect(second.every(e => !e.info?.handling)).toBe(true);
    expect(second.filter(e => e.info?.setType).every(e => e.info?.underhand)).toBe(true);
  });
});
