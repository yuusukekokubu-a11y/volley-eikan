// コートの面と線（描画だけ）。自校の体育館は板に塗った線（かすれ・すり減り・コートの中のつや）、
// 大会の会場はコートの床材（細かいざらつき）とくっきりした線。ネットもここで作る。
// 座標は試合の座標（x：-9〜9、y：-4.5〜4.5）。

import * as THREE from 'three';
import { canvasTexture, v3 } from './figure';

/** 絵の細かさ（1m あたりのピクセル）と、絵にする範囲（コートのまわりも少し入れる） */
const PX = 80;
const AREA = { w: 19.6, h: 10.6 };
/** 見た目の調整はここ */
export const COURT_LOOK = {
  line: 0.05,
  school: { line: 'rgba(252,252,248,1)', wear: 0.28, gloss: 0.07, scuffs: 70 },
  arena: { court: '#d9874a', free: '#2f6f8f', line: '#ffffff', grain: 0.07 },
};

/** 決まった乱数（毎回同じ絵になるように） */
function rand(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** コートの線を描く（ctx は AREA の大きさ、原点は左上） */
function drawLines(c: CanvasRenderingContext2D, color: string) {
  const X = (x: number) => (x + AREA.w / 2) * PX, Y = (y: number) => (y + AREA.h / 2) * PX;
  // 遠くから見ても線が消えないように、絵の上では少し太めに描く
  const lw = Math.max(5, COURT_LOOK.line * PX * 1.2);
  c.fillStyle = color;
  const hLine = (y: number) => c.fillRect(X(-9) - lw / 2, Y(y) - lw / 2, 18 * PX + lw, lw);
  const vLine = (x: number) => c.fillRect(X(x) - lw / 2, Y(-4.5) - lw / 2, lw, 9 * PX + lw);
  hLine(-4.5); hLine(4.5);
  for (const x of [-9, -3, 0, 3, 9]) vLine(x);
}

/** 自校の体育館：板の床の上に重ねる絵（線・線のかすれ・コートの中のつや・靴のこすれた跡）。透明な部分は床が見える */
export function schoolCourtOverlay(): THREE.Mesh {
  const L = COURT_LOOK.school;
  const W = Math.round(AREA.w * PX), H = Math.round(AREA.h * PX);
  const tex = canvasTexture(W, H, c => {
    const X = (x: number) => (x + AREA.w / 2) * PX, Y = (y: number) => (y + AREA.h / 2) * PX;
    const r = rand(11);
    // コートの中：よく磨かれてつやがある（少し明るく、まわりへぼかす）
    const g = c.createLinearGradient(0, Y(-4.5), 0, Y(4.5));
    g.addColorStop(0, `rgba(255,248,232,${L.gloss * 0.6})`);
    g.addColorStop(0.5, `rgba(255,248,232,${L.gloss})`);
    g.addColorStop(1, `rgba(255,248,232,${L.gloss * 0.6})`);
    c.fillStyle = g;
    c.fillRect(X(-9), Y(-4.5), 18 * PX, 9 * PX);
    // すり減った跡：よく踏むところ（ネット前・サーブレシーブの位置）は、少し白っぽく、つやが落ちる
    for (const [x, y, rx, ry] of [[-1.5, 0, 1.6, 3.8], [1.5, 0, 1.6, 3.8], [-6.5, 0, 2.2, 3.5], [6.5, 0, 2.2, 3.5]] as const) {
      const rg = c.createRadialGradient(X(x), Y(y), 0, X(x), Y(y), rx * PX);
      rg.addColorStop(0, 'rgba(235,215,185,0.16)');
      rg.addColorStop(1, 'rgba(235,215,185,0)');
      c.save(); c.translate(X(x), Y(y)); c.scale(1, ry / rx); c.translate(-X(x), -Y(y));
      c.fillStyle = rg; c.fillRect(X(x) - rx * PX, Y(y) - rx * PX, rx * 2 * PX, rx * 2 * PX);
      c.restore();
    }
    // 靴のこすれた跡（黒っぽい短いすじ。踏み込む向きにそろわない）
    c.lineCap = 'round';
    for (let i = 0; i < L.scuffs; i++) {
      const x = -8.5 + r() * 17, y = -4.2 + r() * 8.4, a = r() * Math.PI, len = 6 + r() * 16;
      c.strokeStyle = `rgba(60,40,25,${0.04 + r() * 0.06})`;
      c.lineWidth = 1 + r() * 2.5;
      c.beginPath();
      c.moveTo(X(x), Y(y));
      c.quadraticCurveTo(X(x) + Math.cos(a) * len * 0.5 + 3, Y(y) + Math.sin(a) * len * 0.5, X(x) + Math.cos(a) * len, Y(y) + Math.sin(a) * len);
      c.stroke();
    }
    // 線：塗った線は、ところどころかすれている
    drawLines(c, L.line);
    c.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 900; i++) {
      const onH = r() < 0.55;
      const x = onH ? -9 + r() * 18 : [-9, -3, 0, 3, 9][Math.floor(r() * 5)];
      const y = onH ? (r() < 0.5 ? -4.5 : 4.5) : -4.5 + r() * 9;
      c.fillStyle = `rgba(0,0,0,${L.wear * (0.3 + r() * 0.7)})`;
      c.beginPath();
      c.ellipse(X(x), Y(y), 1 + r() * 4, 1 + r() * 2.5, r() * 3, 0, Math.PI * 2);
      c.fill();
    }
    c.globalCompositeOperation = 'source-over';
  });
  tex.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(AREA.w, AREA.h), new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.copy(v3(0, 0, 0.003));
  m.receiveShadow = true;
  return m;
}

