import { describe, expect, it } from 'vitest';
import type { PlayerFrame } from '../src/view/playback';
import { bumpForm, DIVE_FORM, diveDown, hipHeight, hitShare, JUMP_FORM, SPIKE_FORM, spikeForm, targetJoints } from '../src/view/pose';

const base: PlayerFrame = {
  id: 'p', team: 'A', number: 1, role: 'OH', height: 1.85, x: 0, y: 0, z: 0,
  pose: 'ready', poseT: 0, speed: 0, vx: 0, vy: 0, ax: 0, ay: 0, moveKind: 'none', moveT: 0, moveLen: 0, jumpPhase: 'none', jumpT: 0,
};
const L = 1.85 * 0.47 / 2;

describe('人形のポーズ', () => {
  it('待機は軽く、レシーブの構えは深く膝を曲げて腰が低い', () => {
    const ready = targetJoints(base, 0);
    const recv = targetJoints({ ...base, pose: 'receive', poseT: 0.5 }, 0);
    expect(ready.kneeN).toBeGreaterThan(0.3);
    expect(recv.kneeN).toBeGreaterThan(ready.kneeN);
    expect(hipHeight(recv, L, L)).toBeLessThan(hipHeight(ready, L, L));
  });

  it('移動中は脚を交互に振る', () => {
    const a = targetJoints({ ...base, speed: 4 }, Math.PI / 2);
    expect(a.thighN).toBeGreaterThan(a.thighF);
    const b = targetJoints({ ...base, speed: 4 }, -Math.PI / 2);
    expect(b.thighN).toBeLessThan(b.thighF);
  });

  it('踏み込みで沈んでから伸び上がり、空中の真ん中で脚をたたみ、着地で沈む', () => {
    const prep = targetJoints({ ...base, jumpPhase: 'prep', jumpT: JUMP_FORM.sinkShare }, 0);
    const kick = targetJoints({ ...base, jumpPhase: 'prep', jumpT: 1 }, 0);
    const air = targetJoints({ ...base, jumpPhase: 'air', jumpT: 0.5 }, 0);
    const takeoff = targetJoints({ ...base, jumpPhase: 'air', jumpT: 0 }, 0);
    const land = targetJoints({ ...base, jumpPhase: 'land', jumpT: JUMP_FORM.landShare }, 0);
    const ready = targetJoints(base, 0);
    expect(prep.kneeN).toBeGreaterThan(ready.kneeN);
    expect(kick.kneeN).toBeLessThan(ready.kneeN);
    expect(air.kneeN).toBeGreaterThan(takeoff.kneeN);
    expect(land.kneeN).toBeGreaterThan(ready.kneeN);
  });

  it('飛びつきでは体ごと前に倒れる', () => {
    const d = targetJoints({ ...base, pose: 'dive', poseT: 0.45 }, 0);
    expect(d.pitch).toBeGreaterThan(1);
  });

  it('動作の腕のポーズは脚のポーズと組み合わさる（ブロック中に空中で脚をたたむ）', () => {
    const j = targetJoints({ ...base, pose: 'block', poseT: 0.5, jumpPhase: 'air', jumpT: 0.5 }, 0);
    expect(j.armN).toBeGreaterThan(Math.PI * 0.9);
    expect(j.kneeN).toBeGreaterThan(1);
  });
});

describe('スパイク・フェイントの腕', () => {
  it('スパイクは振りかぶって（頭の後ろ）、打つ瞬間は上、打った後は振り下ろす', () => {
    const c = hitShare('spike');
    const cock = spikeForm('spike', c - SPIKE_FORM.swing - 0.01);
    const hit = spikeForm('spike', c);
    const fin = spikeForm('spike', 1);
    expect(cock[0]).toBeGreaterThan(Math.PI);
    expect(hit[0]).toBeCloseTo(SPIKE_FORM.hit, 5);
    expect(fin[0]).toBeLessThan(Math.PI * 0.3);
    expect(cock[4]).toBeLessThan(0);
    expect(spikeForm('spike', c + 0.15)[4]).toBeGreaterThan(0);
  });

  it('フェイントは腕を伸ばして触り、振り抜かない', () => {
    const c = hitShare('tip');
    expect(spikeForm('tip', c)[0]).toBeCloseTo(SPIKE_FORM.tip.reach, 5);
    expect(spikeForm('tip', 1)[0]).toBeGreaterThan(Math.PI * 0.5);
  });
});

describe('レシーブ・ディグの形', () => {
  it('触る時は手を組み、サーブレシーブは膝を伸ばして押し出す', () => {
    const at = bumpForm('push', 0.6, 0.6), after = bumpForm('push', 0.95, 0.6), early = bumpForm('push', 0.05, 0.6);
    expect(at.clasp).toBeCloseTo(1);
    expect(early.clasp).toBe(0);
    expect(after.thigh).toBeLessThan(at.thigh);
    expect(after.knee).toBeLessThan(at.knee);
    expect(after.arm).toBeGreaterThan(at.arm);
  });
  it('強打のディグは触った後に腕を体の方へ引き、膝をさらに沈める', () => {
    const at = bumpForm('absorb', 0.5, 0.5), after = bumpForm('absorb', 0.75, 0.5);
    expect(after.arm).toBeLessThan(at.arm);
    expect(after.elbow).toBeGreaterThan(at.elbow);
    expect(after.knee).toBeGreaterThan(at.knee);
  });
});

describe('飛び込んだ後の起き上がり', () => {
  it('触った後は床に伏せ、立ち直る時刻に向けて起き上がる', () => {
    expect(diveDown(-0.5, 1.2)).toBe(0);
    expect(diveDown(0.3, 1.2)).toBe(1);
    expect(diveDown(1.2 - DIVE_FORM.getUp / 2, 1.2)).toBeGreaterThan(0);
    expect(diveDown(1.2 - DIVE_FORM.getUp / 2, 1.2)).toBeLessThan(1);
    expect(diveDown(1.2, 1.2)).toBe(0);
  });
});
