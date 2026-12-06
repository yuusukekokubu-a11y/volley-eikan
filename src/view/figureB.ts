// 選手の人形：手足が浮いたデフォルメ体型。腕と脚はなく、手と靴が体から離れて浮いている。頭は大きめ、体は丸い。
// 手と靴の位置は、見えない腕・脚（pose.ts の関節の角度）の先として決める。触る瞬間、手は触る点へ直接置く。
// 身長差は体全体の大きさで見せる。顔は点の目だけの、特定のキャラクターに似せないシンプルなもの。

import * as THREE from 'three';
import { TEAM_COLOR } from './common';
import {
  handGoal, handSpread, makeShadow, placeShadow, shirtTexture, shortsColor, smoothHip, HeadTracker, v3, type Figure,
} from './figure';
import type { MotionState } from './motion';
import { lookOf, partOf, type Look } from '../sim/look';
import type { Gender } from '../sim/types';
import { bakeParts, BUILD_WIDTH, buildHead, decorateHand, decorateShoe, LOOK_COLORS, mat } from './lookParts';
import type { Frame, PlayerFrame } from './playback';
import { FIG, hipHeight } from './pose';

/** 人形の大きさ＝身長×FIG.scale。各部は人形の大きさ F に対する割合（脚の長さと足の間隔は pose.ts の FIG） */
const SCALE = FIG.scale;
const B = {
  thigh: FIG.thigh, shin: FIG.shin,   // 見えない脚
  hipSide: FIG.hipSide,
  bodyY: 0.2, bodyR: [0.17, 0.22, 0.155] as const,  // 体（だ円体）の中心の高さ（腰から）と半径
  shortsY: 0.04, shortsR: [0.165, 0.1, 0.15] as const,
  headR: 0.17, neckGap: 0.01,
  shoulderY: 0.34, shoulderSide: 0.24, armLen: 0.27, // 見えない腕
  handR: 0.055,
  shoe: [0.085, 0.04, 0.05] as const,              // 靴（だ円体）の半径
};

/**
 * 脚と腕がない分、動きを大げさに見せる倍率
 *   crouch：しゃがみ・踏み込みで体が沈む量、stride：靴の前後の振り、lift：靴の持ち上げ、
 *   bob：走る時の一歩ごとの体の上下（人形の大きさに対する割合）、handBack：手を後ろへ引いた時に腕を長く見せる量
 */
const EXAG = { crouch: 2.2, minHip: 0.3, stride: FIG.stride, lift: 1.8, bob: 0.07, handBack: 1.35 };
/** 待っている間（棒立ちに見えないように）：足踏みで靴を上げる高さ、体の左右の揺れ・上下の弾み（人形の大きさに対する割合） */
const IDLE = { stepLift: 0.035, sway: 0.025, bob: 0.012 };

const SHOE = new THREE.MeshLambertMaterial({ color: '#f6f6f6' });

function ellipsoid(r: readonly [number, number, number], mat: THREE.Material, seg = 18): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, seg, Math.round(seg * 0.7)), mat);
  m.scale.set(r[0], r[1], r[2]);
  return m;
}

export class FigureB implements Figure {
  root = new THREE.Group();
  shadow = makeShadow();
  private pitch = new THREE.Group();
  private upper = new THREE.Group();
  private head = new THREE.Group();
  private headTrack = new HeadTracker();
  private handN: THREE.Mesh;
  private handF: THREE.Mesh;
  private shoeN: THREE.Mesh;
  private shoeF: THREE.Mesh;
  private F: number;
  private hipY?: number;

