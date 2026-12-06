// 選手の人形に使う部品（影・背番号・頭でボールを追う・手の置き場所など）。

import * as THREE from 'three';
import type { MotionState } from './motion';
import { clampN } from './motion';
import type { Frame, PlayerFrame } from './playback';

/** 計算の座標 (x, y, z) → Three.js（y が上）の (x, z, -y) */
export const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);

export const BALL_R = 0.13;

export interface Figure {
  /** 足元（床またはジャンプの高さ）に置き、体の向きで回す */
  root: THREE.Group;
  shadow: THREE.Mesh;
  update(pl: PlayerFrame, ms: MotionState, fr: Frame): void;
}

export const SKIN = new THREE.MeshLambertMaterial({ color: '#f1c7a1' });

export function makeShadow(): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CircleGeometry(0.32, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.16, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  return m;
}

export function placeShadow(shadow: THREE.Mesh, pl: PlayerFrame, size = 1) {
  shadow.position.copy(v3(pl.x, pl.y, 0.01));
  const s = size * (1 - Math.min(0.4, pl.z * 0.3));
  shadow.scale.set(s, s, s);
}

/**
 * 記録の座標（コートの座標）を obj の座標に直す。選手とボールはコートチェンジで回す入れ物（userData.court）に
 * 入っているので、その入れ物の座標として世界座標に直してから obj の座標にする
 */
function courtToLocal(obj: THREE.Object3D, p: { x: number; y: number; z: number }): THREE.Vector3 {
  const w = v3(p.x, p.y, p.z);
  let c: THREE.Object3D | null = obj;
  while (c && !c.userData.court) c = c.parent;
  if (c) c.localToWorld(w);
  return obj.worldToLocal(w);
}

/** 頭がボールを目で追う（head は upper の子） */
/**
 * 頭の向きの決まり
 *   dead：向きたい向きがこれ（ラジアン）より小さくずれただけなら、向きを変えない
 *   rate：向きたい向きへ近づく速さ（1秒あたり）、maxSpeed：首を回す速さの上限（ラジアン／秒）
 *   jump：場面が飛んだとみなす時間（秒）。これより間が空いたら、すぐその向きにする
 */
export const HEAD = { dead: 0.25, rate: 5, maxSpeed: 5, jump: 0.25 };

/** 頭をボールの方へ向ける。小さな動きには反応せず、ゆっくりなめらかに向きを変える */
export class HeadTracker {
  private yaw = 0;
  private pitch = 0;
  private goalYaw = 0;
  private goalPitch = 0;
  private t: number | undefined;

  /** nod・nodW：首の上下を決めた角度に寄せる（得点の後にうつむく・見上げるなど。0ならボールを目で追う） */
  update(upper: THREE.Object3D, head: THREE.Object3D, fr: Frame, nod = 0, nodW = 0) {
    let wy = 0, wp = 0;
    if (fr.ballVisible) {
      const d = courtToLocal(upper, fr.ball).sub(head.position);
      wy = clampN(Math.atan2(-d.z, d.x), -1.1, 1.1);
      wp = clampN(Math.atan2(d.y, Math.hypot(d.x, d.z)), -0.7, 0.9);
    }
    const dt = this.t === undefined ? Infinity : fr.t - this.t;
    this.t = fr.t;
    if (!(dt >= 0 && dt <= HEAD.jump)) {
      this.yaw = this.goalYaw = wy; this.pitch = this.goalPitch = wp;
    } else {
      // 向きたい向きが十分ずれた時だけ、目標を置き直す
      if (Math.hypot(wy - this.goalYaw, wp - this.goalPitch) > HEAD.dead) { this.goalYaw = wy; this.goalPitch = wp; }
      const k = 1 - Math.exp(-HEAD.rate * dt), m = HEAD.maxSpeed * dt;
      this.yaw += clampN((this.goalYaw - this.yaw) * k, -m, m);
      this.pitch += clampN((this.goalPitch - this.pitch) * k, -m, m);
    }
    head.rotation.set(0, this.yaw * (1 - nodW), this.pitch + (nod - this.pitch) * nodW);
  }
}

/**
 * 触る点（世界座標）を upper の座標に直し、ボールの表面に手が来るよう、肩の方へボールの半径だけ戻す。
 * side は左右の手の間隔（upper の z 方向）。
 */
