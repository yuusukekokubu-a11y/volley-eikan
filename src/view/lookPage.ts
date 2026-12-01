// 選手の見た目の見本ページ（look.html。確認用）。部品ごとに、その部品だけを変えた人形を並べる。
// 描画は1つの WebGL で、1体ずつ撮って2Dのキャンバスに写す（WebGL を何個も作らないため）。

import * as THREE from 'three';
import { LOOK_PARTS, makeLook, partsOf, type Look, type LookKey } from '../sim/look';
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

/** 見本の基本の見た目：どの種類も1つ目の部品（その種類を変える段で、その部品だけを変える） */
const plain: Look = {};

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

// 部品の一覧（LOOK_PARTS）から段を作る：部品を一覧に足すと、ここにも自動で並ぶ
const TITLES: Record<LookKey, string> = {
  build: '体格', skin: '肌の色', hair: '髪型', hairColor: '髪の色', eyes: '目', brows: '眉', headband: 'ヘアバンド',
  wrist: 'リストバンド・アームスリーブ（手の根元の輪）', tape: '指のテーピング（浮いた手に白い線）', socks: '靴下（靴の上の帯）',
  knee: '膝のサポーター（靴の少し上に浮いた帯）', shoes: 'シューズの色（底は白）', glasses: 'メガネ',
};
const FACE: LookKey[] = ['eyes', 'brows'];
const KEYS: LookKey[] = ['build', 'skin', 'hair', 'hairColor', 'eyes', 'brows', 'headband', 'wrist', 'tape', 'socks', 'knee', 'shoes', 'glasses'];
for (const k of KEYS) {
  for (const gender of (k === 'hair' ? ['male', 'female'] : ['male']) as Gender[]) {
    const list = partsOf(k, gender);
    const head = FACE.includes(k);
    const base: Look = k === 'hairColor' ? { hair: 'bangs' } : {};
    section(`${TITLES[k]}${k === 'hair' ? (gender === 'male' ? '・男子' : '・女子') : ''}（${list.length}種）`, '',
      list.map(x => ({ label: `${x.name}${x.since > 1 ? `（版${x.since}）` : ''}`, canvas: shot({ ...plain, ...base, [k]: x.id }, gender, head ? { head: true, w: 110, h: 110 } : {}) })));
    if (k === 'glasses') section('メガネ（顔）', '', list.map(x => ({ label: x.name, canvas: shot({ ...plain, glasses: x.id }, gender, { head: true, w: 110, h: 110 }) })));
  }
}
void LOOK_PARTS;

// ランダムに決めた例（出やすさは LOOK_PARTS の重みのとおり）
for (const gender of ['male', 'female'] as Gender[]) {
  const looks = Array.from({ length: 12 }, (_, i) => makeLook(`sample-${gender}-${i}`, gender));
  section(`ランダムな例・${gender === 'male' ? '男子' : '女子'}（12人）`, '身長は 1.70〜1.95m でばらつかせています。',
    looks.map((l, i) => ({ label: `${i + 1}`, canvas: shot(l, gender, { height: 1.7 + ((i * 7) % 6) * 0.05 }) })));
  section(`顔のアイコン・${gender === 'male' ? '男子' : '女子'}（上と同じ12人）`, '一覧の名前の前に小さく出すもの。',
    looks.map((l, i) => ({ label: `${i + 1}`, canvas: shot(l, gender, { head: true, w: 56, h: 56 }) })), 'icons');
}
