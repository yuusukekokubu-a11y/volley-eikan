// 人形の動き（見た目とは分けてある）。
// 関節の角度（pose.ts）を時間でなめらかにつなぎ、体の向き・上体の傾き・ボールの方へのひねり・待機中の揺れを決める。
// 数値だけを返し、Three.js は使わない。

import type { Frame, PlayerFrame } from './playback';
import { Gait, type FootOut } from './gait';
import { blendJoints, BUMP_FORM, FIG, spikeForm, STANCE_POSES, targetJoints, type Joints } from './pose';

/** 待機中の足踏みの速さ（ラジアン/秒。2πで左右1回ずつ） */
const IDLE_STEP_RATE = 7.5;
/** 関節の動きを目標に寄せる速さ（1秒あたり） */
const BLEND_RATE = 14;
/** スパイク・フェイントの腕は素早く振るので、関節の追いつく速さを上げる */
const SWING_BLEND_RATE = 45;
/** 体の向きを目標に寄せる速さ（1秒あたり）と、向きを変える速さの上限（ラジアン/秒。くるっと回らないように） */
const FACE_RATE = 9;
const TURN_MAX = 7;
/** ブロックの着地の直後に振り向く速さ（向きへ近づく速さ・上限ラジアン／秒） */
const QUICK_FACE_RATE = 18;
const QUICK_TURN_MAX = 14;
/**
 * 走る時の体の向き：この距離より短い移動は、ボールの方を向いたまま横歩き・後ろ歩きで動く（サイドステップ・バックステップ）。
 * 長い移動は進む方を向いて走る
 */
const SIDE_STEP_MAX = 2.4;
/** 走り出し・止まる時の体の沈み（加速度 1m/s² あたりの膝の曲げ、上限）と、止まる時に上体を起こす上限 */
const BRACE = { kneePerAcc: 0.028, kneeMax: 0.45, leanBackMax: 0.12 };
/** 足の運びの効き（床に足を止めておく形）を入れたり外したりする速さ（1秒あたり） */
const GAIT_RATE = 12;

/** 踏み込み（踏み切りの前の沈み）で上体を前に倒す上限 */
const PREP_LEAN_MAX = 0.45;
const smooth01 = (k: number) => { const c = Math.min(1, Math.max(0, k)); return c * c * (3 - 2 * c); };

export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const clampN = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface MotionState {
  /** 関節の角度（待機中の揺れを含む） */
  j: Joints;
  /** 体の向き（世界座標の xy での角度） */
  yaw: number;
  /** 上体の前傾（＋で前）、横への傾き（＋で左＝世界の y 側へ）、ボールの方へのひねり（＋で左へ） */
  lean: number;
  roll: number;
  twist: number;
  /** 待機中で止まっている */
  still: boolean;
  /** 腰の左右の揺れ（m、待機中のみ） */
  sway: number;
  /** 空中にいる（脚をたたんでも腰の高さを保つ） */
  air: boolean;
  /** なめらかにつなぐための係数（1フレーム分）。0 は「そのまま合わせる」 */
  k: number;
  /** 走る脚の振りの位相と、走りの強さ（0〜1.2。止まっている・跳んでいる時は0） */
  runPhase: number;
  runAmt: number;
  /** 待機中の足踏み・体の揺れの位相（選手ごとにずれる） */
  idlePhase: number;
  /** 足の運び（gait.ts）：体から見た足の位置と高さ [手前の足, 奥の足]、効き（0〜1。跳んでいる・飛び込んでいる時は0） */
  feet: [FootOut, FootOut];
  gaitW: number;
  /** 一歩の途中の足の上がり具合（0〜1。体の上下の弾みに使う） */
  stepUp: number;
}

export class Motion {
  private joints?: Joints;
  private runPhase = 0;
  yaw: number;
  private idle: number;
  private gait = new Gait();
  private gaitW = 1;
  /** 人形の大きさ（m） */
  private F: number;

  constructor(pl: PlayerFrame) {
    this.yaw = pl.team === 'A' ? 0 : Math.PI;
    let h = 0;
    for (const ch of pl.id) h = (h * 31 + ch.charCodeAt(0)) % 1000;
    this.idle = h / 159;
    this.F = pl.height * FIG.scale;
  }

