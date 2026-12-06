// 選手の人形の関節の角度を決める。描画（Three.js）とは切り離してあり、角度の数値だけを返す。
// 角度はラジアン。体の前（向いている方向）へ振るのを＋とする。
//   脚・腕：0＝真下にまっすぐ、＋で前へ振る（腕は π で真上）
//   膝：0＝まっすぐ、＋で曲げる（すねが後ろへ）
//   肘：0＝まっすぐ、＋で曲げる（前腕が体の前へ）
//   lean：上体の前傾、pitch：体ごと前に倒れる（飛びつき）

import type { EmoteBig, EmoteKind } from './emote';
import { POSE_WINDOW, type PlayerFrame } from './playback';

export interface Joints {
  pitch: number;
  lean: number;
  thighN: number;
  kneeN: number;
  thighF: number;
  kneeF: number;
  armN: number;
  armF: number;
  elbowN: number;
  elbowF: number;
  /** 両手を組む具合（0＝肩幅、1＝体の前で手を合わせる） */
  clasp: number;
  /** 首の上下（−でうつむく、＋で見上げる）と、その効き（0＝ボールを目で追う、1＝この角度） */
  nod: number;
  nodW: number;
  /** 腕の長さの倍率（1＝ふだん。手を頭の上へ高く上げる時など）と、手を横へ開く量（人形の大きさに対する割合、−で内へ） */
  reach: number;
  spread: number;
}

const PI = Math.PI;

/** 人形の大きさ＝身長×scale。脚の長さ・左右の足の間隔は人形の大きさに対する割合。stride：靴の前後の振りを大きく見せる倍率 */
export const FIG = { scale: 0.88, thigh: 0.165, shin: 0.165, hipSide: 0.09, stride: 1.7 };

/** 決まったポーズ（脚と上体） */
export const LEG_POSES = {
  ready: { thigh: 0.35, knee: 0.65, lean: 0.15 },     // 待機：軽く膝を曲げる
  receive: { thigh: 1.05, knee: 1.6, lean: 0.5 },     // レシーブの構え：深く腰を落とす
  prep: { thigh: 0.95, knee: 1.5, lean: 0.45 },       // 踏み込み
  airTucked: { thigh: 0.75, knee: 1.5, lean: 0.05 },  // 空中で脚をたたんだ形
  airStraight: { thigh: 0.15, knee: 0.3, lean: 0.05 },// 踏み切り直後・着地直前
  land: { thigh: 0.95, knee: 1.4, lean: 0.35 },       // 着地で膝が沈んだ形
  dive: { thigh: -0.15, knee: 0.35, lean: 0.15 },     // 飛びつき（体ごと前に倒れる）
};

/**
 * 構え（playback.ts の stance）：脚と上体、腕の角度 [手前, 奥]、肘の曲げ、足の幅（ふだんの何倍か）
 *   receive：サーブレシーブ。腰を落として、両腕を膝の前に軽く出す
 *   defend：相手の攻撃を待つ守備。さらに低く、腕を前の低い所に
 *   net：ネット前。膝を軽く曲げ、手を肩の高さに上げる
 */
export const STANCE_POSES = {
  receive: { thigh: 0.8, knee: 1.25, lean: 0.42, arms: [PI * 0.22, PI * 0.22], elbows: 0.45, width: 1.55 },
  defend: { thigh: 0.9, knee: 1.4, lean: 0.48, arms: [PI * 0.17, PI * 0.17], elbows: 0.6, width: 1.65 },
  net: { thigh: 0.45, knee: 0.8, lean: 0.08, arms: [PI * 0.6, PI * 0.6], elbows: 1.55, width: 1.25 },
};
/** スプリットステップ：着く時に膝を曲げる量 */
const SPLIT_BEND = 0.35;

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/**
 * 跳ぶ動きの形
 *   deep：踏み込みで一番深く沈んだ形、stretch：踏み切りで伸び上がった形、landDeep：着地でつぶれた形
 *   sinkShare：踏み込みの時間のうち沈む割合（残りで一気に伸び上がる）、landShare：着地の時間のうち沈む割合
 */
export const JUMP_FORM = {
  deep: { thigh: 1.0, knee: 1.65, lean: 0.45 },
  stretch: { thigh: 0.02, knee: 0.08, lean: 0.0 },
  landDeep: { thigh: 1.1, knee: 1.75, lean: 0.45 },
  sinkShare: 0.68,
  landShare: 0.25,
  /** ブロック：沈む時・着地の時の上体の前傾（上体を起こしたまま真上に跳び、相手側へ出すのは手だけ） */
  blockLean: 0.06,
};

/**
 * スパイク・フェイントの腕と上体（角度はラジアン。腕は0が真下、π/2が前、πが真上、πより大きいと頭の後ろ）
 *   cock：振りかぶった打つ腕、hit：打つ瞬間、finish：振り抜いた後、swing：振り下ろす時間（動作の時間に対する割合）
 *   aim：打たない方の腕でボールを指す角度、pull：打つ瞬間に引き下ろした角度
 *   arch：振りかぶりで上体を反らす量、crunch：打った後に上体を丸める量
 *   twist：振りかぶりで打つ腕の側の肩を引く・打った後に前へ出す（上体のひねり）
 *   tip：フェイント。途中まで同じ振りかぶりで、打つ瞬間に腕を伸ばして指先で置く（reach：腕の角度、slow：振りの遅さ）
 */