  /** look を省くと選手の ID から決める（同じ選手はいつも同じ見た目） */
  constructor(pl: PlayerFrame, gender: Gender = 'male', look: Look = lookOf({ id: pl.id }, gender)) {
    const F = (this.F = pl.height * SCALE);
    const s = (r: readonly [number, number, number]) => [r[0] * F, r[1] * F, r[2] * F] as const;
    const color = TEAM_COLOR[pl.team][pl.role === 'L' ? 'libero' : 'main'];
    // ユニフォーム：背番号を印刷した絵を体に貼る（前は小さく、背中は大きく。figure.ts）
    const shirt = new THREE.MeshLambertMaterial({ map: shirtTexture(pl.number, color) });
    const shorts = new THREE.MeshLambertMaterial({ color: new THREE.Color(shortsColor(color)) });

    this.root.add(this.pitch);
    this.pitch.add(this.upper);
    const shortsM = ellipsoid(s(B.shortsR), shorts);
    shortsM.position.y = B.shortsY * F;
    // 体格：体の横幅（前後と左右）を変える
    const bw = BUILD_WIDTH[partOf(look, 'build', gender)] ?? 1;
    const body = ellipsoid([B.bodyR[0] * F * bw, B.bodyR[1] * F, B.bodyR[2] * F * bw], shirt);
    body.position.y = B.bodyY * F;
    this.upper.add(shortsM, body);

    // 頭：大きめの球に、髪型・目と眉・ヘアバンド・メガネ（lookParts.ts）
    const hr = B.headR * F;
    const headParts = buildHead(look, gender, hr, color);
    bakeParts(headParts);
    this.head.add(headParts);
    this.head.position.set(0.01 * F, (B.bodyY + B.bodyR[1] + B.neckGap) * F + hr, 0);
    this.upper.add(this.head);

    const handGeo = new THREE.SphereGeometry(B.handR * F, 12, 10);
    const skin = mat(LOOK_COLORS.skin[partOf(look, 'skin', gender)]);
    this.handN = new THREE.Mesh(handGeo, skin);
    this.handF = new THREE.Mesh(handGeo, skin);
    decorateHand(this.handN, look, gender, B.handR * F, color);
    decorateHand(this.handF, look, gender, B.handR * F, color);
    bakeParts(this.handN);
    bakeParts(this.handF);
    this.upper.add(this.handN, this.handF);

    this.shoeN = ellipsoid(s(B.shoe), SHOE, 12);
    this.shoeF = ellipsoid(s(B.shoe), SHOE, 12);
    decorateShoe(this.shoeN, look, gender, color);
    decorateShoe(this.shoeF, look, gender, color);
    bakeParts(this.shoeN);
    bakeParts(this.shoeF);
    this.pitch.add(this.shoeN, this.shoeF);

    // 床に影を落とすのは大きな部品だけ（体・パンツ・頭・靴）。小さな飾りまで影を描くとスマホで重くなるため
    for (const o of [body, shortsM, this.shoeN, this.shoeF]) o.castShadow = true;
    // 頭はまとめた形（lookParts.ts の bakeParts）ごと影を落とす
    for (const o of headParts.children) if (o instanceof THREE.Mesh && o.material !== undefined && !(o.material as THREE.Material).transparent) o.castShadow = true;
  }

