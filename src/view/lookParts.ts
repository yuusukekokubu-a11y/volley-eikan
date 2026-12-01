// 選手の見た目の部品（3D）。頭（髪型・顔・ヘアバンド・メガネ）、手（リストバンド・テーピング）、靴（色・靴下・膝のサポーター）。
// 人形（figureB.ts）と、顔のアイコン（頭だけを正面から撮る）で同じものを使う。
// 頭の向き：+x が顔の前、+y が上、±z が左右。大きさは頭の半径 hr に対する割合で作る。

import * as THREE from 'three';
import type { Look } from '../sim/look';
import type { Gender } from '../sim/types';

/** 部品の色（見た目の調整はここ） */
export const LOOK_COLORS = {
  skin: ['#f6d6b8', '#f1c7a1', '#dcab83', '#c38a60'],
  hair: ['#1d1816', '#3d2a20', '#6e4630'],
  /** 白・黒（3番目はチームの色） */
  white: '#f7f7f7', black: '#232323',
  shoes: ['#f6f6f6', '#2a2a2a', '#d63a30', '#2f63c9', '#d9ef3a', '#f08a2c'],
  sole: '#ffffff',
  eye: '#1b1b1b',
  glassFrame: '#2b2b2b', sportLens: '#3b4a66',
  tape: '#ffffff',
};
/** 体格ごとの体の横幅の倍率（細め・普通・がっしり） */
export const BUILD_WIDTH = [0.9, 1, 1.12];

const mats = new Map<string, THREE.MeshLambertMaterial>();
/** 同じ色の材質は使い回す */
export function mat(color: string): THREE.MeshLambertMaterial {
  let m = mats.get(color);
  if (!m) mats.set(color, (m = new THREE.MeshLambertMaterial({ color })));
  return m;
}
const basic = new Map<string, THREE.MeshBasicMaterial>();
function flat(color: string): THREE.MeshBasicMaterial {
  let m = basic.get(color);
  if (!m) basic.set(color, (m = new THREE.MeshBasicMaterial({ color })));
  return m;
}

function sphere(r: number, m: THREE.Material, seg = 16): THREE.Mesh {
  return new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.round(seg * 0.75)), m);
}
function ell(r: [number, number, number], m: THREE.Material, seg = 14): THREE.Mesh {
  const s = sphere(1, m, seg);
  s.scale.set(r[0], r[1], r[2]);
  return s;
}
/** 頭にかぶせる髪の帽子（球の上側の一部。tilt で後ろへ傾け、前髪の上がり方を決める） */
function cap(hr: number, k: number, theta: number, tilt: number, m: THREE.Material): THREE.Mesh {
  const c = new THREE.Mesh(new THREE.SphereGeometry(hr * k, 22, 16, 0, Math.PI * 2, 0, Math.PI * theta), m);
  c.rotation.z = tilt;
  return c;
}
/** 3つ目の色（チームの色）か白・黒 */
function band(i: number, team: string): string {
  return i === 1 ? LOOK_COLORS.white : i === 2 ? LOOK_COLORS.black : team;
}