export const SPIKE_FORM = {
  cock: PI * 1.3, cockElbow: 1.7,
  hit: PI * 0.93, hitElbow: 0.05,
  finish: PI * 0.12, finishElbow: 0.5,
  swing: 0.2,
  aim: PI * 0.92, pull: PI * 0.3,
  arch: 0.3, crunch: 0.35,
  twist: 0.45,
  tip: { reach: PI * 0.97, elbow: 0.1, finish: PI * 0.75, slow: 1.8 },
};

/** 動作の時間のうち、触る瞬間までの割合 */
export function hitShare(pose: 'spike' | 'tip'): number {
  const w = POSE_WINDOW[pose]!;
  return w.before / (w.before + w.after);
}

/**
 * スパイク・フェイントの形：[打つ腕, 打たない腕, 打つ腕の肘, 打たない腕の肘, 上体の反り（−で反る）, ひねり]。
 * 振りかぶり → 振り下ろし（だんだん速く）→ 触る → 振り抜き
 */
export function spikeForm(pose: 'spike' | 'tip', t: number): [number, number, number, number, number, number] {
  const S = SPIKE_FORM, c = hitShare(pose);
  const tip = pose === 'tip';
  const swing = S.swing * (tip ? S.tip.slow : 1);
  const s0 = c - swing;
  const hitA = tip ? S.tip.reach : S.hit, hitE = tip ? S.tip.elbow : S.hitElbow;
  if (t < s0) {
    // 振りかぶる：打つ腕を頭の後ろへ引き、打たない腕でボールを指す。上体を反らし、打つ腕の側の肩を引く
    const k = smooth(t / Math.max(0.01, s0));
    return [mix(PI * 0.9, S.cock, k), mix(PI * 0.9, S.aim, k), mix(0.3, S.cockElbow, k), 0.15, -S.arch * k, -S.twist * k];
  }
  if (t < c) {
    // 振り下ろす：だんだん速く。打たない腕は引き下ろす
    const k = (t - s0) / swing, e = k * k;
    return [mix(S.cock, hitA, e), mix(S.aim, S.pull, smooth(k)), mix(S.cockElbow, hitE, e), mix(0.15, 0.6, k), -S.arch * (1 - e), -S.twist * (1 - 2 * e)];
  }
  // 振り抜く（フェイントは腕を伸ばしたまま少し下ろすだけ）
  const k = smooth((t - c) / (1 - c));
  const fin = tip ? S.tip.finish : S.finish;
  const crunch = tip ? S.crunch * 0.3 : S.crunch;
  return [mix(hitA, fin, k), mix(S.pull, PI * 0.2, k), mix(hitE, S.finishElbow, k), 0.6, crunch * Math.sin(PI * Math.min(1, k * 1.5)), S.twist * (tip ? 0.3 : 1) * (1 - k * 0.5)];
}

/**
 * レシーブ・ディグ（アンダーハンド）の形
 *   clasp：触るまでの時間のうち、手を組み始める・組み終える割合
 *   release：触った後の時間のうち、組んだ手をほどき始める割合
 *   arm：触る直前の腕の角度（両腕をそろえて前の低い所へ）
 *   push：膝で押し出した後の形（腕はボールを送る方へ少し上がる）。lead：触る前から伸び始める割合（触るまでの時間に対して）
 *   lift：アンダーハンドのトス（リベロ）。膝を伸ばしきり、腕を上げる先まで運ぶ（押し出すより高く柔らかく）
 *   absorb：強いボールのディグ。触った後に腕を体の方へ引き、上体を起こし、膝をさらに沈めて勢いを吸う
 *   roll：横に来たボールへ、ボールの側の肩を下げる量（横のずれ1mあたり、上限）
 */
export const BUMP_FORM = {
  clasp: [0.3, 0.8] as const,
  release: 0.55,
  arm: PI * 0.27,
  push: { arm: PI * 0.42, thigh: 0.45, knee: 0.75, lean: 0.3, lead: 0.2 },
  lift: { arm: PI * 0.6, thigh: 0.2, knee: 0.3, lean: 0.12, lead: 0.3 },
  absorb: { arm: PI * 0.2, elbow: 1.0, lean: 0.02, sink: 0.35 },
  roll: { perM: 0.45, max: 0.3 },
};

/**
 * レシーブ・ディグの形：腕の角度、肘、脚（太もも・膝・前傾）、手を組む具合。
 * t：動作の進み具合、hit：触る瞬間の進み具合
 */
