// 大会の会場の作り込み（描画だけ）。審判台と主審、線審、記録席、両チームのベンチ（控えの選手と監督）、
// 観客席と応援団（旗・タオル・メガホン）、明るい照明と床の照り返し。
// コートと選手が主役なので、観客は小さく色をくすませ、応援団だけ少しはっきりさせる。
// 座標は試合の座標（x：コートの長い向き、y：横。奥がプラス、z：高さ）。

import * as THREE from 'three';
import { canvasTexture, v3 } from './figure';
import type { RollBounds } from './ballRoll';
import { bannerTexture } from './venueSchool';
import { arenaCourt } from './courtMarks';

/** 大会の会場の大きさと色（m）。見た目の調整はここ */
export const ARENA = {
  sideWall: 19, farWall: 16, wallH: 14,
  floor: '#30353d', freeZone: '#2f6f8f', wall: '#22262d',
  /** 広告の看板の列（コートの奥） */
  boardY: 8.2, boardH: 0.9, boardColor: '#173a5c',
  /** 観客席：一番前の位置・段の数・奥行き・高さ */
  standFront: 10, rows: 8, depth: 0.8, rise: 0.42,
  /** 観客席の一番前の高さ（看板の後ろで一段高い） */
  standBase: 1.6,
  /** 観客：くすませる割合（コートが主役）、応援団の範囲（x の範囲）と色 */
  mute: 0.6, crowd: ['#d63a30', '#2f63c9', '#f4f4f4', '#1c2230', '#f4c430', '#2f9a55', '#e8c8a8', '#d96aa7'],
  cheerOwn: { x0: -15, x1: -7, color: '#c8362d' }, cheerOpp: { x0: 7, x1: 15, color: '#2c5cbf' },
  banner: '#d63a30', bannerInk: '#ffffff',
  /** 光：全体の明るさ（白）と、上からの光（影は短く）、床の照り返し */
  hemi: 1.6, top: 1.2, gloss: 0.14,
};

const lambert = (color: string) => new THREE.MeshLambertMaterial({ color });

function glowTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 128, c => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.4)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
}

/** 人の形（体・頭）を、たくさん並べる入れ物。座る人・立つ人の両方に使う */
class People {
  body: THREE.InstancedMesh;
  head: THREE.InstancedMesh;
  private n = 0;
  private m = new THREE.Matrix4();
  private scale = 1;
  constructor(max: number, scale = 1) {
    this.body = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.17 * scale, 0.2 * scale, 1, 8), lambert('#ffffff'), max);
    this.head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13 * scale, 8, 6), lambert('#ffffff'), max);
    this.scale = scale;
    this.body.castShadow = true;
    this.head.castShadow = true;
  }
  /** 足元（x, y, z）に1人。shirt は服の色 */
  add(x: number, y: number, z: number, shirt: THREE.Color, skin: THREE.Color, h = 0.55) {
    const hh = h * this.scale;
    const p = v3(x, y, z + hh / 2);
    this.m.makeScale(1, hh, 1).setPosition(p.x, p.y, p.z);
    this.body.setMatrixAt(this.n, this.m);
    this.body.setColorAt(this.n, shirt);
    const q = v3(x, y, z + hh + 0.12 * this.scale);
    this.m.makeTranslation(q.x, q.y, q.z);
    this.head.setMatrixAt(this.n, this.m);
    this.head.setColorAt(this.n, skin);
    this.n++;
  }
  done(g: THREE.Group) {
    this.body.count = this.head.count = this.n;
    g.add(this.body, this.head);
  }
}