  update(pl: PlayerFrame, dt: number, fr: Frame): MotionState {
    const target = targetJoints(pl, this.runPhase);
    const k = dt === 0 ? 0 : 1 - Math.exp(-BLEND_RATE * dt);
    this.joints = !this.joints || dt === 0 ? target : blendJoints(this.joints, target, k);
    if (dt > 0 && (pl.pose === 'spike' || pl.pose === 'tip')) {
      const k2 = 1 - Math.exp(-SWING_BLEND_RATE * dt);
      for (const key of ['armN', 'armF', 'elbowN', 'elbowF', 'lean'] as const) this.joints[key] += (target[key] - this.joints[key]) * (k2 - k) / (1 - k);
    }
    const j = { ...this.joints };

    // 体の向き（向きを変える速さには上限がある）
    const want = desiredYaw(this.yaw, pl, fr);
    if (dt === 0) this.yaw = want;
    else {
      const rate = pl.quickTurn ? QUICK_FACE_RATE : FACE_RATE, max = pl.quickTurn ? QUICK_TURN_MAX : TURN_MAX;
      const turn = wrap(want - this.yaw) * (1 - Math.exp(-rate * dt));
      this.yaw = wrap(this.yaw + clampN(turn, -max * dt, max * dt));
    }
    const cos = Math.cos(this.yaw), sin = Math.sin(this.yaw);

    // 加速で前傾、減速で上体を起こす（後ろへは倒れすぎない）。横への加速では内側へ傾く
    const fwdAcc = pl.ax * cos + pl.ay * sin;
    const sideAcc = -pl.ax * sin + pl.ay * cos;
    // ブロックの跳びは上体を起こしたまま（踏み込みで止まる勢いでも前へ倒れない）
    // フローターの踏み込みは小さな一歩なので、ほとんど倒れない
    const accLean = pl.blockJump ? 0 : (pl.pose === 'toss' || pl.pose === 'serve') ? 0.3 : 1;
    let lean = j.lean + accLean * clampN(fwdAcc * 0.05, -BRACE.leanBackMax, 0.32);
    let roll = clampN(sideAcc * 0.035, -0.2, 0.2);
    // レシーブ・ディグ：横に来たボールには、ボールの側の肩を下げて腕の面をボールへ向ける
    const c = pl.contact;
    if (c && (pl.pose === 'receive' || pl.pose === 'dig' || pl.pose === 'cover')) {
      const side = -(c.pos.x - pl.x) * sin + (c.pos.y - pl.y) * cos;  // ＋で体の左
      roll += clampN(side * BUMP_FORM.roll.perM, -BUMP_FORM.roll.max, BUMP_FORM.roll.max) * c.w;
    }
    // 走り出し（蹴り出し）と止まる時（踏ん張り）は膝を曲げて沈む
    const grounded = pl.jumpPhase === 'none' && pl.pose !== 'dive';
    if (grounded) {
      const acc = Math.hypot(pl.ax, pl.ay);
      const sink = Math.min(BRACE.kneeMax, acc * BRACE.kneePerAcc);
      j.kneeN += sink; j.kneeF += sink; j.thighN += sink * 0.5; j.thighF += sink * 0.5;
    }

    // 待機中もわずかに重心を揺らす
    const still = pl.pose === 'ready' && pl.speed < 0.3 && pl.jumpPhase === 'none' && !pl.emote;
    let sway = 0;
    if (still) {
      lean += 0.03 * Math.sin(fr.t * 1.7 + this.idle);
      const bob = 0.07 * Math.sin(fr.t * 2.3 + this.idle * 1.3);
      j.kneeN += bob; j.kneeF += bob; j.thighN += bob * 0.5; j.thighF += bob * 0.5;
      sway = 0.015 * Math.sin(fr.t * 1.1 + this.idle);
    }

    // 上体をボールの方へ少しひねる
    let twist = 0;
    if (fr.ballVisible) {
      const rel = wrap(Math.atan2(fr.ball.y - pl.y, fr.ball.x - pl.x) - this.yaw);
      twist = clampN(rel * 0.3, -0.45, 0.45);
    }
    // スパイク・フェイント：振りかぶりで打つ腕の側の肩を引き、打って前へ出す
    if ((pl.pose === 'spike' || pl.pose === 'tip') && pl.serveKind !== 'jumpFloat') twist = twist * 0.3 + spikeForm(pl.pose, pl.poseT)[5] * (pl.left ? -1 : 1);
    // フローター（跳ぶ・跳ばない）：打つ腕の側の肩を引いて構え、打つ時に前へ出す（振り抜かないので小さく）
    if (pl.pose === 'serve' || (pl.pose === 'spike' && pl.serveKind === 'jumpFloat')) {
      const h = pl.poseHit ?? 0.7;
      twist = (pl.poseT < h ? -0.3 * (1 - smooth01((pl.poseT / h - 0.7) / 0.3)) : 0.1) * (pl.left ? -1 : 1);
    }
    // 踏み込み（踏み切りの前）は、前へ倒れすぎない
    if (pl.jumpPhase === 'prep') lean = Math.min(lean, PREP_LEAN_MAX);
    const running = pl.speed > 0.5 && grounded;
    const runAmt = running ? Math.min(1.2, pl.speed / 4.5) : 0;

    // 足の運び：床に着いている間は足を床に止めておき、一歩ずつ踏み出す。跳ぶ・飛び込む時は脚の角度どおり
    const F = this.F;
    const thigh = FIG.thigh * F, shin = FIG.shin * F;
    const footX = (t: number, kn: number) => (thigh * Math.sin(t) + shin * Math.sin(t - kn)) * FIG.stride + 0.02 * F;
    // 止まった時の足の位置：構え（脚の角度）どおりの前後、走っている時は体の真下
    const homeFwd = (t: number, kn: number) => (runAmt > 0 ? 0.02 * F : footX(t, kn));
    // 構えている時は足を広げる
    const w = FIG.hipSide * F * (pl.stance ? STANCE_POSES[pl.stance].width : 1);
    const home: [{ fwd: number; side: number }, { fwd: number; side: number }] = [
      { fwd: homeFwd(j.thighN, j.kneeN), side: -w },
      { fwd: homeFwd(j.thighF, j.kneeF), side: w },
    ];
    if (!grounded) this.gait.reset();
    const feet = this.gait.update(grounded ? dt : 0, pl.x, pl.y, pl.vx, pl.vy, this.yaw, home, pl.moveKind === 'approach' ? pl.moveLen : 0);
    this.gaitW = dt === 0 ? (grounded ? 1 : 0) : this.gaitW + ((grounded ? 1 : 0) - this.gaitW) * (1 - Math.exp(-GAIT_RATE * dt));
    // 脚と腕の振りは足の運びに合わせる（手前の足が前に出る時に奥の腕が前へ）
    this.runPhase = this.gait.phase;
    return {
      j, yaw: this.yaw, lean, roll, twist, still, sway, air: pl.jumpPhase === 'air', k, runPhase: this.runPhase, runAmt,
      idlePhase: fr.t * IDLE_STEP_RATE + this.idle * 2.1, feet, gaitW: this.gaitW, stepUp: this.gait.stepUp,
    };
  }
}