export function bumpForm(kind: 'push' | 'absorb' | 'lift', t: number, hit: number): { arm: number; elbow: number; thigh: number; knee: number; lean: number; clasp: number } {
  const F = BUMP_FORM, r = LEG_POSES.receive;
  const h = Math.min(0.95, Math.max(0.05, hit));
  const pre = Math.min(1, t / h), post = t < h ? 0 : (t - h) / (1 - h);
  const clasp = t < h ? smooth((pre - F.clasp[0]) / (F.clasp[1] - F.clasp[0])) : 1 - smooth((post - F.release) / (1 - F.release));
  // 触るまで：深く腰を落としたまま、両腕をそろえて前へ出す
  let arm = mix(PI * 0.2, F.arm, smooth(pre / F.clasp[1]));
  let elbow = 0.04, thigh = r.thigh, knee = r.knee, lean = r.lean;
  if (kind === 'push' || kind === 'lift') {
    // 触る少し前から膝を伸ばし始め、触った後に押し出しきる（アンダーハンドのトスは高く運ぶ）
    const P = kind === 'lift' ? F.lift : F.push;
    const e = t < h ? 0.3 * smooth((pre - (1 - P.lead)) / P.lead) : 0.3 + 0.7 * smooth(post / 0.6);
    thigh = mix(r.thigh, P.thigh, e); knee = mix(r.knee, P.knee, e); lean = mix(r.lean, P.lean, e);
    if (t >= h) arm = mix(F.arm, P.arm, smooth(post / 0.5));
  } else if (t >= h) {
    // 勢いを吸う：触った瞬間に腕を体の方へ引き、膝をさらに沈める
    const A = F.absorb, a = smooth(post / 0.35);
    arm = mix(F.arm, A.arm, a); elbow = mix(0.04, A.elbow, a); lean = mix(r.lean, A.lean, a);
    knee = r.knee + A.sink * a; thigh = r.thigh + A.sink * 0.5 * a;
  }
  return { arm, elbow, thigh, knee, lean, clasp };
}

/**
 * 飛び込み（倒れる）の時間（秒）
 *   fall：触る前から倒れ込み始める時間、flat：触った後、床に伏せきるまで
 *   getUp：立ち直る時刻の前の、起き上がりにかける時間、kneel：起き上がる途中で膝をつく時に足す曲げ（太もも・膝）
 */
export const DIVE_FORM = { fall: 0.35, flat: 0.12, getUp: 0.55, kneel: { thigh: 0.5, knee: 1.0 } };

/**
 * 飛び込みの形
 *   step：倒れ込む途中で、前の脚を大きく踏み出す量（太もも・膝）。back：後ろの脚で蹴り出す量
 *   reach：手を伸ばす腕の角度（構え → 伸ばしきり）
 */
export const DIVE_SHAPE = { step: { thigh: 0.75, knee: -0.2 }, back: { thigh: -0.6, knee: 0.1 }, reach: [PI * 0.35, PI * 0.62] as const };

/**
 * 全力の走り（速さ from〜to m/秒で、ふつうの走りから全力の走りへ切り替わる）
 *   arm：腕の振りの大きさ、elbow：肘の曲げ、lean：前傾を足す量
 */
export const SPRINT_FORM = { from: 3.5, to: 5.5, arm: 1.25, elbow: 1.55, lean: 0.12 };
const sprintOf = (speed: number) => smooth((speed - SPRINT_FORM.from) / (SPRINT_FORM.to - SPRINT_FORM.from));

/** 倒れ具合 0（立っている）〜1（床に伏せている）。t：触ってからの時間（触る前は負）、len：触ってから立ち直るまで */
export function diveDown(t: number, len: number): number {
  const F = DIVE_FORM;
  if (t < F.flat) return smooth((t + F.fall) / (F.fall + F.flat));
  const up0 = Math.max(F.flat, len - F.getUp);
  return t < up0 ? 1 : 1 - smooth((t - up0) / Math.max(0.05, len - up0));
}

/**
 * オーバーハンドのトス：額の前で両手を構え、触ると膝と腕を同時に伸ばして押し出す
 *   ready：構え（腕の角度・肘の曲げ。額の前で肘を曲げる）、release：押し出した後（腕を伸ばす）
 *   back：バックトス（腕を頭の上の後ろへ伸ばし、上体を反らす arch）
 *   bend：構えで膝を曲げた形、lead：触る前から伸び始める割合（触るまでの時間に対して）、push：触った後に伸びきるまでの割合
 */
export const SET_FORM = {
  ready: { arm: PI * 0.8, elbow: 1.5 },
  release: { arm: PI * 0.95, elbow: 0.12 },
  back: { arm: PI * 1.1, arch: 0.3 },
  bend: { thigh: 0.55, knee: 1.0, lean: 0.12 },
  lead: 0.25, push: 0.45,
};

/** トスの形：腕の角度・肘・脚（太もも・膝・前傾）。t：動作の進み具合、hit：触る瞬間の進み具合 */
export function setForm(t: number, hit: number, back: boolean): { arm: number; elbow: number; thigh: number; knee: number; lean: number } {
  const F = SET_FORM, st = JUMP_FORM.stretch;
  const h = Math.min(0.95, Math.max(0.05, hit));
  const pre = Math.min(1, t / h), post = t < h ? 0 : (t - h) / (1 - h);
  // 構える：手を額の前へ上げ、膝を曲げる
  const up = smooth(pre / 0.6);
  // 伸ばす：触る少し前から膝を伸ばし始め、触った後に腕と一緒に伸びきる
  const ext = t < h ? 0.3 * smooth((pre - (1 - F.lead)) / F.lead) : 0.3 + 0.7 * smooth(post / F.push);
  const armOut = t < h ? 0 : smooth(post / F.push);
  const relArm = back ? F.back.arm : F.release.arm;
  return {
    arm: mix(mix(PI * 0.2, F.ready.arm, up), relArm, armOut),
    elbow: mix(mix(0.4, F.ready.elbow, up), F.release.elbow, armOut),
    thigh: mix(mix(LEG_POSES.ready.thigh, F.bend.thigh, up), st.thigh, ext),
    knee: mix(mix(LEG_POSES.ready.knee, F.bend.knee, up), st.knee, ext),
    lean: mix(mix(LEG_POSES.ready.lean, F.bend.lean, up), back ? -F.back.arch : 0, ext),
  };
}