export function handGoal(upper: THREE.Object3D, contact: { x: number; y: number; z: number }, from: THREE.Vector3, side: number): THREE.Vector3 {
  const g = courtToLocal(upper, contact);
  g.z += side;
  const back = from.clone().sub(g);
  const len = back.length();
  if (len > BALL_R) g.add(back.multiplyScalar(BALL_R / len));
  return g;
}

/** 手の間隔：ブロックは広く、トスは少し、レシーブは手を組む */
export function handSpread(action: string): number {
  return action === 'block' ? 0.18 : action === 'set' ? 0.08 : 0.04;
}

export function canvasTexture(w: number, h: number, paint: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  paint(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function numberSprite(n: number, color: string, size: number): THREE.Sprite {
  const map = canvasTexture(64, 64, c => {
    c.fillStyle = color;
    c.beginPath(); c.arc(32, 32, 30, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fff';
    c.font = 'bold 38px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(String(n), 32, 34);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false }));
  s.scale.set(size, size, 1);
  return s;
}

/** 腰の高さをなめらかに寄せる */
export function smoothHip(cur: number | undefined, target: number, ms: MotionState): number {
  if (cur === undefined || ms.k === 0) return target;
  const k = 1 - Math.pow(1 - ms.k, 1.5);
  return cur + (target - cur) * k;
}

/**
 * ユニフォームの絵：チームの色の地に、背番号を印刷したように描く（背中は大きく、前は小さく。少し影をつける）。
 * 体の球（SphereGeometry）の貼り方では、絵の横の端（0 と 1）が背中、真ん中（0.5）が前になる
 */
const shirtCache = new Map<string, THREE.CanvasTexture>();
export function shirtTexture(n: number, color: string): THREE.CanvasTexture {
  const key = `${n}|${color}`;
  const hit = shirtCache.get(key);
  if (hit) return hit;
  const W = 512, H = 256, U = UNIFORM;
  const waist = H * U.waist;
  const t = canvasTexture(W, H, c => {
    // 上がシャツ、下がパンツ。境目に腰のゴムの線
    c.fillStyle = color;
    c.fillRect(0, 0, W, waist);
    c.fillStyle = shortsColor(color);
    c.fillRect(0, waist, W, H - waist);
    c.fillStyle = U.bandColor;
    c.fillRect(0, waist - U.band / 2, W, U.band);
    // シャツの裾の線（パンツの少し上）
    c.fillStyle = 'rgba(0,0,0,0.25)';
    c.fillRect(0, waist - U.band / 2 - U.hem, W, U.hem);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const num = (x: number, y: number, size: number) => {
      c.font = `900 ${size}px 'Zen Maru Gothic', system-ui, sans-serif`;
      // 布に印刷された感じ：うすい影と、少し白をくすませた文字
      c.fillStyle = 'rgba(0,0,0,0.22)';
      c.fillText(String(n), x + size * 0.03, y + size * 0.04);
      c.fillStyle = 'rgba(250,250,246,0.95)';
      c.fillText(String(n), x, y);
    };
    // 背中（左右の端をまたぐので両方に描く）は大きく、胸は小さく。どちらもシャツの中だけ
    num(0, waist * U.backY, NUMBER_PRINT.back);
    num(W, waist * U.backY, NUMBER_PRINT.back);
    num(W * 0.5, waist * U.frontY, NUMBER_PRINT.front);
    // 体の丸みの陰影を少し（上下を暗く）
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(0,0,0,0.12)'); g.addColorStop(0.35, 'rgba(0,0,0,0)'); g.addColorStop(0.75, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.18)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
  });
  shirtCache.set(key, t);
  return t;
}
/** 背番号の大きさ（絵の上のピクセル。絵の高さ 256） */
export const NUMBER_PRINT = { back: 92, front: 40 };
/**
 * ユニフォームの塗り分け（体の絵の上の割合。0が首、1が股）
 *   waist：シャツとパンツの境目、band：腰のゴムの線の太さ（px）、hem：シャツの裾の影の太さ（px）
 *   shortsDark：パンツの色＝シャツの色にこれを掛けた暗さ（光の強さで）
 *   backY・frontY：背番号・胸の番号の中心（シャツの部分の上からの割合）
 */
export const UNIFORM = { waist: 0.56, shortsDark: 0.2, band: 7, hem: 4, bandColor: 'rgba(245,245,240,0.9)', backY: 0.52, frontY: 0.45 };
/** パンツの色（シャツの色を暗く） */
export function shortsColor(color: string): string {
  return '#' + new THREE.Color(color).multiplyScalar(UNIFORM.shortsDark).getHexString();
}
