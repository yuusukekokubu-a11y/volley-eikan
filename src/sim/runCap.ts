// 走りの速さの付け方（記録と描画で共通）と、記録の仕上げ。
// 走りは、今の速さ v0 から加速し（accel.ts）、一番速いところ v で走り、BODY.runDecel で止まる（noStop なら止まらない）。
// 記録の仕上げ（capMoveSpeeds）：一番速いところがその選手の走る速さの上限を超える移動を直す（記録だけ。判定や結果は変えない）
//   ・ボールに触る直前の移動 → 「走る部分」と「最後の一歩（飛び込み、BODY.lungeTime）」に分ける（飛びつきで届く分を走りに含めない）
//   ・踏み切りに着く移動（助走）→ そのまま（助走の動きで見せる）
//   ・それ以外（位置の付け替え）→ 着くのを遅らせる

import { BODY } from './constants';
import { runSpeed } from './ability';
import { accelAt, accelSpan } from './accel';
import type { PlayerPlacement, RallyEvent, Vec2 } from './types';

type MoveEv = Extract<RallyEvent, { type: 'move' }>;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export interface RunProfile {
  /** 始まりの速さ・一番速いところ（m/s） */
  v0: number;
  v: number;
  /** 加速し終える時刻・減速し始める時刻（秒、移動の始まりから） */
  ta: number;
  tb: number;
  /** 記録の時間では加速が足りず、加速・減速を強めた */
  forced: boolean;
}

/** 間に合わない時に、加速と減速にかける時間の割合 */
const RUN_SHORT = { accel: 0.3, decel: 0.25 };

/** d を dur 秒で走る時の速さの付け方（加速は accel.ts の形） */
export function runProfile(d: number, dur: number, v0: number, noStop: boolean): RunProfile | undefined {
  if (d < 1e-4 || dur <= 0) return undefined;
  const b = BODY.runDecel;
  const td = (v: number) => (noStop ? 0 : v / b);
  // 一番速いところ v の時：加速の時間・距離、そのまま走る時間、止まるまでの距離
  const span = (v: number) => accelSpan(v0, v);
  const dist = (v: number) => { const s = span(v); return s.d + v * (dur - s.t - td(v)) + v * td(v) / 2; };
  const fits = (v: number) => span(v).t + td(v) <= dur;
  if (fits(v0) && dist(v0) <= d) {
    // 間に合う一番速いところの上限（加速と減速だけで時間を使い切る速さ）を探し、その中で距離が合う速さを探す
    let lo = v0, hi = v0 + 1;
    while (fits(hi) && hi < 60) hi *= 2;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (fits(m)) lo = m; else hi = m; }
    const vTop = lo;
    if (dist(vTop) >= d) {
      let l = v0, h = vTop;
      for (let i = 0; i < 40; i++) { const m = (l + h) / 2; if (dist(m) < d) l = m; else h = m; }
      const v = h;
      return { v0, v, ta: span(v).t, tb: dur - td(v), forced: false };
    }
  } else if (v0 > 0) {
    // 今の速さのままでは行き過ぎる・止まりきれない：その場の速さを落として考える
    return runProfile(d, dur, 0, noStop);
  }
  const fa = RUN_SHORT.accel, fb = noStop ? 0 : RUN_SHORT.decel;
  return { v0: 0, v: d / (dur * (1 - (fa + fb) / 2)), ta: fa * dur, tb: dur * (1 - fb), forced: true };
}

/** 加速の間：t 秒後の速さと距離（間に合わない時の形は一定の加速） */
function accelPart(p: RunProfile, t: number): { v: number; d: number } {
  if (p.forced) { const a = p.ta > 0 ? (p.v - p.v0) / p.ta : 0; return { v: p.v0 + a * t, d: p.v0 * t + (a * t * t) / 2 }; }
  return accelAt(p.v0, p.v, t);
}

