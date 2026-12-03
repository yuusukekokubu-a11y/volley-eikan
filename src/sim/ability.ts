// 能力値から試合で使う値を出す。

import { accelAt, accelSpan } from './accel';
import { APTITUDE, BODY } from './constants';
import type { Abilities, Player, Role } from './types';

export type AbilityKey = Exclude<keyof Abilities, 'height' | 'stamina'>;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 調子と疲れを反映した能力値（身長は変わらない） */
export function effective(p: Player, key: AbilityKey, fatigue = 0): number {
  const cond = 1 + p.condition * BODY.conditionStep;
  const tired = 1 - clamp(fatigue, 0, 1) * BODY.fatigueMaxDrop;
  return clamp(p[key] * cond * tired, 0, 120);
}

/** 指高（cm） */
export function standingReachCm(heightCm: number): number {
  return heightCm * BODY.standingReachRatio;
}

/** 跳び上がりの高さ（cm）。跳躍の値だけで決まる */
export function jumpHeightCm(jump: number): number {
  return BODY.jumpMinCm + ((BODY.jumpMaxCm - BODY.jumpMinCm) * clamp(jump, 0, 120)) / 100;
}

/** スパイクの打点（cm）。身長と跳躍だけから計算する */
export function hitHeightCm(heightCm: number, jump: number): number {
  return standingReachCm(heightCm) + jumpHeightCm(jump);
}

/** ブロックの到達点（cm）。身長と跳躍だけから計算する */
export function blockReachCm(heightCm: number, jump: number): number {
  return standingReachCm(heightCm) + jumpHeightCm(jump) * BODY.blockJumpRatio;
}

/** ポジション適性による効きの割合（4段階） */
export function aptitudeFactor(p: Player, role: Role): number {
  return APTITUDE.factor[p.aptitude[role]] ?? APTITUDE.factor[0];
}

/** 走る速さの上限（一番速いところ、m/s） */
export function runSpeed(speed: number): number {
  return BODY.runSpeedMin + ((BODY.runSpeedMax - BODY.runSpeedMin) * clamp(speed, 0, 120)) / 100;
}

/** 止まった所から走り出して、time 秒で進める距離（加速して上限の速さに達したら、そのまま走る） */
export function runDist(time: number, speed: number): number {
  if (time <= 0) return 0;
  return accelAt(0, runSpeed(speed), time).d;
}

/** 止まった所から走り出して d 先で止まるまでの時間（加速・上限の速さ・減速） */
export function runTime(d: number, speed: number): number {
  if (d <= 0) return 0;
  const vmax = runSpeed(speed), b = BODY.runDecel;
  const need = (v: number) => accelSpan(0, v).d + (v * v) / (2 * b);
  if (d >= need(vmax)) return accelSpan(0, vmax).t + (d - need(vmax)) / vmax + vmax / b;
  let lo = 0, hi = vmax;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (need(m) < d) lo = m; else hi = m; }
  return accelSpan(0, hi).t + hi / b;
}

export function sideSpeed(speed: number): number {
  return BODY.sideSpeedMin + ((BODY.sideSpeedMax - BODY.sideSpeedMin) * clamp(speed, 0, 120)) / 100;
}
