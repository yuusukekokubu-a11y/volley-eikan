import { describe, expect, it } from 'vitest';
import { Career } from '../src/grow/career';
import { buildLineup, planOf, replaceLibero, replaceStarter, rotateLineup, swapSlots } from '../src/grow/lineup';
import { enroll } from '../src/grow/roster';
import { finishStep, useQuickBouts, type Season } from '../src/grow/season';
import { Rng } from '../src/sim/rng';
import type { Squad } from '../src/sim/types';
import { saveTo, loadFrom, type Store } from '../src/grow/save';
useQuickBouts();

function squad(seed: number): Squad {
  const sq: Squad = { players: [], captainId: null };
  const rng = new Rng(seed);
  for (const y of [0, 0, 1]) enroll(sq, y, 'male', rng);
  for (const p of sq.players) for (const k of ['jump', 'power', 'speed', 'technique', 'block', 'stamina'] as const) p[k] = 95;
  return sq;
}

function until(s: Season, done: () => boolean) {
  let guard = 0;
  while (!done() && !s.over && guard++ < 1500) {
    if (s.pendingMatch) { s.playMatch(); continue; }
    if (s.skillOffer) { s.answerSkill(null); continue; }
    while (s.pending) s.choose(0);
    if (s.matchChoices) { s.chooseMatch(0); continue; }
    if (s.matchInvite) { s.answerInvite(false); continue; }
    finishStep(s, s.useCard(s.firstUsable()));
    while (s.pending) s.choose(0);
    if (s.skillOffer) s.answerSkill(null);
  }
}

describe('試合前の設定（スタメン・並び・作戦）', () => {
  it('並びの入れ替え・回す・控えとの交代・リベロの交代', () => {
    const ps = squad(1).players;
    let l = buildLineup(ps, null, '自校', { attack: 'balance', block: 'spread', receive: 'back' });
    const first = l.team.rotation.map(s => s.player.id);
    l = swapSlots(l, 0, 3);
    expect(l.team.rotation[0].player.id).toBe(first[3]);
    l = rotateLineup(l);
    expect(l.team.rotation[5].player.id).toBe(first[3]);
    const b = l.bench[0];
    const out = l.team.rotation[2];
    l = replaceStarter(l, 2, b.id);
    expect(l.team.rotation[2]).toEqual({ role: out.role, player: b });
    expect(l.bench.some(p => p.id === out.player.id)).toBe(true);
    const lb = l.bench[0];
    const oldLib = l.team.libero!;
    l = replaceLibero(l, lb.id);
    expect(l.team.libero!.id).toBe(lb.id);
    expect(l.bench.some(p => p.id === oldLib.id)).toBe(true);
    // 並びの形で持って、作り直すと同じ
    const again = buildLineup(ps, planOf(l.team), '自校', l.team.tactics);
    expect(planOf(again.team)).toEqual(planOf(l.team));
    expect(again.bench.length).toBe(l.bench.length);
    // 並びの選手がいなければ自動で決め直す
    const short = buildLineup(ps.filter(p => p.id !== l.team.rotation[0].player.id), planOf(l.team), '自校', l.team.tactics);
    expect(short.team.rotation.length).toBe(6);
  });

  it('決めた並びと作戦が試合に使われ、次の試合にも引き継がれる。セーブにも残る', () => {
    const c = new Career({ seed: 5, squad: squad(5), events: [] });
    const s = c.season;
    until(s, () => !!s.pendingMatch);
    let l = s.ownLineup(s.defaultRegistration());
    l = rotateLineup(swapSlots(l, 1, 4));
    s.setMatchPlan({ lineup: planOf(l.team), tactics: { attack: 'quick', block: 'bunch', receive: 'front' } });
    const setup = s.matchSetup();
    expect(planOf(setup.options.teams.A)).toEqual(planOf(l.team));
    expect(setup.options.teams.A.tactics.attack).toBe('quick');
    const mem = new Map<string, string>();
    const store: Store = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => { mem.set(k, v); }, removeItem: k => { mem.delete(k); } };
    saveTo(store, c);
    const c2 = loadFrom(store)!;
    expect(c2.season.matchPlan).toEqual(s.matchPlan);
    s.playMatch();
    until(s, () => !!s.pendingMatch);
    expect(s.matchSetup().options.teams.A.tactics.receive).toBe('front');
  });

  it('大会の登録：1試合目の後は、その大会の間は変えられない', () => {
    const c = new Career({ seed: 7, squad: squad(7), events: [] });
    const s = c.season;
    until(s, () => s.pendingMatch?.kind === 'tournament');
    expect(s.registrationLocked).toBe(false);
    const all = s.squad.players.filter(p => !p.retired).map(p => p.id);
    const reg = s.defaultRegistration();
    const other = all.filter(id => !reg.includes(id));
    expect(other.length).toBeGreaterThan(0);
    // 登録を変えて1試合目
    const changed = [...reg.slice(0, -1), other[0]];
    let used = changed;
    try { s.matchSetup(changed); } catch { used = reg; }
    const tid = s.pendingMatch!.tournamentId;
    s.playMatch(used);
    until(s, () => !!s.pendingMatch || !!s.tournaments[tid!]?.over);
    expect(s.pendingMatch?.tournamentId).toBe(tid);
    {
      expect(s.registrationLocked).toBe(true);
      expect(s.defaultRegistration()).toEqual(used);
      // 違う登録を渡しても、決まった登録で試合をする
      expect(s.matchSetup(all.slice(0, 12)).registered).toEqual(used);
    }
  });
});
