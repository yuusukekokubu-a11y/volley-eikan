// 顔のアイコン：試合と同じ3Dの頭（lookParts.ts）を正面から撮った画像。一覧の名前の前と、選手の詳細に出す。
// 同じ見た目・同じ色は一度だけ撮って使い回す（画像は data URL）。描画は1つの WebGL で行う。

import * as THREE from 'three';
import { lookOf, type Look } from '../sim/look';
import type { Gender, Player, Role, TeamId } from '../sim/types';
import { TEAM_COLOR } from './common';
import { buildHead, mat } from './lookParts';

/** 撮る大きさ（ピクセル。表示は CSS で小さくする） */
const SIZE = 96;
let renderer: THREE.WebGLRenderer | null = null;
const scene = new THREE.Scene();
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
const cache = new Map<string, string>();

function setup(): THREE.WebGLRenderer | null {
  if (renderer) return renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch {
    return null;
  }
  renderer.setPixelRatio(1);
  renderer.setSize(SIZE, SIZE);
  scene.add(new THREE.HemisphereLight('#ffffff', '#556070', 1.6));
  const sun = new THREE.DirectionalLight('#ffffff', 1.3);
  sun.position.set(8, 10, 4);
  scene.add(sun);
  return renderer;
}

/** 見た目と服の色から、顔のアイコンの画像（data URL）。描けない環境では空文字 */
export function faceIconUrl(look: Look, gender: Gender, shirt: string): string {
  const key = `${gender}|${shirt}|${JSON.stringify(look)}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const r = setup();
  if (!r) { cache.set(key, ''); return ''; }
  const hr = 1;
  const g = new THREE.Group();
  g.add(buildHead(look, gender, hr, shirt));
  // 肩（服の色）を少しだけ見せる
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), mat(shirt));
  body.scale.set(1.0, 1.2, 1.3);
  body.position.set(0, -1.9, 0);
  g.add(body);
  scene.add(g);
  cam.left = -1.45; cam.right = 1.45; cam.top = 1.55; cam.bottom = -1.35;
  cam.position.set(6, 0.1, 0);
  cam.lookAt(0, 0.1, 0);
  cam.updateProjectionMatrix();
  r.render(scene, cam);
  const url = r.domElement.toDataURL('image/png');
  scene.remove(g);
  cache.set(key, url);
  return url;
}

/** 選手の顔のアイコン（チームの色。リベロはリベロの色） */
export function playerFace(p: Player, gender: Gender, team: TeamId = 'A', role?: Role): string {
  // 見た目を持っていない選手（試合だけを確かめるページの見本の選手など）は、3D と同じく ID から決める
  const look = p.look ?? lookOf(p, gender);
  const shirt = TEAM_COLOR[team][role === 'L' ? 'libero' : 'main'];
  return faceIconUrl(look, gender, shirt);
}
