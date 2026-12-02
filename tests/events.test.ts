import { describe, expect, it } from 'vitest';
import { EFFICIENCY, EVENT_AMOUNTS } from '../src/grow/constants';
import { applyEffects, pickEvent, resolveEvent } from '../src/grow/events';
import { PANEL_EVENTS } from '../src/grow/panelEvents';
import { addEfficiency, practiceGain } from '../src/grow/practice';
import { PRACTICE } from '../src/grow/cards';
import { enroll } from '../src/grow/roster';
import { finishStep, Season, useQuickBouts } from '../src/grow/season';
import { Rng } from '../src/sim/rng';
import type { Squad } from '../src/sim/types';
useQuickBouts();

function squad(seed: number): Squad {
  const sq: Squad = { players: [], captainId: null };
  const rng = new Rng(seed);
  enroll(sq, -1, 'male', rng);
  enroll(sq, 0, 'male', rng);
  return sq;
}

describe('練習効率', () => {
  it('倍率は決まった値。アップ同士・ダウン同士は強い方で回数は長い方、アップとダウンは打ち消し合う', () => {
    expect(EFFICIENCY.up).toEqual({ small: 1.2, normal: 1.5, big: 2.0 });
    expect(EFFICIENCY.down).toEqual({ small: 0.9, normal: 0.75, big: 0.5 });
    const p = squad(1).players[0];
    addEfficiency(p, 1.2, 2);
    addEfficiency(p, 1.5, 1);
    expect(p.efficiency).toEqual({ mul: 1.5, left: 2 });
    addEfficiency(p, 0.9, 1);
    expect(p.efficiency).toBeNull();
    addEfficiency(p, 0.75, 1);
    addEfficiency(p, 0.5, 1);
    expect(p.efficiency).toEqual({ mul: 0.5, left: 1 });
  });

  it('練習カードを使った回数で減り、そのカードの練習に掛かる。休養・練習指示のカードは数えない', () => {
    const sq = squad(2);
    const s = new Season({ seed: 3, squad: sq, events: [] });
    const p = sq.players[0];
    addEfficiency(p, 2.0, 2);
    s.hand[0] = { days: 2, practiceId: '', special: 'rest' };
    finishStep(s, s.useCard(0));
    expect(p.efficiency).toEqual({ mul: 2.0, left: 2 });
    s.hand[0] = { days: 0, practiceId: '', special: 'instruction' };
    s.useCard(0);
    expect(p.efficiency!.left).toBe(2);
    // 練習カード：経験が2倍入る（同じ状態の選手と比べる）
    const q = sq.players[1];
    for (const k of ['jump', 'power', 'speed', 'technique', 'block', 'stamina'] as const) { q[k] = p[k]; q.exp[k] = 0; p.exp[k] = 0; }
    q.energy = p.energy; q.practice = { ...p.practice };
    const g1 = practiceGain(p, PRACTICE.dash, 1, 2).speed!;
    expect(g1).toBeCloseTo(practiceGain(q, PRACTICE.dash, 1).speed! * 2);
    s.hand[0] = { days: 1, practiceId: 'dash' };
    while (s.pendingMatch || s.pending) { if (s.pending) s.choose(0); else s.playMatch(); }
    const before = p.speed + p.exp.speed, beforeQ = q.speed + q.exp.speed;
    finishStep(s, s.useCard(0));
    expect(p.efficiency!.left).toBe(1);
    expect((p.speed + p.exp.speed - before) / (q.speed + q.exp.speed - beforeQ)).toBeCloseTo(2, 1);
    s.hand[0] = { days: 1, practiceId: 'dash' };
    while (s.pendingMatch || s.pending) { if (s.pending) s.choose(0); else s.playMatch(); }
    finishStep(s, s.useCard(0));
    expect(p.efficiency).toBeNull();
  });
});

