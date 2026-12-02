// 体育館の背景（描画だけ）。練習試合は自校の体育館（school）、大会は大きな会場（arena）。
// 床・コートの面・壁・窓・ギャラリー・照明・得点板・横断幕を作る。コートの線とネットは render3d.ts。
// 座標は試合の座標（x：コートの長い向き -9〜9、y：横 -4.5〜4.5、z：高さ）を v3 で変換して置く。
// カメラは y の手前（-25m）から見るので、奥（y がプラス）の壁と、左右（x の両端）の壁を作り込む。

import * as THREE from 'three';
import { v3 } from './figure';
import { buildSchool } from './venueSchool';
import { buildArena } from './venueArena';
import { DEFAULT_BOUNDS, type RollBounds } from './ballRoll';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * 止まっている背景の部品を、同じ材質ごとに1つにまとめる（描画の回数を減らして、スマホで重くならないように）。
 * 透明なもの・数の多い同じ形（InstancedMesh）・得点板（keep）はそのまま
 */
function mergeStatic(g: THREE.Group, keep: THREE.Object3D) {
  g.updateMatrixWorld(true);
  const keepSet = new Set<THREE.Object3D>();
  keep.traverse(o => keepSet.add(o));
  const buckets = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; cast: boolean; recv: boolean }>();
  const remove: THREE.Mesh[] = [];
  g.traverse(o => {
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || keepSet.has(o)) return;
    const m = o.material as THREE.Material;
    // 透明なものは、重ねる順番が変わっても見え方の同じ「足し合わせる光」だけまとめる
    if (Array.isArray(o.material) || (m.transparent && m.blending !== THREE.AdditiveBlending)) return;
    const geo = o.geometry.index ? o.geometry.clone() : null;
    if (!geo) return;
    geo.applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    const b = buckets.get(m) ?? { geos: [], cast: false, recv: false };
    b.geos.push(geo); b.cast ||= o.castShadow; b.recv ||= o.receiveShadow;
    buckets.set(m, b);
    remove.push(o);
  });
  for (const o of remove) o.parent?.remove(o);
  // まとめたものは、もとの入れ子の位置を使わず、そのまま g に置く（g の位置は動かさない）
  const inv = new THREE.Matrix4().copy(g.matrixWorld).invert();
  for (const [m, b] of buckets) {
    const merged = mergeGeometries(b.geos, false);
    if (!merged) continue;
    merged.applyMatrix4(inv);
    const mesh = new THREE.Mesh(merged, m);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.recv;
    g.add(mesh);
  }
}

export type VenueKind = 'school' | 'arena';

/** 横断幕の文字（試合だけを確かめるページ用。ゲームでは会場ごとに渡す）。会場の作りは venueSchool.ts・venueArena.ts */
export const VENUE = {
  school: { banners: ['自校バレー部', '一球入魂', '全員バレー'] },
  arena: { banners: ['全国大会', 'がんばれ', '一致団結'] },
};

function plane(w: number, h: number, mat: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
}
const lambert = (color: string) => new THREE.MeshLambertMaterial({ color });



/** 得点板（めくり式）。setScore で数字を書き換える */
class ScoreBoard {
  group = new THREE.Group();
  private cv = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private last = '';
  constructor(arena: boolean) {
    this.cv.width = 512;
    this.cv.height = 256;
    this.tex = new THREE.CanvasTexture(this.cv);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    const w = arena ? 3.6 : 1.6, h = arena ? 1.8 : 0.8;
    const face = plane(w, h, new THREE.MeshBasicMaterial({ map: this.tex }));
    this.group.add(face);
    if (!arena) {
      // めくり式の得点板の台（脚）
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.9, 0.05), lambert('#8a8f96'));
      for (const x of [-0.6, 0.6]) { const l = leg.clone(); l.position.set(x, -0.85, -0.05); this.group.add(l); }
    } else {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, h + 0.3, 0.2), lambert('#15181d'));
      frame.position.z = -0.12;
      this.group.add(frame);
    }
    this.setScore(0, 0, 0, 0, arena);
  }
  setScore(a: number, b: number, sa: number, sb: number, arena = false) {
    const key = `${a}-${b}-${sa}-${sb}`;
    if (key === this.last) return;
    this.last = key;
    const c = this.cv.getContext('2d')!;
    c.fillStyle = arena ? '#0b0d10' : '#f4f4f0';
    c.fillRect(0, 0, 512, 256);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const ink = arena ? '#ffd35a' : '#1c2230';
    // 左右に得点、真ん中の下にセットの数
    for (const [x, v, col] of [[128, a, arena ? '#ff6b6b' : '#d63a30'], [384, b, arena ? '#6ea8ff' : '#2f63c9']] as [number, number, string][]) {
      if (!arena) { c.fillStyle = '#ffffff'; c.fillRect(x - 100, 20, 200, 170); c.strokeStyle = '#c4c4c4'; c.lineWidth = 4; c.strokeRect(x - 100, 20, 200, 170); c.fillStyle = '#c4c4c4'; c.fillRect(x - 100, 103, 200, 3); }
      c.fillStyle = col;
      c.font = "900 140px 'Zen Maru Gothic', sans-serif";
      c.fillText(String(v), x, 110);
    }
    c.fillStyle = ink;
    c.font = "700 44px 'Zen Maru Gothic', sans-serif";
    c.fillText(`${sa} - ${sb}`, 256, 225);
    this.tex.needsUpdate = true;
  }
}

export class Venue {
  group = new THREE.Group();
  private board: ScoreBoard;
  /** この会場の光（全体の明るさと、影を落とす光） */
  lights: THREE.Light[] = [];
  /** ラリーの後にボールが転がる範囲と、当たると止まる物（ballRoll.ts） */
  rollBounds: RollBounds = DEFAULT_BOUNDS;
  /** banners：横断幕の文字（省くと VENUE の文字） */
  constructor(readonly kind: VenueKind, readonly banners?: string[]) {
    const V = VENUE[kind];
    const arena = kind === 'arena';
    const g = this.group;
    const at = (o: THREE.Object3D, x: number, y: number, z: number) => { o.position.copy(v3(x, y, z)); g.add(o); return o; };
    // 自校の体育館は venueSchool.ts、大会の会場は venueArena.ts で作り込む
    const r = arena ? buildArena(g, banners ?? V.banners) : buildSchool(g, banners ?? V.banners);
    this.lights = r.lights;
    this.rollBounds = r.rollBounds;
    this.board = new ScoreBoard(arena);
    at(this.board.group, ...r.boardPos);
    this.board.group.traverse(o => { o.castShadow = true; });
    // 止まっている部品をまとめて、描画の回数を減らす
    mergeStatic(g, this.board.group);
  }

  setScore(a: number, b: number, setsA: number, setsB: number) {
    this.board.setScore(a, b, setsA, setsB, this.kind === 'arena');
  }
}