/**
 * サーブの腕
 *   toss：トスを上げる手（打たない腕）を伸ばしきる角度。spike はスパイクサーブ（高く上げる）
 *   cock：フローターの構え（打つ腕を耳の横に引き上げ、肘を曲げる）
 *   hit：打つ瞬間（腕を伸ばす）。swing：触る前の、振り出しに使う割合（触るまでの時間に対して）
 *   stop：フローターは打った所で腕を止める（振り抜かない）。止めた後の腕の角度と肘
 */
export const SERVE_FORM = {
  toss: PI * 0.85, tossSpike: PI * 0.97,
  cock: PI * 1.12, cockElbow: 1.6,
  hit: PI * 0.92, hitElbow: 0.05,
  swing: 0.3,
  stop: { arm: PI * 0.8, elbow: 0.15 },
};

/** フローターの打つ形：[打つ腕, 打たない腕, 打つ腕の肘, 打たない腕の肘]。t：動作の進み具合、hit：触る瞬間 */
export function floatForm(t: number, hit: number): [number, number, number, number] {
  const F = SERVE_FORM;
  const h = Math.min(0.95, Math.max(0.05, hit));
  const toss = mix(F.toss, PI * 0.25, smooth(t / h));  // トスを上げた手は、打つまでに下ろす
  if (t < h) {
    const k = (t / h - (1 - F.swing)) / F.swing;
    if (k <= 0) return [F.cock, toss, F.cockElbow, 0.15];
    const e = smooth(k);
    return [mix(F.cock, F.hit, e), toss, mix(F.cockElbow, F.hitElbow, e), 0.3];
  }
  // 打った所で止める（振り抜かない）
  const k = smooth((t - h) / (1 - h));
  return [mix(F.hit, F.stop.arm, k), PI * 0.25, mix(F.hitElbow, F.stop.elbow, k), 0.3];
}

/** サーブのトス：[打つ腕, 打たない腕, 打つ腕の肘, 打たない腕の肘] */
export function serveToss(kind: PlayerFrame['serveKind'], t: number): [number, number, number, number] {
  const F = SERVE_FORM, up = smooth(t / 0.5);
  if (kind === 'float') return [mix(PI * 0.4, F.cock, smooth(t / 0.7)), mix(PI * 0.4, F.toss, up), mix(0.5, F.cockElbow, smooth(t / 0.7)), 0.1];
  // ジャンプ系：トスを上げて、助走に向けて腕を下ろす（スパイクサーブは高く上げる）
  const top = kind === 'spike' ? F.tossSpike : F.toss;
  return [PI * 0.2, mix(PI * 0.4, top, up), 0.4, 0.1];
}

/** 片足踏み切りで引き上げる脚の形 */
const ONE_FOOT_KNEE = { thigh: 1.45, knee: 1.75 };
/** 踏み切り前に腕を後ろへ引いた角度 */
const ARM_BACK = -PI * 0.6;
const smooth = (k: number) => {
  const c = Math.min(1, Math.max(0, k));
  return c * c * (3 - 2 * c);
};

/** 腕の角度 [手前の腕, 奥の腕]。動作の腕のポーズ（スパイクの腕振り・ブロック・トスなど） */
export function armAngles(pl: PlayerFrame): [number, number] | undefined {
  const t = pl.poseT;
  switch (pl.pose) {
    case 'spike':
    case 'tip': {
      // ジャンプフローターは、跳んでもフローターと同じ腕（打った所で止める）
      if (pl.serveKind === 'jumpFloat') { const f = floatForm(t, pl.poseHit ?? 0.6); return [f[0], f[1]]; }
      const f = spikeForm(pl.pose, t);
      return [f[0], f[1]];
    }
    case 'toss': {
      // サーブトス：奥の手（ボールを持つ手）で上へ放り上げる。フローターは打つ腕を耳の横に引き上げて構える
      const f = serveToss(pl.serveKind, t);
      return [f[0], f[1]];
    }
    case 'block':
      return [PI * 0.97, PI * 0.97];
    case 'set': {
      const a = setForm(t, pl.poseHit ?? 0.6, !!pl.setBack).arm;
      return [a, a];
    }
    case 'dump':
      // ツーアタック：トスの構えから、手前の手だけを伸ばして押し込む
      return t < 0.5 ? [PI * 0.85, PI * 0.85] : [PI * 0.95, PI * 0.6];
    case 'serve': {
      const f = floatForm(t, pl.poseHit ?? 0.7);
      return [f[0], f[1]];
    }
    case 'receive':
    case 'dig':
    case 'cover': {
      if (!pl.bump) return [PI * 0.32, PI * 0.32];
      const a = bumpForm(pl.bump, t, pl.poseHit ?? 0.6).arm;
      return [a, a];
    }
    case 'dive': {
      // 手を伸ばして飛び込む：倒れ込む前から腕を前へ伸ばしていく
      const down = pl.fall ? diveDown(pl.fall.t, pl.fall.len) : smooth(t / 0.45);
      const a = mix(DIVE_SHAPE.reach[0], DIVE_SHAPE.reach[1], smooth(down * 1.6));
      return [a, a];
    }
    default:
      return undefined;
  }
}