export function buildArena(g: THREE.Group, banners: string[]): { boardPos: [number, number, number]; lights: THREE.Light[]; rollBounds: RollBounds } {
  const A = ARENA;
  const at = (o: THREE.Object3D, x: number, y: number, z: number) => { o.position.copy(v3(x, y, z)); g.add(o); return o; };
  const box = (w: number, d: number, h: number, m: THREE.Material) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  const flat = (m: THREE.Mesh) => { m.rotation.x = -Math.PI / 2; m.receiveShadow = true; return m; };
  const skins = ['#f1c7a1', '#e8b88f', '#dcab83', '#f6d6b8'].map(c => new THREE.Color(c));
  const rnd = (() => { let s = 3; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();

  // ---------- 床・フリーゾーン（コートの面と線は courtMarks.ts） ----------
  at(flat(new THREE.Mesh(new THREE.PlaneGeometry(A.sideWall * 2, A.farWall + 30), lambert(A.floor))), 0, (A.farWall - 30) / 2, -0.012);
  at(flat(new THREE.Mesh(new THREE.PlaneGeometry(26, 15), lambert(A.freeZone))), 0, 0, -0.008);
  g.add(arenaCourt());
  // 床の照り返し：天井の照明が、つやのある床にはっきり映る
  const glow = glowTexture();
  const glossMat = new THREE.MeshBasicMaterial({ map: glow, color: '#ffffff', transparent: true, opacity: A.gloss, blending: THREE.AdditiveBlending, depthWrite: false });
  for (let ix = -3; ix <= 3; ix++) for (const y of [-5.5, -1.5, 2.5, 6]) {
    // 照り返しは見る人の方へ縦に伸びる
    const r = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 4.6), glossMat);
    r.rotation.x = -Math.PI / 2;
    at(r, ix * 4.2, y, -0.001);
  }

  // ---------- 奥の壁と左右の壁（暗く、目立たない） ----------
  const wallMat = lambert(A.wall);
  at(new THREE.Mesh(new THREE.PlaneGeometry(A.sideWall * 2, A.wallH), wallMat), 0, A.farWall, A.wallH / 2);
  for (const sx of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.PlaneGeometry(A.farWall + 30, A.wallH), wallMat);
    side.rotation.y = -sx * Math.PI / 2;
    at(side, sx * A.sideWall, (A.farWall - 30) / 2, A.wallH / 2);
  }

  // ---------- 看板の列（コートの奥）：大会の名前 ----------
  const boardTex = canvasTexture(1024, 64, c => {
    c.fillStyle = A.boardColor; c.fillRect(0, 0, 1024, 64);
    c.fillStyle = '#ffffff'; c.font = "bold 36px 'Zen Maru Gothic', sans-serif"; c.textBaseline = 'middle';
    for (let x = 20; x < 1024; x += 340) c.fillText(banners[0] ?? '', x, 34);
  });
  boardTex.wrapS = THREE.RepeatWrapping;
  boardTex.repeat.set(3, 1);
  at(new THREE.Mesh(new THREE.PlaneGeometry(A.sideWall * 2 - 2, A.boardH), new THREE.MeshLambertMaterial({ map: boardTex })), 0, A.boardY, A.boardH / 2);

  // ---------- 観客席と観客、応援団 ----------
  const seat = lambert('#3d434c');
  const crowd = new People(A.rows * 70, 0.72);
  const mute = new THREE.Color('#5b616b');
  const flags = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.7, 0.45), new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide }), 40);
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.012, 0.012, 1.1, 5), lambert('#d0d0d0'), 40);
  const towels = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.5, 0.18), new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide }), 80);
  const megas = new THREE.InstancedMesh(new THREE.ConeGeometry(0.09, 0.3, 10, 1, true), new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide }), 20);
  let nf = 0, nt = 0, nm = 0;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1);
  const put = (im: THREE.InstancedMesh, i: number, x: number, y: number, z: number, rotZ: number, color: THREE.Color) => {
    q.setFromEuler(new THREE.Euler(0, 0, rotZ));
    m4.compose(v3(x, y, z), q, sc);
    im.setMatrixAt(i, m4);
    im.setColorAt(i, color);
  };
  for (let r = 0; r < A.rows; r++) {
    const yC = A.standFront + r * A.depth;
    const top = A.standBase + A.rise * (r + 1);
    at(box(A.sideWall * 2, A.depth, top, seat), 0, yC + A.depth / 2, top / 2).receiveShadow = true;
    for (let x = -A.sideWall + 0.8; x < A.sideWall - 0.8; x += 0.5) {
      const xx = x + (r % 2) * 0.25;
      const cheer = xx > A.cheerOwn.x0 && xx < A.cheerOwn.x1 ? A.cheerOwn : xx > A.cheerOpp.x0 && xx < A.cheerOpp.x1 ? A.cheerOpp : null;
      if (!cheer && rnd() < 0.3) continue; // 空いている席（応援団のところは満席）
      const shirt = cheer ? new THREE.Color(rnd() < 0.85 ? cheer.color : '#f4f4f4') : new THREE.Color(A.crowd[Math.floor(rnd() * A.crowd.length)]).lerp(mute, A.mute);
      const standUp = !!cheer;
      crowd.add(xx, yC + A.depth * 0.55, top, shirt, skins[Math.floor(rnd() * skins.length)], standUp ? 0.7 : 0.55);
      if (!cheer) continue;
      // 応援団：旗・頭の上に広げたタオル・メガホン
      const yy = yC + A.depth * 0.55, headZ = top + 0.7 * 0.72 + 0.2;
      const c = new THREE.Color(cheer.color);
      if (r === 1 && nf < 40 && rnd() < 0.5) {
        put(poles, nf, xx + 0.12, yy, headZ + 0.35, 0, new THREE.Color('#d0d0d0'));
        put(flags, nf, xx + 0.48, yy, headZ + 0.7, 0.05, rnd() < 0.5 ? c : new THREE.Color('#ffffff'));
        nf++;
      } else if (nt < 80 && rnd() < 0.45) {
        put(towels, nt++, xx, yy - 0.05, headZ + 0.15, (rnd() - 0.5) * 0.4, rnd() < 0.6 ? new THREE.Color('#ffffff') : c);
      } else if (nm < 20 && r < 2 && rnd() < 0.3) {
        put(megas, nm++, xx + 0.15, yy - 0.2, headZ - 0.05, Math.PI / 2.4, new THREE.Color('#f4c430'));
      }
    }
  }
  crowd.done(g);
  flags.count = poles.count = nf; towels.count = nt; megas.count = nm;
  g.add(flags, poles, towels, megas);

  // 観客席の一番前の手すりと横断幕
  const railMat = lambert('#c9ced6');
  // 一番前の壁（看板の後ろ、観客席の段の下）
  at(new THREE.Mesh(new THREE.PlaneGeometry(A.sideWall * 2, A.standBase + 0.5), lambert('#2a3038')), 0, A.standFront - 0.05, (A.standBase + 0.5) / 2);
  at(box(A.sideWall * 2, 0.06, 0.06, railMat), 0, A.standFront - 0.2, A.standBase + 1.0);
  banners.forEach((text, i) => {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.05), new THREE.MeshLambertMaterial({ map: bannerTexture(text, A.banner, A.bannerInk) }));
    at(b, (i - 1) * 6.5, A.standFront - 0.25, A.standBase + 0.45);
  });

  // ---------- 審判台と主審、線審、記録席、両チームのベンチ ----------
  const metal = lambert('#9aa1a9');
  const official = new People(12);
  const white = new THREE.Color('#f4f4f4'), navy = new THREE.Color('#1f2a44');
  // 審判台（奥の支柱の外）と主審
  const stand = new THREE.Group();
  for (const [dx, dy] of [[-0.35, -0.3], [0.35, -0.3], [-0.35, 0.3], [0.35, 0.3]]) {
    const leg = box(0.05, 0.05, 1.5, metal); leg.position.set(dx, 0.75, -dy); stand.add(leg);
  }
  const deck = box(0.8, 0.7, 0.06, lambert('#5d636b')); deck.position.set(0, 1.5, 0); stand.add(deck);
  stand.traverse(o => { o.castShadow = true; });
  at(stand, 0, 5.9, 0);
  official.add(0, 5.9, 1.53, navy, skins[0], 0.6);
  // 線審（対角の2か所。旗を持つ）
  for (const [x, y] of [[-9.9, 5.4], [9.9, -5.4]]) {
    official.add(x, y, 0, white, skins[1], 0.75);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.22), new THREE.MeshLambertMaterial({ color: '#e0453a', side: THREE.DoubleSide }));
    at(f, x + 0.25, y, 0.95);
  }
  // 記録席（奥、審判台の横）
  const table = box(2.4, 0.6, 0.72, lambert('#e9ecef'));
  table.castShadow = true;
  at(table, 3.2, 6.9, 0.36);
  official.add(2.6, 7.35, 0.45, navy, skins[2], 0.5);
  official.add(3.8, 7.35, 0.45, navy, skins[3], 0.5);
  // 両チームのベンチ：控えの選手（チームの色）と監督（黒い服）
  const benchMat = lambert('#6b7480');
  for (const [cx, col] of [[-7.2, '#d23b3b'], [7.2, '#2f63c9']] as [number, string][]) {
    const bench = box(3.6, 0.45, 0.42, benchMat);
    bench.castShadow = true;
    at(bench, cx, 7.3, 0.21);
    for (let i = 0; i < 5; i++) official.add(cx - 1.4 + i * 0.7, 7.3, 0.42, new THREE.Color(col), skins[(i + 1) % 4], 0.5);
    official.add(cx + Math.sign(cx) * 2.4, 7.0, 0, new THREE.Color('#202020'), skins[0], 0.8);
  }
  official.done(g);

  // ---------- 光：白く明るい照明（上から。影は短い） ----------
  const hemi = new THREE.HemisphereLight('#ffffff', '#4a5060', A.hemi);
  const top = new THREE.DirectionalLight('#ffffff', A.top);
  top.position.copy(v3(-3, 6, 20));
  top.target.position.copy(v3(0, 0, 0));

  const rollBounds: RollBounds = {
    xMin: -A.sideWall, xMax: A.sideWall, yMin: -12, yMax: A.boardY - 0.1,
    obstacles: [
      { x0: -9.0, x1: -5.4, y0: 7.05, y1: 7.55 }, { x0: 5.4, x1: 9.0, y0: 7.05, y1: 7.55 },
      { x0: 2.0, x1: 4.4, y0: 6.6, y1: 7.2 }, { x0: -0.4, x1: 0.4, y0: 5.6, y1: 6.2 },
    ],
  };
  return { boardPos: [12.2, A.standFront - 0.4, 2.15], lights: [hemi, top], rollBounds };
}
