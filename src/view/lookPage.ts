// 選手の見た目の見本ページ（look.html。確認用）。部品ごとに、その部品だけを変えた人形を並べる。
// 描画は1つの WebGL で、1体ずつ撮って2Dのキャンバスに写す（WebGL を何個も作らないため）。

import * as THREE from 'three';
import { HAIR_NAMES, randomLook, type Look } from '../sim/look';
import { Rng } from '../sim/rng';
import { makeTeam } from '../sim/sample';
import { simulateRally } from '../sim/rally';
import type { Gender } from '../sim/types';
import { FigureB } from './figureB';
import { Motion } from './motion';
import { Playback, type PlayerFrame } from './playback';

const W = 120, H = 170, DPR = 2;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
renderer.setPixelRatio(DPR);
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight('#ffffff', '#556070', 1.6));
const sun = new THREE.DirectionalLight('#ffffff', 1.4);
sun.position.set(8, 14, 6);
scene.add(sun);
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 50);

// 立っている選手の1コマ（ラリーの始まり）を、人形を置く型にする
const teams = { A: makeTeam(1, 'A', 'male', 55), B: makeTeam(2, 'B', 'male', 55) };
const rec = simulateRally({ gender: 'male', teams, serving: 'B', seed: 3 });
const fr = new Playback(rec).frame(0);
const base: PlayerFrame = fr.players.find(p => p.team === 'A' && p.role === 'OH')!;

/** 1体を撮って2Dのキャンバスにする。head なら頭だけを正面から（顔のアイコン） */
function shot(look: Look, gender: Gender, o: { head?: boolean; height?: number; w?: number; h?: number } = {}): HTMLCanvasElement {
  const w = o.w ?? W, h = o.h ?? H;
  const pl = { ...base, id: 'look-sample', height: o.height ?? 1.8, number: 4 };
  const fig = new FigureB(pl, gender, look);
  const ms = new Motion(pl).update(pl, 0, fr);
  fig.update(pl, ms, fr);
  fig.root.position.set(0, 0, 0);
  // 少し横向き（試合の中継の角度に近く、髪型の後ろも見える）
  fig.root.rotation.set(0, o.head ? 0 : -0.95, 0);
  const head = (fig as unknown as { head: THREE.Object3D }).head;
  head.rotation.set(0, 0, 0);
  scene.add(fig.root);
  fig.root.updateMatrixWorld(true);
  if (o.head) {
    const p = head.getWorldPosition(new THREE.Vector3());
    const r = pl.height * 0.88 * 0.17 * 1.55;
    cam.left = -r; cam.right = r; cam.top = r * 1.05; cam.bottom = -r * 0.95;
    cam.position.set(p.x + 5, p.y, p.z);
    cam.lookAt(p);
  } else {
    const top = pl.height * 0.88 * 1.08, half = top / 2 + 0.05;
    const aspect = w / h;
    cam.left = -half * aspect; cam.right = half * aspect; cam.top = half; cam.bottom = -half;
    cam.position.set(6, top / 2 + 0.6, 0);
    cam.lookAt(0, top / 2, 0);
  }
  cam.updateProjectionMatrix();
  renderer.setSize(w, h);
  renderer.render(scene, cam);
  scene.remove(fig.root);
  const c = document.createElement('canvas');
  c.width = w * DPR; c.height = h * DPR;
  c.style.width = `${w}px`; c.style.height = `${h}px`;
  c.getContext('2d')!.drawImage(renderer.domElement, 0, 0);
  return c;
}

const plain: Look = { build: 1, skin: 1, hair: 1, hairColor: 0, eyes: 0, brows: 0, headband: 0, wrist: 0, socks: 0, knee: 0, shoes: 0, glasses: 0, tape: false };