describe('パネルのイベント第1弾', () => {
  it('青5・赤6・白4・特訓。ID はかぶらない', () => {
    const count = (k: string) => PANEL_EVENTS.filter(e => e.trigger.panel?.includes(k as never)).length;
    expect([count('blue'), count('red'), count('white'), count('training')]).toEqual([5, 6, 4, 1]);
    expect(new Set(PANEL_EVENTS.map(e => e.id)).size).toBe(PANEL_EVENTS.length);
  });

  it('「〇〇たち」のイベントは何人かに効き、白パネルは結果の文章と効果が分かれる', () => {
    const sq = squad(4);
    const w = { year: 1, month: 5, players: sq.players, flags: {}, money: 0 };
    const rng = new Rng(5);
    const video = PANEL_EVENTS.filter(e => e.id === 'blue-video');
    const ev = pickEvent(video, { panel: 'blue' }, w, rng)!;
    expect(ev.groupIds!.length).toBeGreaterThanOrEqual(2);
    expect(ev.text).toMatch(/^.+たちが、強豪校の試合のビデオを見て研究している$/);
    resolveEvent(ev, w, video, rng);
    for (const id of ev.groupIds!) expect(sq.players.find(p => p.id === id)!.efficiency).toEqual({ mul: EFFICIENCY.up.big, left: 1 });
    const rain = PANEL_EVENTS.filter(e => e.id === 'white-rain');
    const texts = new Set<string>();
    for (let k = 0; k < 30; k++) { const e2 = pickEvent(rain, { panel: 'white' }, w, rng)!; resolveEvent(e2, w, rain, rng); texts.add(e2.resultText!); }
    expect(texts).toEqual(new Set(['それでもみんな集中している', 'みんなばててしまった']));
  });

  it('突き指は体力の低い選手ほど選ばれやすく、能力と体力が少し下がる', () => {
    const sq = squad(6);
    for (const p of sq.players) p.energy = 100;
    sq.players[0].energy = 0;
    const w = { year: 1, month: 5, players: sq.players, flags: {}, money: 0 };
    const rng = new Rng(7);
    const finger = PANEL_EVENTS.filter(e => e.id === 'red-finger');
    let low = 0;
    for (let k = 0; k < 400; k++) if (pickEvent(finger, { panel: 'red' }, w, rng)!.subjectId === sq.players[0].id) low++;
    expect(low / 400).toBeGreaterThan(1.5 / sq.players.length);
    const p = sq.players[1];
    const sum = p.jump + p.power + p.speed + p.technique + p.block + p.stamina;
    applyEffects(finger[0].effects!, w, p.id, rng);
    expect(p.jump + p.power + p.speed + p.technique + p.block + p.stamina).toBe(sum - EVENT_AMOUNTS.abilityDown);
    expect(p.energy).toBe(100 - EVENT_AMOUNTS.energyDown);
  });

  it('特訓：3人から1人を選び、その選手が挑戦する特能を3つから選ぶ。信頼が上がり、成功すると特能、どちらでも練習効率アップ', () => {
    let success = 0, fail = 0;
    for (let seed = 1; seed <= 40 && !(success && fail); seed++) {
      const sq = squad(seed);
      const s = new Season({ seed, squad: sq, events: PANEL_EVENTS.filter(e => e.id === 'training') });
      for (let k = 0; k < 300 && !s.pending && !s.over; k++) {
        while (s.pendingMatch) s.playMatch();
        if (s.skillOffer) s.answerSkill(null);
        if (s.matchChoices) s.chooseMatch(0);
        if (s.matchInvite) s.answerInvite(false);
        if (!s.pending) finishStep(s, s.useCard(s.firstUsable()));
      }
      if (!s.pending) continue;
      expect(s.pending.def.choices).toHaveLength(3);
      const p = sq.players.find(x => x.id === s.pending!.groupIds![1])!;
      const trust = p.trust, traits = p.traits.length;
      s.choose(1);
      // 2段目：その選手が挑戦する特能を、候補（3つ。持っていない青特能）から選ぶ。結果はまだ出ない
      expect(s.pending!.def.special).toBe('trainingTrait');
      expect(s.pending!.groupIds).toEqual([p.id]);
      const cands = s.pending!.traitIds!;
      expect(cands.length).toBe(3);
      expect(cands.every(id => !p.traits.includes(id))).toBe(true);
      expect(p.trust).toBe(trust);
      s.choose(2);
      const msg = s.takeMessages().map(m => m.text).join();
      if (p.traits.length > traits) expect(p.traits[p.traits.length - 1]).toBe(cands[2]);
      expect(p.trust).toBeGreaterThan(Math.min(99, trust));
      expect(p.efficiency!.mul).toBeGreaterThan(1);
      if (p.traits.length > traits) { success++; expect(msg).toMatch(/を身につけた！$/); } else { fail++; expect(msg).toContain('惜しくも身につけられなかった'); }
    }
    expect(success).toBeGreaterThan(0);
    expect(fail).toBeGreaterThan(0);
  });
});