  update(pl: PlayerFrame, ms: MotionState, fr: Frame) {
    const j = ms.j;
    const F = this.F;
    const thigh = B.thigh * F, shin = B.shin * F;
    this.root.position.copy(v3(pl.x, pl.y, pl.z));
    this.root.rotation.y = ms.yaw;
    // しゃがむ時は体が大きく沈み、空中では靴を引き寄せる（腰の高さは保つ）。走る時は一歩ごとに弾む
    const straight = thigh + shin;
    const bent = hipHeight(j, thigh, shin);
    const sunk = Math.max(straight * EXAG.minHip, straight - (straight - bent) * EXAG.crouch);
    const idleS = ms.still ? Math.sin(ms.idlePhase) : 0;
    // 一歩ごとの弾み：足を上げている間に体が少し浮く
    const bob = EXAG.bob * F * ms.runAmt * ms.stepUp + (ms.still ? IDLE.bob * F * Math.abs(idleS) : 0);
    this.hipY = smoothHip(this.hipY, ms.air ? straight : sunk, ms);
    this.pitch.position.set(0, this.hipY + bob, ms.sway + (ms.still ? IDLE.sway * F * idleS : 0));
    this.pitch.rotation.z = -j.pitch;

    // 靴：見えない脚の先。前後の振りと持ち上げを大きくし、沈んだ時も床に着いたまま
    const fk = (t: number, k: number) => ({
      x: thigh * Math.sin(t) + shin * Math.sin(t - k),
      y: -(thigh * Math.cos(t) + shin * Math.cos(t - k)),
    });
    const fN = fk(j.thighN, j.kneeN), fF = fk(j.thighF, j.kneeF);
    const ground = ms.air ? Math.min(fN.y, fF.y) : -(this.hipY + bob);
    // 床に着いている間は足の運び（motion.ts・gait.ts）で床に止めた位置に置き、跳ぶ・飛び込む時は脚の角度どおりに置く
    const foot = (shoe: THREE.Mesh, f: { x: number; y: number }, t: number, k: number, side: number, low: number, g: { fwd: number; side: number; lift: number }) => {
      const lift = (f.y - low) * EXAG.lift;
      const w = ms.gaitW;
      const x = f.x * EXAG.stride + 0.02 * F, z = side * B.hipSide * F;
      shoe.position.set(x + (g.fwd - x) * w, ground + lift * (1 - w) + g.lift * w + B.shoe[1] * F, z + (-g.side - z) * w);
      shoe.rotation.z = (t - k) * 0.6 * (1 - w) + g.lift * 2.5 * w;
    };
    const low = Math.min(fN.y, fF.y);
    foot(this.shoeN, fN, j.thighN, j.kneeN, 1, low, ms.feet[0]);
    foot(this.shoeF, fF, j.thighF, j.kneeF, -1, low, ms.feet[1]);
    // 待っている間は、左右の靴を交互に小さく上げて足踏みする
    if (ms.still) {
      this.shoeN.position.y += IDLE.stepLift * F * Math.max(0, idleS);
      this.shoeF.position.y += IDLE.stepLift * F * Math.max(0, -idleS);
    }

    this.upper.rotation.set(-ms.roll, ms.twist, -ms.lean);
    // 手：見えない腕の先（肘を曲げた分だけ腕が短くなる）
    const hand = (m: THREE.Mesh, angle: number, elbow: number, side: number, reach = 1) => {
      const a = angle + ms.lean;
      // 後ろへ引いた手は大きく見せる
      const back = a < 0 ? 1 + (EXAG.handBack - 1) * Math.min(1, -a / 1.2) : 1;
      const len = B.armLen * F * (1 - 0.3 * Math.min(1, elbow / 1.5)) * back * reach;
      // 手を組む時は、両手を体の前の真ん中で合わせる。spread で横へ開く（−で内へ）
      const z = side * (B.shoulderSide + (B.handR * 0.9 - B.shoulderSide) * j.clasp + j.spread) * F;
      m.position.set(len * Math.sin(a), B.shoulderY * F - len * Math.cos(a), z);
    };
    // 腕の長さの倍率は、得点の後の形で手を高く上げる時だけ（打つ腕の手前・奥は pose.ts で入れ替え済み）
    hand(this.handN, j.armN, j.elbowN, 1, j.reach);
    hand(this.handF, j.armF, j.elbowF, -1, j.reach);
    this.root.updateMatrixWorld(true);
    this.headTrack.update(this.upper, this.head, fr, j.nod, j.nodW);

    // 触る瞬間：手を触る点へ直接置く
    const c = pl.contact;
    if (c && c.w > 0.001) {
      const put = (m: THREE.Mesh, side: number) => {
        const from = new THREE.Vector3(0, B.shoulderY * F, Math.sign(side || 1) * B.shoulderSide * F);
        const g = handGoal(this.upper, c.pos, from, side);
        m.position.lerp(g, c.w);
      };
      // 片手で打つ時は打つ腕（右利きは右手＝手前の手、左利きは左手）
      if (c.hands === 'hit') put(pl.left ? this.handF : this.handN, 0);
      else if (c.handPos) {
        // 手ごとの置き場所（ブロック）：右手＝手前の手
        for (const [m, p, side] of [[this.handN, c.handPos[0], 1], [this.handF, c.handPos[1], -1]] as const) {
          const from = new THREE.Vector3(0, B.shoulderY * F, side * B.shoulderSide * F);
          m.position.lerp(handGoal(this.upper, p, from, 0), c.w);
        }
      } else {
        const s = handSpread(c.action);
        put(this.handN, s);
        put(this.handF, -s);
      }
    }
    placeShadow(this.shadow, pl, F / 1.6);
  }
}
