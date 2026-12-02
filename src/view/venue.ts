// 体育館の背景（描画だけ）。練習試合は自校の体育館（school）、大会は大きな会場（arena）。
// 床・コートの面・壁・窓・ギャラリー・照明・得点板・横断幕を作る。コートの線とネットは render3d.ts。
// 座標は試合の座標（x：コートの長い向き -9〜9、y：横 -4.5〜4.5、z：高さ）を v3 で変換して置く。
// カメラは y の手前（-25m）から見るので、奥（y がプラス）の壁と、左右（x の両端）の壁を作り込む。

import * as THREE from 'three';
import { canvasTexture, v3 } from './figure';
import { buildSchool } from './venueSchool';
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

/** 見た目の調整はここ（大きさは m） */
export const VENUE = {
  school: {
    floor: '#d6a868', plank: 'rgba(120, 70, 30, 0.18)', court: '#d9a96c', freeZone: null as string | null,
    farWall: 8.5, sideWall: 15.5, wallH: 9, wall: '#ece6d6', wainscot: '#b98b55', wainscotH: 1.6,
    galleryZ: 2.9, rail: '#6d7682', window: '#bfd8ec', light: '#fff6dc',
    banners: ['自校バレー部', '一球入魂', '全員バレー'],
    bannerColor: '#fbfbf6', bannerInk: '#1c2230',
  },
  arena: {
    floor: '#3a3f47', plank: 'rgba(0, 0, 0, 0)', court: '#d9874a', freeZone: '#2f6f8f',
    farWall: 14, sideWall: 19, wallH: 14, wall: '#2a2f38', wainscot: '#1f6a8a', wainscotH: 1.2,
    galleryZ: 3.2, rail: '#c9ced6', window: '#2a2f38', light: '#ffffff',
    /** 観客席：一番前の位置（コートの奥の横の線から）、段の数・奥行き・高さ */
    standFront: 8.5, standRows: 7, standDepth: 0.8, standRise: 0.45,
    /** 観客は小さく、色はくすませる（コートが主役） */
    personR: 0.14, personMute: 0.45,
    banners: ['全国大会', 'がんばれ', '一致団結'],
    bannerColor: '#d63a30', bannerInk: '#ffffff',
  },
};

function plane(w: number, h: number, mat: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
}
const lambert = (color: string) => new THREE.MeshLambertMaterial({ color });