/**
 * 得点の後の形（emote.ts）。腕は [打つ腕, 打たない腕] の角度と肘、脚は太もも・膝・上体の前傾、nod は首（−でうつむく）
 *   fist：ガッツポーズ。拳を顔の横に上げてから、腰の前へ引き下ろす（pump 秒で1回、2回くり返す）
 *   raise：両手を上げる。clap：胸の前で手をたたく（rate 回/秒）
 *   highFive：打つ腕を上げる（手は合わせる点へ。playback.ts の contact）
 *   jump：跳びながら両手を上げる（セット・試合）
 *   headDown：うつむいて肩を落とす。knees：膝に手をつく。headHands：頭を抱えて見上げる。squat：しゃがみ込んでうつむく
 */
export const EMOTE_FORM = {
  fist: { up: { arm: PI * 0.9, elbow: 1.2, reach: 1.35 }, down: { arm: PI * 0.3, elbow: 2.3 }, pump: 0.45, other: PI * 0.15, thigh: 0.6, knee: 1.05, lean: 0.3 },
  raise: { arm: PI * 0.97, elbow: 0.1, lean: -0.08, reach: 1.85, spread: 0.1 },
  clap: { arm: PI * 0.4, elbow: 1.3, rate: 3.2 },
  highFive: { arm: PI * 0.9, elbow: 0.4, other: PI * 0.1 },
  jump: { arm: PI * 0.97, elbow: 0.1, reach: 1.85, spread: 0.12, tuck: { thigh: 0.7, knee: 1.3 } },
  headDown: { lean: 0.45, nod: -0.85, arm: PI * 0.02, elbow: 0.15 },
  knees: { thigh: 0.75, knee: 1.05, lean: 0.95, arm: PI * 0.12, elbow: 0.25, nod: -0.2 },
  headHands: { arm: PI * 1.0, elbow: 0.2, lean: -0.12, nod: 0.45, reach: 1.45, spread: -0.06 },
  squat: { thigh: 1.6, knee: 2.5, lean: 0.55, arm: PI * 0.12, elbow: 0.5, nod: -0.55 },
  /** 形を取るまでの時間（秒） */
  ease: 0.25,
};

/** 得点の後の形：腕・肘・脚・上体・首 */
export function emoteForm(kind: EmoteKind, e: number, big: EmoteBig, hopping: boolean):
  { arms: [number, number]; elbows: [number, number]; thigh: number; knee: number; lean: number; nod: number; nodW: number; clasp: number; reach: number; spread: number } {
  const F = EMOTE_FORM, r = LEG_POSES.ready;
  const k = smooth(e / F.ease);
  const base = { thigh: r.thigh, knee: r.knee, lean: r.lean, nod: 0, nodW: 0, clasp: 0, reach: 1, spread: 0 };
  switch (kind) {
    case 'fist': {
      // 上げる → 引き下ろす（くり返す）
      const c = Math.min(2, e / F.fist.pump), u = c >= 2 ? 1 : (c % 1) < 0.4 ? 0 : smooth(((c % 1) - 0.4) / 0.3);
      const a = c < 0.4 ? mix(PI * 0.15, F.fist.up.arm, smooth(c / 0.4)) : mix(F.fist.up.arm, F.fist.down.arm, u);
      const el = c < 0.4 ? mix(0.4, F.fist.up.elbow, smooth(c / 0.4)) : mix(F.fist.up.elbow, F.fist.down.elbow, u);
      const pull = c >= 0.4 ? u : 0;
      const up = c < 0.4 ? smooth(c / 0.4) : 1 - u;
      return { ...base, reach: 1 + (F.fist.up.reach - 1) * up, arms: [a, F.fist.other], elbows: [el, 0.4], thigh: mix(r.thigh, F.fist.thigh, pull), knee: mix(r.knee, F.fist.knee, pull), lean: mix(r.lean, F.fist.lean, pull), nod: 0.15 * pull, nodW: 0.5 * pull };
    }
    case 'raise':
      return { ...base, reach: mix(1, F.raise.reach, k), spread: F.raise.spread * k, arms: [mix(PI * 0.15, F.raise.arm, k), mix(PI * 0.15, F.raise.arm, k)], elbows: [F.raise.elbow, F.raise.elbow], lean: mix(r.lean, F.raise.lean, k), nod: 0.3, nodW: 0.5 * k };
    case 'clap': {
      const c = 0.5 + 0.5 * Math.cos(2 * PI * F.clap.rate * Math.max(0, e - F.ease));
      return { ...base, arms: [mix(PI * 0.15, F.clap.arm, k), mix(PI * 0.15, F.clap.arm, k)], elbows: [F.clap.elbow, F.clap.elbow], clasp: k * (0.35 + 0.65 * c) };
    }
    case 'highFive':
      return { ...base, arms: [mix(PI * 0.15, F.highFive.arm, k), F.highFive.other], elbows: [F.highFive.elbow, 0.4], nod: 0.35, nodW: 0.6 * k };
    case 'jump': {
      const a = mix(PI * 0.15, F.jump.arm, k);
      const t = hopping ? F.jump.tuck : { thigh: big === 2 ? 0.6 : 0.5, knee: big === 2 ? 1.1 : 0.9 };
      return { ...base, reach: mix(1, F.jump.reach, k), spread: F.jump.spread * k, arms: [a, a], elbows: [F.jump.elbow, F.jump.elbow], thigh: mix(r.thigh, t.thigh, k), knee: mix(r.knee, t.knee, k), lean: mix(r.lean, -0.05, k), nod: 0.35, nodW: 0.6 * k };
    }
    case 'headDown':
      return { ...base, arms: [F.headDown.arm, F.headDown.arm], elbows: [F.headDown.elbow, F.headDown.elbow], lean: mix(r.lean, F.headDown.lean, k), nod: F.headDown.nod, nodW: k };
    case 'knees': {
      const K = F.knees;
      return { ...base, arms: [mix(PI * 0.1, K.arm, k), mix(PI * 0.1, K.arm, k)], elbows: [K.elbow, K.elbow], thigh: mix(r.thigh, K.thigh, k), knee: mix(r.knee, K.knee, k), lean: mix(r.lean, K.lean, k), nod: K.nod, nodW: k };
    }
    case 'headHands': {
      const H = F.headHands;
      return { ...base, reach: mix(1, H.reach, k), spread: H.spread * k, arms: [mix(PI * 0.15, H.arm, k), mix(PI * 0.15, H.arm, k)], elbows: [mix(0.4, H.elbow, k), mix(0.4, H.elbow, k)], lean: mix(r.lean, H.lean, k), nod: H.nod, nodW: k };
    }
    case 'squat': {
      const S = F.squat, kk = smooth(e / (F.ease * 1.6));
      return { ...base, arms: [S.arm, S.arm], elbows: [S.elbow, S.elbow], thigh: mix(r.thigh, S.thigh, kk), knee: mix(r.knee, S.knee, kk), lean: mix(r.lean, S.lean, kk), nod: S.nod, nodW: kk };
    }
  }
}