/** 走り始めから t 秒で進んだ距離 */
export function runDistAt(p: RunProfile, dur: number, t: number): number {
  const { v, ta, tb } = p;
  const tt = Math.min(Math.max(t, 0), dur);
  if (tt <= ta) return accelPart(p, tt).d;
  const sa = accelPart(p, ta).d;
  if (tt <= tb) return sa + v * (tt - ta);
  const td = dur - tb;
  const dec = td > 0 ? v / td : 0;
  const u = tt - tb;
  return sa + v * (tb - ta) + v * u - (dec * u * u) / 2;
}

/** 走り始めから t 秒の速さ */
export function runSpeedAt(p: RunProfile, dur: number, t: number): number {
  const { v0, v, ta, tb } = p;
  if (t <= 0) return v0;
  if (t >= dur) return tb >= dur ? v : 0;
  if (t <= ta) return accelPart(p, t).v;
  if (t <= tb) return v;
  return v * (1 - (t - tb) / (dur - tb));
}

/** 今の速さ v0 から走り出して、time 秒で進める距離（止まらない） */
function reachFrom(v0: number, vmax: number, time: number): number {
  return accelAt(v0, vmax, time).d;
}

/** 今の速さ v0 から走り出して、d 先で止まるまでの時間 */
function timeFrom(d: number, v0: number, vmax: number): number {
  // 二分法（短い距離でも長い距離でも同じ式で解く）
  let lo = 0.12, hi = 20;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const p = runProfile(d, mid, v0, false);
    if (p && !p.forced && p.v <= vmax) hi = mid; else lo = mid;
  }
  return hi;
}

/**
 * events は時刻の順。speedOf：選手のスピード（能力値）。
 * 返す記録の移動は、描画の走り（runProfile）で一番速いところが上限（runSpeed）を超えない（助走を除く）
 */