/** 頭（顔・髪・眉・ヘアバンド・メガネ） */
export function buildHead(look: Look, gender: Gender, hr: number, team: string): THREE.Group {
  const g = new THREE.Group();
  const skin = mat(LOOK_COLORS.skin[look.skin] ?? LOOK_COLORS.skin[1]);
  const hairM = mat(LOOK_COLORS.hair[look.hairColor] ?? LOOK_COLORS.hair[0]);
  g.add(sphere(hr, skin, 22));

  // ---------- 髪型 ----------
  /** 頭の大きさに対する割合で作る、だ円体の髪の束 */
  const eh = (r: [number, number, number]) => ell([r[0] * hr, r[1] * hr, r[2] * hr], hairM);
  const add = (m: THREE.Object3D, x = 0, y = 0, z = 0) => { m.position.set(x * hr, y * hr, z * hr); g.add(m); return m; };
  if (gender === 'male') {
    switch (look.hair) {
      case 0: add(cap(hr, 1.015, 0.47, 0.42, hairM)); break; // 坊主：頭に沿った薄い髪
      case 1: add(cap(hr, 1.05, 0.42, 0.35, hairM)); break; // 短髪（今の髪）
      case 2: { // スポーツ刈り：上が平ら
        add(cap(hr, 1.04, 0.45, 0.38, hairM));
        add(new THREE.Mesh(new THREE.CylinderGeometry(hr * 0.62, hr * 0.7, hr * 0.22, 20), hairM), -0.08, 0.86, 0);
        break;
      }
      case 3: { // 前髪あり：前に下りた前髪
        add(cap(hr, 1.06, 0.46, 0.12, hairM));
        add(eh([0.22, 0.2, 0.62]), 0.8, 0.5, 0).rotation.z = -0.5;
        break;
      }
      case 4: { // センター分け：前の左右に髪の束
        add(cap(hr, 1.06, 0.44, 0.3, hairM));
        for (const s of [1, -1]) add(eh([0.2, 0.32, 0.32]), 0.74, 0.5, s * 0.36).rotation.x = s * 0.5;
        break;
      }
      default: { // ツンツン：とがった髪
        add(cap(hr, 1.05, 0.42, 0.35, hairM));
        const cone = new THREE.ConeGeometry(hr * 0.17, hr * 0.45, 8);
        for (const [x, y, z, rz, rx] of [[0.2, 1.0, 0, -0.4, 0], [-0.25, 1.0, 0.0, 0.3, 0], [0, 0.95, 0.4, 0, -0.5], [0, 0.95, -0.4, 0, 0.5], [0.45, 0.85, 0.25, -0.7, -0.3], [0.45, 0.85, -0.25, -0.7, 0.3], [-0.55, 0.8, 0, 0.8, 0]]) {
          const c = add(new THREE.Mesh(cone, hairM), x, y, z);
          c.rotation.set(rx, 0, rz);
        }
      }
    }
  } else {
    switch (look.hair) {
      case 0: { // ショート：後ろと横を覆い、耳の横まで下りる
        add(cap(hr, 1.07, 0.56, 0.45, hairM));
        add(eh([0.55, 0.6, 0.9]), -0.35, 0.05, 0);
        for (const sd of [1, -1]) add(eh([0.32, 0.42, 0.16]), 0.15, -0.05, sd * 0.92);
        break;
      }
      case 1: { // ボブ：あごの高さまでの丸い髪
        add(cap(hr, 1.1, 0.6, 0.35, hairM));
        add(eh([0.75, 0.6, 1.12]), -0.2, -0.3, 0);
        for (const sd of [1, -1]) add(eh([0.45, 0.55, 0.2]), 0.3, -0.3, sd * 0.98);
        add(eh([0.2, 0.22, 0.7]), 0.82, 0.45, 0).rotation.z = -0.4;
        break;
      }
      case 2: { // ポニーテール：後ろの高い位置で結ぶ
        add(cap(hr, 1.06, 0.48, 0.4, hairM));
        add(eh([0.42, 0.22, 0.24]), -1.05, 0.3, 0).rotation.z = 0.9;
        add(eh([0.18, 0.5, 0.2]), -1.25, -0.1, 0);
        break;
      }
      case 3: { // お団子：頭の上の後ろ
        add(cap(hr, 1.06, 0.48, 0.4, hairM));
        add(sphere(hr * 0.36, hairM), -0.55, 0.95, 0);
        break;
      }
      case 4: { // 一つ結び（低め）：首の後ろで結ぶ
        add(cap(hr, 1.07, 0.55, 0.45, hairM));
        add(eh([0.22, 0.4, 0.22]), -1.05, -0.55, 0);
        break;
      }
      default: { // 前髪ぱっつん：おでこでまっすぐ切りそろえた前髪
        add(cap(hr, 1.08, 0.56, 0.2, hairM));
        add(new THREE.Mesh(new THREE.BoxGeometry(hr * 0.3, hr * 0.32, hr * 1.4), hairM), 0.84, 0.52, 0).rotation.z = -0.35;
        add(eh([0.55, 0.55, 0.95]), -0.35, 0.0, 0);
      }
    }
  }

  // ---------- 目と眉 ----------
  const eyeM = flat(LOOK_COLORS.eye);
  const eyeGeo = new THREE.SphereGeometry(hr * 0.12, 10, 8);
  for (const side of [1, -1]) {
    const eye = new THREE.Mesh(eyeGeo, eyeM);
    eye.position.set(hr * 0.9, hr * 0.08, side * hr * 0.33);
    if (look.eyes === 0) eye.scale.set(0.6, 1.2, 1);           // 点
    else if (look.eyes === 1) { eye.scale.set(0.6, 0.8, 1.35); eye.rotation.x = side * 0.45; }  // たれ目
    else if (look.eyes === 2) { eye.scale.set(0.6, 0.8, 1.35); eye.rotation.x = -side * 0.45; } // つり目
    else eye.scale.set(0.5, 0.32, 1.4);                         // 細目
    g.add(eye);
    if (look.brows) {
      const t = look.brows === 2 ? 0.075 : 0.04;
      const brow = new THREE.Mesh(new THREE.BoxGeometry(hr * 0.05, hr * t, hr * 0.3), mat(LOOK_COLORS.hair[look.hairColor] ?? LOOK_COLORS.hair[0]));
      brow.position.set(hr * 0.93, hr * 0.33, side * hr * 0.34);
      brow.rotation.y = -0.15;
      g.add(brow);
    }
  }

  // ---------- ヘアバンド：おでこの上を一周 ----------
  if (look.headband) {
    const hb = new THREE.Mesh(new THREE.TorusGeometry(hr * 0.98, hr * 0.07, 8, 32), mat(band(look.headband, team)));
    hb.rotation.set(Math.PI / 2, 0.35, 0);
    hb.position.y = hr * 0.38;
    g.add(hb);
  }

  // ---------- メガネ ----------
  if (look.glasses === 1) {
    // スポーツメガネ：目の前を横切る1枚のレンズ
    const lens = new THREE.Mesh(new THREE.BoxGeometry(hr * 0.06, hr * 0.26, hr * 1.0), new THREE.MeshLambertMaterial({ color: LOOK_COLORS.sportLens, transparent: true, opacity: 0.75 }));
    lens.position.set(hr * 0.98, hr * 0.1, 0);
    g.add(lens);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(hr * 1.0, hr * 0.03, 6, 32), mat(LOOK_COLORS.glassFrame));
    strap.rotation.x = Math.PI / 2;
    strap.position.y = hr * 0.1;
    g.add(strap);
  } else if (look.glasses === 2) {
    // ふつうのメガネ：丸いふち2つと鼻の上の橋
    const rim = new THREE.TorusGeometry(hr * 0.2, hr * 0.03, 6, 20);
    for (const side of [1, -1]) {
      const r = new THREE.Mesh(rim, mat(LOOK_COLORS.glassFrame));
      r.rotation.y = Math.PI / 2;
      r.position.set(hr * 1.0, hr * 0.08, side * hr * 0.33);
      g.add(r);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(hr * 0.03, hr * 0.03, hr * 0.26), mat(LOOK_COLORS.glassFrame));
    bridge.position.set(hr * 1.02, hr * 0.12, 0);
    g.add(bridge);
  }
  return g;
}