/** 大会の会場：コートの床材（細かいざらつき）と、くっきりした線を1枚の絵に */
export function arenaCourt(): THREE.Mesh {
  const A = COURT_LOOK.arena;
  const W = Math.round(AREA.w * PX), H = Math.round(AREA.h * PX);
  const tex = canvasTexture(W, H, c => {
    const X = (x: number) => (x + AREA.w / 2) * PX, Y = (y: number) => (y + AREA.h / 2) * PX;
    c.fillStyle = A.free;
    c.fillRect(0, 0, W, H);
    c.fillStyle = A.court;
    c.fillRect(X(-9), Y(-4.5), 18 * PX, 9 * PX);
    // ざらつき：小さな明るい点と暗い点
    const img = c.getImageData(0, 0, W, H);
    const r = rand(5);
    for (let i = 0; i < img.data.length; i += 4) {
      const d = (r() - 0.5) * 255 * A.grain;
      img.data[i] += d; img.data[i + 1] += d; img.data[i + 2] += d;
    }
    c.putImageData(img, 0, 0);
    drawLines(c, A.line);
  });
  tex.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(AREA.w, AREA.h), new THREE.MeshLambertMaterial({ map: tex }));
  m.rotation.x = -Math.PI / 2;
  m.position.copy(v3(0, 0, -0.004));
  m.receiveShadow = true;
  return m;
}

/** ネットの網：10cm の目の黒い網（透けて見える） */
function netMeshTexture(): THREE.CanvasTexture {
  const t = canvasTexture(1024, 96, c => {
    // 網の目の奥がうっすら暗く見える（遠くからでも網があると分かるように）
    c.fillStyle = 'rgba(20,20,20,0.14)';
    c.fillRect(0, 0, 1024, 96);
    c.strokeStyle = 'rgba(20,20,20,0.95)';
    c.lineWidth = 1.8;
    const step = 1024 / 100; // 10m に 100 目
    for (let x = 0; x <= 1024; x += step) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 96); c.stroke(); }
    for (let y = 0; y <= 96; y += step) { c.beginPath(); c.moveTo(0, y); c.lineTo(1024, y); c.stroke(); }
  });
  t.anisotropy = 4;
  return t;
}

/** ネット一式：網・上の白い帯・下の帯・両端の白い帯・アンテナ（赤白の棒）・支柱とワイヤー。top はネットの上の高さ */
export function buildNet(top: number): THREE.Group {
  const g = new THREE.Group();
  const at = (o: THREE.Object3D, x: number, y: number, z: number) => { o.position.copy(v3(x, y, z)); g.add(o); return o; };
  const width = 9.5;
  const white = new THREE.MeshLambertMaterial({ color: '#f6f6f2' });
  const net = new THREE.Mesh(new THREE.PlaneGeometry(width, 1), new THREE.MeshBasicMaterial({ map: netMeshTexture(), transparent: true, side: THREE.DoubleSide, depthWrite: false }));
  net.rotation.y = Math.PI / 2;
  at(net, 0, 0, top - 0.5);
  // 上の白い帯（7cm）と下の帯（5cm）
  const band = (h: number, z: number) => { const b = new THREE.Mesh(new THREE.BoxGeometry(0.02, h, width), white); at(b, 0, 0, z); b.castShadow = true; };
  band(0.07, top - 0.035);
  band(0.05, top - 1 + 0.025);
  // 両端の白い帯（サイドバンド）
  for (const y of [-4.5, 4.5]) at(new THREE.Mesh(new THREE.BoxGeometry(0.02, 1, 0.05), white), 0, y, top - 0.5);
  // アンテナ：サイドバンドの外側、ネットの上に 80cm 出る赤白の棒
  const stripe = canvasTexture(8, 64, c => { for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#ffffff' : '#d63a30'; c.fillRect(0, i * 8, 8, 8); } });
  const antMat = new THREE.MeshLambertMaterial({ map: stripe });
  for (const y of [-4.55, 4.55]) {
    const a = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.8, 8), antMat);
    a.castShadow = true;
    at(a, 0, y, top - 1 + 0.9);
  }
  // 支柱：丸い鉄の柱と、ネットを張るワイヤー
  const steel = new THREE.MeshLambertMaterial({ color: '#c7ccd2' });
  for (const y of [-5, 5]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, top + 0.2, 12), steel);
    post.castShadow = true;
    at(post, 0, y, (top + 0.2) / 2);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.06, 12), new THREE.MeshLambertMaterial({ color: '#8a9098' }));
    at(cap, 0, y, top + 0.2);
    // ネットを巻き上げるハンドル（小さな箱）
    at(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.08), new THREE.MeshLambertMaterial({ color: '#5d636b' })), 0, y + Math.sign(y) * 0.06, 1.0);
  }
  const wire = new THREE.MeshBasicMaterial({ color: '#3a3a3a' });
  for (const z of [top - 0.02, top - 0.98]) at(new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.008, 10), wire), 0, 0, z);
  return g;
}