function section(title: string, note: string, items: { label: string; canvas: HTMLCanvasElement }[], cls = '') {
  const out = document.getElementById('out')!;
  const h = document.createElement('h2');
  h.textContent = title;
  out.appendChild(h);
  if (note) {
    const p = document.createElement('p');
    p.className = 'note';
    p.textContent = note;
    out.appendChild(p);
  }
  const row = document.createElement('div');
  row.className = `row ${cls}`;
  for (const it of items) {
    const d = document.createElement('div');
    d.className = 'it';
    d.appendChild(it.canvas);
    const s = document.createElement('span');
    s.textContent = it.label;
    d.appendChild(s);
    row.appendChild(d);
  }
  out.appendChild(row);
}

const vary = <K extends keyof Look>(k: K, names: string[], gender: Gender = 'male', extra: Partial<Look> = {}) =>
  names.map((label, i) => ({ label, canvas: shot({ ...plain, ...extra, [k]: k === 'tape' ? i === 1 : i } as Look, gender) }));

section('1. 体格（3種）', '体の横幅を変えます。身長による大きさの差は今のまま（ここでは同じ身長）。', vary('build', ['細め', '普通', 'がっしり']));
section('2. 肌の色（4種）', '', vary('skin', ['明るめ', '普通', 'やや濃い', '日焼け']));
section('3. 髪型・男子（6種）', '', vary('hair', HAIR_NAMES.male));
section('3. 髪型・女子（6種）', '', vary('hair', HAIR_NAMES.female, 'female'));
section('4. 髪の色（3種）', '', vary('hairColor', ['黒', 'こげ茶', '茶'], 'male', { hair: 3 }));
section('5. 目（4種）', '', [0, 1, 2, 3].map(i => ({ label: ['点', 'たれ目', 'つり目', '細目'][i], canvas: shot({ ...plain, eyes: i }, 'male', { head: true, w: 110, h: 110 }) })));
section('5. 眉（3種）', '', [0, 1, 2].map(i => ({ label: ['なし', '細い', '太い'][i], canvas: shot({ ...plain, brows: i }, 'male', { head: true, w: 110, h: 110 }) })));
section('6. ヘアバンド', '', vary('headband', ['なし', '白', '黒', 'チームの色']));
section('7. リストバンド・アームスリーブ（手の根元の輪）', '', vary('wrist', ['なし', '白', '黒', 'チームの色']));
section('7. 指のテーピング（浮いた手に白い線）', '', vary('tape', ['なし', 'あり']));
section('7. 靴下（靴の上の帯）', '', vary('socks', ['白', '黒', 'チームの色']));
section('7. 膝のサポーター（靴の少し上に浮いた帯）', '見本で判断していただくもの。', vary('knee', ['なし', '黒', '白']));
section('8. シューズの色（底は白）', '', vary('shoes', ['白', '黒', '赤', '青', '蛍光イエロー', 'オレンジ']));
section('9. メガネ', '', vary('glasses', ['なし', 'スポーツメガネ', 'ふつうのメガネ']));
section('9. メガネ（顔）', '', [0, 1, 2].map(i => ({ label: ['なし', 'スポーツメガネ', 'ふつうのメガネ'][i], canvas: shot({ ...plain, glasses: i }, 'male', { head: true, w: 110, h: 110 }) })));

// ランダムに決めた例（出やすさは LOOK_WEIGHTS のとおり）
for (const gender of ['male', 'female'] as Gender[]) {
  const rng = new Rng(gender === 'male' ? 11 : 22);
  const looks = Array.from({ length: 12 }, () => randomLook(rng));
  section(`ランダムな例・${gender === 'male' ? '男子' : '女子'}（12人）`, '身長は 1.70〜1.95m でばらつかせています。',
    looks.map((l, i) => ({ label: `${i + 1}`, canvas: shot(l, gender, { height: 1.7 + ((i * 7) % 6) * 0.05 }) })));
  section(`顔のアイコン・${gender === 'male' ? '男子' : '女子'}（上と同じ12人）`, '一覧の名前の前に小さく出すもの。',
    looks.map((l, i) => ({ label: `${i + 1}`, canvas: shot(l, gender, { head: true, w: 56, h: 56 }) })), 'icons');
}