/** 手の飾り：リストバンド（手の根元の輪）とテーピング（白い線）。hand は半径 handR の球 */
export function decorateHand(hand: THREE.Mesh, look: Look, handR: number, team: string) {
  if (look.wrist) {
    const w = new THREE.Mesh(new THREE.TorusGeometry(handR * 0.95, handR * 0.22, 8, 20), mat(band(look.wrist, team)));
    w.position.y = handR * 0.55;
    w.rotation.x = Math.PI / 2;
    hand.add(w);
  }
  if (look.tape) {
    const tg = new THREE.TorusGeometry(handR * 0.93, handR * 0.1, 6, 18);
    for (const [y, z] of [[-0.3, 0.25], [-0.45, -0.2]]) {
      const t = new THREE.Mesh(tg, mat(LOOK_COLORS.tape));
      t.position.set(0, y * handR, z * handR);
      t.rotation.x = Math.PI / 2;
      hand.add(t);
    }
  }
}

/**
 * 靴の飾り：靴の色・白い底・靴下（靴の上の帯）・膝のサポーター（靴の少し上に浮いた帯）。
 * 靴は単位球を (sx, sy, sz) に伸ばしただ円体なので、子は単位球の大きさで置く
 */
export function decorateShoe(shoe: THREE.Mesh, look: Look, team: string) {
  shoe.material = mat(LOOK_COLORS.shoes[look.shoes] ?? LOOK_COLORS.shoes[0]);
  const sole = ell([1.02, 0.35, 1.02], mat(LOOK_COLORS.sole), 12);
  sole.position.y = -0.7;
  shoe.add(sole);
  const sockC = look.socks === 1 ? LOOK_COLORS.black : look.socks === 2 ? team : LOOK_COLORS.white;
  const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 1.4, 14), mat(sockC));
  sock.position.set(-0.25, 1.4, 0);
  shoe.add(sock);
  if (look.knee) {
    const knee = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.5, 14), mat(look.knee === 1 ? LOOK_COLORS.black : LOOK_COLORS.white));
    knee.position.set(-0.2, 4.6, 0);
    shoe.add(knee);
  }
}