/** 体の向き：動作の向き → 速く走っている時は進む方向 → それ以外はボールの方 */
function desiredYaw(cur: number, pl: PlayerFrame, fr: Frame): number {
  const forward = pl.team === 'A' ? 0 : Math.PI;
  const toward = (x: number, y: number) => Math.atan2(y - pl.y, x - pl.x);
  if (pl.faceTo) {
    const a = toward(pl.faceTo.x, pl.faceTo.y);
    // 受けるボールには少しだけ横を向く（体は相手コート寄りのまま）
    if (pl.pose === 'receive' || pl.pose === 'dig' || pl.pose === 'cover') return forward + wrap(a - forward) * 0.55;
    return a;
  }
  // 長い移動・助走・飛び込みは進む方を向いて走る。短い移動はボール（見えなければネット）の方を向いたまま
  const longRun = pl.moveLen > SIDE_STEP_MAX || pl.moveKind === 'approach' || pl.moveKind === 'dive';
  if (pl.speed > 2.0 && longRun) return Math.atan2(pl.vy, pl.vx);
  if (fr.ballVisible && Math.hypot(fr.ball.x - pl.x, fr.ball.y - pl.y) > 0.5) return toward(fr.ball.x, fr.ball.y);
  if (pl.speed > 0.5) return forward;
  return cur;
}