export function capMoveSpeeds(events: RallyEvent[], placements: PlayerPlacement[], speedOf: (id: string) => number): RallyEvent[] {
  type Cur = { t: number; from: Vec2; to: Vec2; dur: number; prof?: RunProfile };
  const cur = new Map<string, Cur>();
  for (const p of placements) cur.set(p.playerId, { t: 0, from: p.pos, to: p.pos, dur: 0 });
  const touchAt = (id: string, t: number) => events.some(x => x.type === 'action' && x.playerId === id && Math.abs(x.t - t) < 0.06);
  const jumpAt = (id: string, t: number) => events.some(x => x.type === 'jump' && x.playerId === id && Math.abs(x.t - t) < 0.06);
  const out: RallyEvent[] = [];
  const posOf = (c: Cur, t: number): Vec2 => {
    const d = Math.hypot(c.to.x - c.from.x, c.to.y - c.from.y);
    if (c.dur <= 0 || d < 1e-6 || t >= c.t + c.dur) return t >= c.t ? c.to : c.from;
    const k = c.prof ? runDistAt(c.prof, c.dur, t - c.t) / d : (t - c.t) / c.dur;
    return { x: c.from.x + (c.to.x - c.from.x) * k, y: c.from.y + (c.to.y - c.from.y) * k };
  };
  const moves = events.filter((e): e is MoveEv => e.type === 'move');
  for (const e of events) {
    if (e.type !== 'move') { out.push(e); continue; }
    const id = e.playerId;
    const prev = cur.get(id)!;
    const from = posOf(prev, e.t);
    const dx = e.to.x - from.x, dy = e.to.y - from.y;
    const d = Math.hypot(dx, dy);
    // 走っている途中なら、その速さのうち新しい向きの分を引き継ぐ
    let v0 = 0;
    if (prev.prof && e.t < prev.t + prev.dur && d > 1e-6) {
      const pd = Math.hypot(prev.to.x - prev.from.x, prev.to.y - prev.from.y);
      const sp = runSpeedAt(prev.prof, prev.dur, e.t - prev.t);
      v0 = Math.max(0, sp * ((prev.to.x - prev.from.x) * dx + (prev.to.y - prev.from.y) * dy) / (pd * d));
    }
    const next = moves.find(x => x.playerId === id && x.t > e.t);
    const end = e.t + e.dur;
    const noStop = !!next && Math.abs(next.t - end) < 0.02;
    const vmax = runSpeed(speedOf(id)) * BODY.speedSlack;
    const prof = runProfile(d, e.dur, v0, noStop);
    // 終わる前に次の移動に切り替わる移動（途中までしか見えない）は、そのまま
    const cut = !!next && next.t < end - 0.02;
    if (!prof || (!prof.forced && prof.v <= vmax) || jumpAt(id, end) || cut) {
      out.push(e);
      cur.set(id, { t: e.t, from, to: e.to, dur: e.dur, prof });
      continue;
    }
    // 遅らせると、次にボールに触る・跳ぶ時刻に間に合わなくなる移動は、そのまま
    const dueAt = events.find(x => (x.type === 'action' || x.type === 'jump') && x.playerId === id && x.t > e.t + 1e-6)?.t;
    const delayed = e.t + timeFrom(d, v0, vmax / BODY.speedSlack);
    if (!touchAt(id, end) && dueAt !== undefined && delayed > dueAt - 0.02) {
      out.push(e);
      cur.set(id, { t: e.t, from, to: e.to, dur: e.dur, prof });
      continue;
    }
    if (touchAt(id, end)) {
      // 走れる所まで走り、残りを最後の一歩（飛び込み）で詰める。飛び込みが速すぎる時は、飛び込みを早めに始める
      const vm = vmax / BODY.speedSlack;
      let ts = end - BODY.lungeTime;
      // 早めても、その前の動作（触る・跳んで着地する）と、崩れた体勢を立て直す時刻より前にはしない
      const busy = Math.max(0, ...events.filter(x => (x.type === 'action' || x.type === 'jump' || x.type === 'posture') && x.playerId === id && x.t <= e.t + 1e-6)
        .map(x => (x.type === 'jump' ? x.t + x.dur : x.type === 'posture' ? x.until : x.t)));
      const lowest = Math.min(e.t, Math.max(prev.t + 0.05, e.t - BODY.lungeEarly, busy, 0));
      const ok = (t0: number) => t0 >= e.t + 0.1
        ? reachFrom(v0, vm, t0 - e.t) + BODY.lungeSpeed * (end - t0) >= d
        : (() => { const p = posOf(prev, t0); return Math.hypot(e.to.x - p.x, e.to.y - p.y) <= BODY.lungeSpeed * (end - t0); })();
      while (ts > lowest && !ok(ts)) ts -= 0.02;
      ts = Math.max(ts, lowest);
      if (ts >= e.t + 0.1) {
        const kk = Math.min(1, reachFrom(v0, vm, ts - e.t) / d);
        const mid = { x: r3(from.x + dx * kk), y: r3(from.y + dy * kk) };
        out.push({ type: 'move', t: e.t, playerId: id, to: mid, dur: r3(ts - e.t) });
        out.push({ type: 'move', t: r3(ts), playerId: id, to: e.to, dur: r3(end - ts) });
        cur.set(id, { t: ts, from: mid, to: e.to, dur: end - ts });
      } else {
        const t0 = Math.min(ts, e.t);
        out.push({ type: 'move', t: r3(t0), playerId: id, to: e.to, dur: r3(end - t0) });
        cur.set(id, { t: t0, from: posOf(prev, t0), to: e.to, dur: end - t0 });
      }
    } else {
      // 位置の付け替え：着くのを遅らせる
      const dur = r3(timeFrom(d, v0, vmax / BODY.speedSlack));
      const m: MoveEv = { ...e, dur };
      out.push(m);
      cur.set(id, { t: e.t, from, to: e.to, dur, prof: runProfile(d, dur, v0, false) });
    }
  }
  return out.sort((a, b) => a.t - b.t);
}