/** 板張りの床の模様 */
function plankTexture(base: string, line: string): THREE.CanvasTexture {
  const t = canvasTexture(256, 256, c => {
    c.fillStyle = base;
    c.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 16) {
      c.fillStyle = `rgba(255,255,255,${0.04 + ((y / 16) % 3) * 0.02})`;
      c.fillRect(0, y, 256, 16);
      c.strokeStyle = line;
      c.lineWidth = 1;
      c.beginPath(); c.moveTo(0, y + 0.5); c.lineTo(256, y + 0.5); c.stroke();
      const off = ((y / 16) * 97) % 256;
      c.beginPath(); c.moveTo(off, y); c.lineTo(off, y + 16); c.stroke();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** 横断幕（布に手書き風の文字） */
function bannerTexture(text: string, bg: string, ink: string): THREE.CanvasTexture {
  return canvasTexture(512, 128, c => {
    c.fillStyle = bg;
    c.fillRect(0, 0, 512, 128);
    c.strokeStyle = 'rgba(0,0,0,0.15)';
    c.lineWidth = 6;
    c.strokeRect(3, 3, 506, 122);
    c.fillStyle = ink;
    // 長い文字（学校の名前など）は、幕に収まるまで小さくする
    let size = 78;
    c.font = `bold ${size}px 'Yomogi', 'Zen Maru Gothic', sans-serif`;
    while (size > 30 && c.measureText(text).width > 470) { size -= 4; c.font = `bold ${size}px 'Yomogi', 'Zen Maru Gothic', sans-serif`; }
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, 256, 68);
  });
}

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
  /** banners：横断幕の文字（省くと VENUE の文字） */
  constructor(readonly kind: VenueKind, readonly banners?: string[]) {
    const V = VENUE[kind];
    const arena = kind === 'arena';
    const g = this.group;
    const at = (o: THREE.Object3D, x: number, y: number, z: number) => { o.position.copy(v3(x, y, z)); g.add(o); return o; };
    if (!arena) {
      // 自校の体育館は venueSchool.ts で作り込む
      const r = buildSchool(g, banners ?? V.banners);
      this.lights = r.lights;
      this.board = new ScoreBoard(false);
      at(this.board.group, ...r.boardPos);
      this.board.group.traverse(o => { o.castShadow = true; });
      mergeStatic(g, this.board.group);
      return;
    }
    // 大会の会場：明るい照明（上から）
    const hemi = new THREE.HemisphereLight('#ffffff', '#4a5060', 1.55);
    const top = new THREE.DirectionalLight('#ffffff', 1.3);
    top.position.copy(v3(-3, 6, 20));
    top.target.position.copy(v3(0, 0, 0));
    this.lights = [hemi, top];

    // ---------- 床とコートの面 ----------
    const floorTex = plankTexture(V.floor, V.plank);
    floorTex.repeat.set(10, 6);
    const floor = plane(V.sideWall * 2, V.farWall + 30, new THREE.MeshLambertMaterial({ map: floorTex }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    at(floor, 0, (V.farWall - 30) / 2, -0.012);
    if (V.freeZone) {
      const fz = plane(26, 15, lambert(V.freeZone));
      fz.rotation.x = -Math.PI / 2;
      fz.receiveShadow = true;
      at(fz, 0, 0, -0.008);
    }
    const courtTex = arena ? null : plankTexture(V.court, V.plank);
    if (courtTex) courtTex.repeat.set(5, 3);
    const court = plane(18, 9, courtTex ? new THREE.MeshLambertMaterial({ map: courtTex }) : lambert(V.court));
    court.rotation.x = -Math.PI / 2;
    court.receiveShadow = true;
    at(court, 0, 0, -0.004);

    // ---------- 奥の壁（y = farWall）と左右の壁（x = ±sideWall） ----------
    const wallMat = lambert(V.wall);
    const far = plane(V.sideWall * 2, V.wallH, wallMat);
    far.rotation.x = 0;
    at(far, 0, V.farWall, V.wallH / 2);
    // 壁は v3 で y→-z なので、手前（カメラ側）を向けるために回す必要はない（PlaneGeometry は +z 向き＝カメラ側）
    const wain = plane(V.sideWall * 2, V.wainscotH, lambert(V.wainscot));
    at(wain, 0, V.farWall - 0.02, V.wainscotH / 2);
    for (const sx of [-1, 1]) {
      const side = plane(V.farWall + 30, V.wallH, wallMat);
      side.rotation.y = -sx * Math.PI / 2;
      at(side, sx * V.sideWall, (V.farWall - 30) / 2, V.wallH / 2);
      const sw = plane(V.farWall + 30, V.wainscotH, lambert(V.wainscot));
      sw.rotation.y = -sx * Math.PI / 2;
      at(sw, sx * (V.sideWall - 0.02), (V.farWall - 30) / 2, V.wainscotH / 2);
    }

    // ---------- 手すりと横断幕：自校は2階のギャラリー、大会は観客席の一番前 ----------
    const railY = arena ? VENUE.arena.standFront - 0.2 : V.farWall - 1.55;
    const railZ = arena ? 1.1 : V.galleryZ + 1.0;
    if (!arena) {
      const ledge = new THREE.Mesh(new THREE.BoxGeometry(V.sideWall * 2, 0.25, 1.6), lambert('#c9b48f'));
      at(ledge, 0, V.farWall - 0.8, V.galleryZ);
    }
    const railMat = lambert(V.rail);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(V.sideWall * 2, 0.06, 0.06), railMat);
    at(rail, 0, railY, railZ);
    for (let x = -V.sideWall + 0.5; x <= V.sideWall - 0.5; x += 1.2) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.0, 0.04), railMat);
      at(post, x, railY, railZ - 0.5);
    }
    (banners ?? V.banners).forEach((text, i) => {
      const b = plane(4.2, 1.05, new THREE.MeshLambertMaterial({ map: bannerTexture(text, V.bannerColor, V.bannerInk) }));
      at(b, (i - 1) * 6.5, railY - 0.05, railZ - 0.62);
    });

    if (!arena) {
      // ---------- 自校：高い窓、バスケットのゴール、照明 ----------
      const winMat = new THREE.MeshBasicMaterial({ color: V.window });
      const frameMat = lambert('#8f969e');
      for (let x = -V.sideWall + 2; x <= V.sideWall - 2; x += 3.4) {
        const w = plane(2.4, 1.8, winMat);
        at(w, x, V.farWall - 0.03, 5.3);
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.8, 0.04), frameMat);
        at(bar, x, V.farWall - 0.05, 5.3);
      }
      for (const sx of [-1, 1]) {
        // バスケットのゴール（左右の壁）
        const board = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.05, 1.8), lambert('#f4f4f4'));
        at(board, sx * (V.sideWall - 1.2), 0, 3.4);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.02, 6, 20), lambert('#e0662c'));
        ring.rotation.x = Math.PI / 2;
        at(ring, sx * (V.sideWall - 1.5), 0, 3.05);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.08), lambert('#6d7682'));
        at(arm, sx * (V.sideWall - 0.6), 0, 3.6);
      }
    } else {
      // ---------- 大会：観客席（段々）と観客、つり下げの得点板 ----------
      const A = VENUE.arena;
      const seatMat = lambert('#454c57');
      const people = new THREE.InstancedMesh(new THREE.SphereGeometry(A.personR, 8, 6), new THREE.MeshLambertMaterial({ color: '#ffffff' }), A.standRows * 70);
      const colors = ['#d63a30', '#2f63c9', '#f4f4f4', '#1c2230', '#f4c430', '#2f9a55', '#e8c8a8', '#d96aa7'];
      const m = new THREE.Matrix4();
      let n = 0;
      for (let r = 0; r < A.standRows; r++) {
        const yC = A.standFront + r * A.standDepth;
        const top = A.standRise * (r + 1);
        const step = new THREE.Mesh(new THREE.BoxGeometry(V.sideWall * 2, top, A.standDepth), seatMat);
        at(step, 0, yC + A.standDepth / 2, top / 2);
        for (let x = -V.sideWall + 0.8; x < V.sideWall - 0.8; x += 0.55) {
          if ((Math.floor(x * 3.7 + r * 5.3) & 3) === 0) continue; // 空いている席
          const p = v3(x + (r % 2) * 0.27, yC + A.standDepth * 0.55, top + A.personR * 1.4);
          m.makeTranslation(p.x, p.y, p.z);
          people.setMatrixAt(n, m);
          people.setColorAt(n, new THREE.Color(colors[(n * 7 + r * 3) % colors.length]).lerp(new THREE.Color('#5b616b'), A.personMute));
          n++;
        }
      }
      people.count = n;
      g.add(people);
    }

    // ---------- 得点板 ----------
    this.board = new ScoreBoard(arena);
    if (arena) at(this.board.group, 10.5, VENUE.arena.standFront + 1.2, 3.6);
    else at(this.board.group, 5.5, 6.2, 1.35);

    // ---------- 照明（天井の明かりの帯。体育館の明るさ） ----------
    const lightMat = new THREE.MeshBasicMaterial({ color: V.light });
    for (let x = -12; x <= 12; x += 6) {
      const l = plane(2.2, 0.5, lightMat);
      l.rotation.x = Math.PI / 2;
      at(l, x, V.farWall - 3, V.wallH - 0.2);
    }
    mergeStatic(g, this.board.group);
  }

  setScore(a: number, b: number, setsA: number, setsB: number) {
    this.board.setScore(a, b, setsA, setsB, this.kind === 'arena');
  }
}