/**
 * その時刻の目標の関節角度。
 * runPhase は走る脚の振りの位相（描画側が移動距離から進める）。
 */
export function targetJoints(pl: PlayerFrame, runPhase: number): Joints {
  let leg = LEG_POSES.ready;
  let thighN: number, kneeN: number, thighF: number, kneeF: number, lean: number;
  let pitch = 0;
  let arms = armAngles(pl);

  if (pl.emote) {
    const f = emoteForm(pl.emote.kind, pl.emote.t, pl.emote.big, pl.z > 0.03);
    const [armN, armF] = f.arms, [elbowN, elbowF] = f.elbows;
    const out = { pitch: 0, lean: f.lean, thighN: f.thigh, kneeN: f.knee, thighF: f.thigh - 0.1, kneeF: f.knee, clasp: f.clasp, nod: f.nod, nodW: f.nodW, reach: f.reach, spread: f.spread };
    if (pl.left) return { ...out, armN: armF, armF: armN, elbowN: elbowF, elbowF: elbowN };
    return { ...out, armN, armF, elbowN, elbowF };
  }

  if (pl.pose === 'dive') {
    // 倒れ込む → 床に伏せる → 起き上がる（記録の体勢の、立ち直る時刻まで）
    const down = pl.fall ? diveDown(pl.fall.t, pl.fall.len) : pl.poseT < 0.45 ? smooth(pl.poseT / 0.45) : 1 - 0.35 * smooth((pl.poseT - 0.45) / 0.55);
    pitch = 1.25 * down;
    leg = LEG_POSES.dive;
    thighN = mix(LEG_POSES.receive.thigh, leg.thigh, down);
    kneeN = mix(LEG_POSES.receive.knee, leg.knee, down);
    thighF = thighN - 0.25;
    kneeF = kneeN + 0.2;
    lean = mix(LEG_POSES.receive.lean, leg.lean, down);
    // 倒れ込む途中（触る前）は、前の脚を大きく踏み出し、後ろの脚で蹴り出す
    if (!pl.fall || pl.fall.t < DIVE_FORM.flat) {
      const st = Math.sin(PI * Math.min(1, down));
      thighN += DIVE_SHAPE.step.thigh * st; kneeN += DIVE_SHAPE.step.knee * st;
      thighF += DIVE_SHAPE.back.thigh * st; kneeF += DIVE_SHAPE.back.knee * st;
    }
    // 起き上がる途中は、膝をついてから立つ（膝を深く曲げる）
    if (pl.fall && pl.fall.t > DIVE_FORM.flat) {
      const kneel = Math.sin(PI * down);
      thighN += DIVE_FORM.kneel.thigh * kneel; kneeN += DIVE_FORM.kneel.knee * kneel;
      thighF += DIVE_FORM.kneel.thigh * kneel; kneeF += DIVE_FORM.kneel.knee * kneel;
    }
  } else if (pl.jumpPhase !== 'none') {
    const k = pl.jumpT;
    if (pl.jumpPhase === 'prep') {
      // 踏み込み：腕を後ろへ引きながら深く沈み → 腕を振り上げて一気に伸び上がる
      const r = LEG_POSES.ready, d = JUMP_FORM.deep, st = JUMP_FORM.stretch;
      if (k < JUMP_FORM.sinkShare) {
        const c = smooth(k / JUMP_FORM.sinkShare);
        leg = { thigh: mix(r.thigh, d.thigh, c), knee: mix(r.knee, d.knee, c), lean: mix(r.lean, d.lean, c) };
        // ブロックは腕を後ろへ引かず、両手を肩の前に構えたまま沈む
        if (!arms) arms = pl.blockJump ? [PI * 0.6, PI * 0.6] : [mix(PI * 0.15, ARM_BACK, c), mix(PI * 0.15, ARM_BACK, c)];
      } else {
        const e = smooth((k - JUMP_FORM.sinkShare) / (1 - JUMP_FORM.sinkShare));
        leg = { thigh: mix(d.thigh, st.thigh, e), knee: mix(d.knee, st.knee, e), lean: mix(d.lean, st.lean, e) };
        if (!arms) arms = pl.blockJump ? [mix(PI * 0.6, PI * 0.95, e), mix(PI * 0.6, PI * 0.95, e)] : [mix(ARM_BACK, PI * 0.9, e), mix(ARM_BACK, PI * 0.9, e)];
      }
    } else if (pl.jumpPhase === 'air') {
      // 空中：伸び上がったまま上がり → 脚をたたむ（スパイクは上体を反らす）→ 着地に向けて脚を伸ばす
      const st = JUMP_FORM.stretch, tk = LEG_POSES.airTucked;
      const fold = k < 0.2 ? smooth(k / 0.2) * 0.6 : 0.6 + 0.4 * Math.sin(PI * Math.min(1, (k - 0.2) / 0.8));
      const out = k > 0.75 ? smooth((k - 0.75) / 0.25) : 0;
      const f = fold * (1 - out);
      leg = { thigh: mix(st.thigh, tk.thigh, f), knee: mix(st.knee, tk.knee, f), lean: tk.lean };
      if ((pl.pose === 'spike' || pl.pose === 'tip') && pl.serveKind !== 'jumpFloat') leg.lean += spikeForm(pl.pose, pl.poseT)[4];
      if (!arms) arms = [PI * 0.8, PI * 0.8];
    } else {
      // 着地：膝でつぶれるように一気に沈み、ゆっくり戻る。腕は前へ出して釣り合いを取る
      const ld = JUMP_FORM.landDeep, as = LEG_POSES.airStraight;
      const c = k < JUMP_FORM.landShare ? smooth(k / JUMP_FORM.landShare) : 1 - smooth((k - JUMP_FORM.landShare) / (1 - JUMP_FORM.landShare));
      leg = { thigh: mix(as.thigh, ld.thigh, c), knee: mix(as.knee, ld.knee, c), lean: mix(LEG_POSES.ready.lean, ld.lean, c) };
      if (!arms) arms = [PI * (0.15 + 0.2 * c), PI * (0.15 + 0.2 * c)];
    }
    thighN = leg.thigh; kneeN = leg.knee; thighF = leg.thigh - 0.1; kneeF = leg.knee + 0.05;
    lean = pl.blockJump ? (pl.jumpPhase === 'air' ? 0 : Math.min(leg.lean, JUMP_FORM.blockLean)) : leg.lean;
    // ブロック：上体を起こしたまま、膝だけで沈む（腰を引かず真下へ）
    if (pl.blockJump) { const d = leg.thigh * 0.35; thighN -= d; thighF -= d; }
    if (pl.oneFoot && pl.jumpPhase !== 'land') {
      // 片足踏み切り（ブロード）：踏み切る脚（手前）で踏み込み、奥の脚は膝を高く引き上げる
      const up = pl.jumpPhase === 'prep' ? smooth(pl.jumpT) : 1 - 0.4 * smooth(pl.jumpT);
      thighF = mix(thighF, ONE_FOOT_KNEE.thigh, up);
      kneeF = mix(kneeF, ONE_FOOT_KNEE.knee, up);
      if (pl.jumpPhase === 'air') { thighN = mix(LEG_POSES.airStraight.thigh, 0.3, pl.jumpT); kneeN = LEG_POSES.airStraight.knee; }
    }
  } else if (pl.pose === 'set' && pl.speed < 1.5) {
    // トス：膝を曲げて構え、触ると膝を伸ばして押し出す
    leg = setForm(pl.poseT, pl.poseHit ?? 0.6, !!pl.setBack);
    thighN = leg.thigh; kneeN = leg.knee; thighF = leg.thigh - 0.1; kneeF = leg.knee; lean = leg.lean;
  } else if (pl.pose === 'receive' || pl.pose === 'dig' || pl.pose === 'cover') {
    leg = pl.bump ? bumpForm(pl.bump, pl.poseT, pl.poseHit ?? 0.6) : LEG_POSES.receive;
    thighN = leg.thigh; kneeN = leg.knee; thighF = leg.thigh - 0.15; kneeF = leg.knee; lean = leg.lean;
  } else if (pl.speed > 0.5) {
    // 移動：脚を交互に振る。速いほど大きく
    const a = Math.min(1.2, pl.speed / 4.5);
    const s = Math.sin(runPhase);
    thighN = 0.3 + 0.75 * a * s;
    thighF = 0.3 - 0.75 * a * s;
    kneeN = 0.45 + 1.1 * a * Math.max(0, -Math.cos(runPhase + 0.4));
    kneeF = 0.45 + 1.1 * a * Math.max(0, Math.cos(runPhase + 0.4));
    lean = 0.15 + 0.2 * a;
    // 全力の走り：腕を大きく振り、前に倒れて走る
    const sprint = pl.stance && pl.speed < 3 ? 0 : sprintOf(pl.speed);
    lean += SPRINT_FORM.lean * sprint;
    if (pl.stance && pl.speed < 3) {
      // 構えたままの小さな移動（横歩き・後ろ歩き）：腰を落としたまま、脚の振りは小さく
      const sp = STANCE_POSES[pl.stance];
      thighN = sp.thigh + 0.25 * a * s; thighF = sp.thigh - 0.1 - 0.25 * a * s;
      kneeN = sp.knee; kneeF = sp.knee;
      lean = sp.lean;
    }
    if (!arms) {
      const amp = mix(0.7, SPRINT_FORM.arm, sprint) * a;
      const swing: [number, number] = [PI * 0.1 - amp * s, PI * 0.1 + amp * s];
      if (pl.moveKind === 'approach') {
        // 助走の後半は、踏み切りに向けて両腕を後ろへ大きく引く
        const back = smooth((pl.moveT - 0.55) / 0.45);
        arms = [mix(swing[0], ARM_BACK, back), mix(swing[1], ARM_BACK, back)];
        lean += 0.15 * back;
      } else arms = swing;
    }
  } else if (pl.stance) {
    // 構え：腰を落とす（スプリットステップの着地で一度深く沈む）
    const sp = STANCE_POSES[pl.stance];
    const bend = pl.split !== undefined && pl.split > 0.5 ? SPLIT_BEND * Math.sin(PI * (pl.split - 0.5) * 2) : 0;
    thighN = sp.thigh + bend * 0.5; kneeN = sp.knee + bend; thighF = thighN - 0.1; kneeF = kneeN; lean = sp.lean;
  } else {
    thighN = leg.thigh; kneeN = leg.knee; thighF = leg.thigh - 0.1; kneeF = leg.knee; lean = leg.lean;
  }
  // 構えたまま小さく動く（横歩き・後ろ歩き）時は、腕を構えのまま
  if (!arms && pl.stance && pl.speed < 3) arms = STANCE_POSES[pl.stance].arms as [number, number];

  const [armN, armF] = arms ?? [PI * 0.15, PI * 0.15];
  const [elbowN, elbowF] = elbowAngles(pl);
  const clasp = pl.bump && (pl.pose === 'receive' || pl.pose === 'dig' || pl.pose === 'cover') ? bumpForm(pl.bump, pl.poseT, pl.poseHit ?? 0.6).clasp : 0;
  // 腕のポーズは「手前の腕＝右腕＝打つ腕」で書いてある。左利きは左右を入れ替える
  if (pl.left) return { pitch, lean, thighN, kneeN, thighF, kneeF, armN: armF, armF: armN, elbowN: elbowF, elbowF: elbowN, clasp, nod: 0, nodW: 0, reach: 1, spread: 0 };
  return { pitch, lean, thighN, kneeN, thighF, kneeF, armN, armF, elbowN, elbowF, clasp, nod: 0, nodW: 0, reach: 1, spread: 0 };
}

/** 肘の曲げ [手前の腕, 奥の腕]。動作の腕のポーズ → 跳ぶ動き → 走り → 待機 の順に決める */
export function elbowAngles(pl: PlayerFrame): [number, number] {
  const t = pl.poseT;
  switch (pl.pose) {
    case 'spike': case 'tip': {
      if (pl.serveKind === 'jumpFloat') { const f = floatForm(t, pl.poseHit ?? 0.6); return [f[2], f[3]]; }
      const f = spikeForm(pl.pose, t); return [f[2], f[3]];
    }
    case 'toss': { const f = serveToss(pl.serveKind, t); return [f[2], f[3]]; }
    case 'block': return [0.06, 0.06];
    case 'set': { const e = setForm(t, pl.poseHit ?? 0.6, !!pl.setBack).elbow; return [e, e]; }  // 額の前で肘を曲げて受け、伸ばして押し出す
    case 'dump': return t < 0.5 ? [1.35, 1.35] : [0.3, 0.8];
    case 'serve': { const f = floatForm(t, pl.poseHit ?? 0.7); return [f[2], f[3]]; }
    case 'receive': case 'dig': case 'cover': {
      if (!pl.bump) return [0.04, 0.04];
      const e = bumpForm(pl.bump, t, pl.poseHit ?? 0.6).elbow;
      return [e, e];
    }
    case 'dive': return [0.04, 0.04];  // 手を伸ばしきる
  }
  if (pl.stance && pl.speed < 3 && pl.jumpPhase === 'none') { const e = STANCE_POSES[pl.stance].elbows; return [e, e]; }
  if (pl.jumpPhase === 'prep') return [0.15, 0.15];
  if (pl.jumpPhase === 'air') return [0.5, 0.5];
  if (pl.speed > 0.5) {
    const a = Math.min(1, pl.speed / 3);
    const bend = mix(0.35 + 1.0 * a, SPRINT_FORM.elbow, sprintOf(pl.speed));
    if (pl.moveKind === 'approach') {
      const back = smooth((pl.moveT - 0.55) / 0.45);
      return [mix(bend, 0.15, back), mix(bend, 0.15, back)];
    }
    return [bend, bend];
  }
  return [0.35, 0.35];
}

/** 脚の長さと角度から、足が床に着く腰の高さを求める（低い方の足が床に着く） */
export function hipHeight(j: Joints, thigh: number, shin: number): number {
  const foot = (t: number, k: number) => thigh * Math.cos(t - j.pitch) + shin * Math.cos(t - k - j.pitch);
  return Math.max(foot(j.thighN, j.kneeN), foot(j.thighF, j.kneeF), 0.28);
}

export function blendJoints(cur: Joints, target: Joints, k: number): Joints {
  const out = { ...cur };
  for (const key of Object.keys(target) as (keyof Joints)[]) out[key] = mix(cur[key], target[key], k);
  return out;
}
