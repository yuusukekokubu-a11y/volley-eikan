// 自校の体育館（練習試合の会場）の作り込み。描画だけ。
// 日本の高校の体育館らしさ：奥の舞台と緞帳・校章、高い窓と暗幕・差し込む光、壁の時計・非常口の表示・壁のクッション、
// 2階のギャラリーと横断幕、板張りの床（木目・ほかの競技の線・照明のつや）、コートまわりの道具（支柱カバー・審判台・
// めくり式の得点板・ボールかご・ベンチ・タオル・水筒）。
// コートと選手が主役なので、背景の色は落ち着かせ、明るさも少し抑える。
// 座標は試合の座標（x：コートの長い向き、y：横。奥がプラス、z：高さ）。at() で three の座標に置く。

import * as THREE from 'three';
import { canvasTexture, v3 } from './figure';
import type { RollBounds } from './ballRoll';
import { schoolCourtOverlay } from './courtMarks';

/** 自校の体育館の大きさと色（m）。見た目の調整はここ */
export const SCHOOL = {
  farWall: 10, sideWall: 16, wallH: 9,
  wall: '#e6dfcd', wainscot: '#a9784a', wainscotH: 1.5,
  floor: '#d4a46a', floorDark: '#b98650',
  galleryZ: 2.9, rail: '#5f6873',
  /** 舞台：開口の幅と高さ、舞台の床の高さ */
  stage: { w: 12, h: 3.4, floorZ: 1.1, curtain: '#7a1f2b', frame: '#8a6440' },
  /** ほかの競技の線（バスケットボール）。うすく */
  otherLines: 'rgba(40, 110, 70, 0.55)',
  banner: '#fbfbf6', bannerInk: '#1c2230',
  cushion: '#4a6aa8',
  /** 光：窓から差し込む光の向き（光源の位置）と強さ、全体の明るさ */
  sunPos: [-5, 22, 17] as [number, number, number],
  sun: 1.25, hemi: 1.15, hemiSky: '#fff3df', hemiGround: '#6b5a48',
  /** 照明が床に映るつや（明るさ 0〜1） */
  gloss: 0.16, shaft: 0.07,
};

export const lambert = (color: string) => new THREE.MeshLambertMaterial({ color });

/** 板張りの床：板の継ぎ目・木目・板ごとの色の違い（大きめの絵を繰り返す） */
function woodTexture(): THREE.CanvasTexture {
  const S = 1024;
  const t = canvasTexture(S, S, c => {
    c.fillStyle = SCHOOL.floor;
    c.fillRect(0, 0, S, S);
    const rows = 32, h = S / rows;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let r = 0; r < rows; r++) {
      // 板の長さはばらばら。板ごとに少し色を変える
      let x = -rnd() * 300;
      while (x < S) {
        const len = 260 + rnd() * 380;
        const shade = (rnd() - 0.5) * 0.1;
        c.fillStyle = shade > 0 ? `rgba(255,240,215,${shade})` : `rgba(90,50,20,${-shade})`;
        c.fillRect(x, r * h, len, h);
        // 木目：板にそって細い線を何本か
        c.strokeStyle = 'rgba(110,65,30,0.10)';
        c.lineWidth = 1;
        for (let k = 0; k < 3; k++) {
          const y0 = r * h + 3 + rnd() * (h - 6);
          c.beginPath();
          c.moveTo(x, y0);
          for (let xx = x; xx < x + len; xx += 40) c.lineTo(xx, y0 + Math.sin(xx * 0.02 + k) * 1.5);
          c.stroke();
        }
        // 板の端の継ぎ目
        c.fillStyle = 'rgba(80,45,20,0.25)';
        c.fillRect(x, r * h, 1.5, h);
        x += len;
      }
      c.fillStyle = 'rgba(80,45,20,0.22)';
      c.fillRect(0, r * h, S, 1.2);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** 緞帳：深い赤にひだの陰影、下に金の房 */
function curtainTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 256, c => {
    const g = c.createLinearGradient(0, 0, 512, 0);
    for (let i = 0; i <= 24; i++) {
      const k = i / 24;
      g.addColorStop(k, i % 2 ? '#521a22' : '#7a2833');
    }
    c.fillStyle = g;
    c.fillRect(0, 0, 512, 256);
    // 上は少し暗く、下に金の房
    const v = c.createLinearGradient(0, 0, 0, 256);
    v.addColorStop(0, 'rgba(0,0,0,0.35)');
    v.addColorStop(0.3, 'rgba(0,0,0,0)');
    c.fillStyle = v;
    c.fillRect(0, 0, 512, 256);
    c.fillStyle = '#c9a23c';
    c.fillRect(0, 236, 512, 10);
    c.fillStyle = 'rgba(201,162,60,0.7)';
    for (let x = 0; x < 512; x += 6) c.fillRect(x, 246, 3, 10);
  });
}

/** 暗幕（窓の横に寄せた黒いカーテン）：ひだの陰影 */
function drapeTexture(): THREE.CanvasTexture {
  return canvasTexture(64, 128, c => {
    const g = c.createLinearGradient(0, 0, 64, 0);
    for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, i % 2 ? '#181c26' : '#2b3140');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 128);
  });
}

/** 校章：丸い金色の板に、桜の花の形（特定の学校に似せない、簡単な形） */
function emblemTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, c => {
    c.fillStyle = '#c9a23c';
    c.beginPath(); c.arc(128, 128, 120, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#8a6a1c'; c.lineWidth = 8;
    c.beginPath(); c.arc(128, 128, 104, 0, Math.PI * 2); c.stroke();
    c.fillStyle = '#f3e3a6';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
      c.beginPath();
      c.ellipse(128 + Math.cos(a) * 40, 128 + Math.sin(a) * 40, 30, 22, a, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = '#8a6a1c';
    c.beginPath(); c.arc(128, 128, 18, 0, Math.PI * 2); c.fill();
  });
}

/** 「非常口」の緑の表示（走る人の形と矢印） */
function exitTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 96, c => {
    c.fillStyle = '#1f9a55';
    c.fillRect(0, 0, 256, 96);
    c.fillStyle = '#ffffff';
    c.fillRect(10, 10, 80, 76);
    c.fillStyle = '#1f9a55';
    c.beginPath(); c.arc(56, 26, 9, 0, Math.PI * 2); c.fill();
    c.lineWidth = 9; c.strokeStyle = '#1f9a55'; c.lineCap = 'round';
    c.beginPath(); c.moveTo(52, 38); c.lineTo(44, 60); c.lineTo(58, 76); c.moveTo(44, 60); c.lineTo(30, 74);
    c.moveTo(50, 44); c.lineTo(70, 52); c.moveTo(50, 44); c.lineTo(34, 50); c.stroke();
    c.fillStyle = '#ffffff';
    c.font = "bold 40px 'Zen Maru Gothic', sans-serif";
    c.textBaseline = 'middle';
    c.fillText('非常口', 104, 50);
  });
}

/** 壁の時計 */
function clockTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 128, c => {
    c.fillStyle = '#fdfdfb';
    c.beginPath(); c.arc(64, 64, 60, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#2a2a2a'; c.lineWidth = 6; c.stroke();
    c.lineWidth = 3;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      c.beginPath(); c.moveTo(64 + Math.cos(a) * 46, 64 + Math.sin(a) * 46); c.lineTo(64 + Math.cos(a) * 54, 64 + Math.sin(a) * 54); c.stroke();
    }
    c.lineCap = 'round';
    c.lineWidth = 6; c.beginPath(); c.moveTo(64, 64); c.lineTo(64 + 22, 64 - 18); c.stroke(); // 時（4時ごろ。部活の時間）
    c.lineWidth = 4; c.beginPath(); c.moveTo(64, 64); c.lineTo(64, 64 - 42); c.stroke();
  });
}

/** やわらかい光の形（中心が明るく、まわりへ消える）。床のつや・差し込む光・明かりのにじみに使う */
function glowTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 128, c => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
}

/** 横断幕（布に手書き風の文字。長い文字は幕に収まるまで小さく） */
export function bannerTexture(text: string, bg: string, ink: string): THREE.CanvasTexture {
  return canvasTexture(512, 128, c => {
    c.fillStyle = bg;
    c.fillRect(0, 0, 512, 128);
    c.strokeStyle = 'rgba(0,0,0,0.15)';
    c.lineWidth = 6;
    c.strokeRect(3, 3, 506, 122);
    c.fillStyle = ink;
    let size = 78;
    c.font = `bold ${size}px 'Yomogi', 'Zen Maru Gothic', sans-serif`;
    while (size > 30 && c.measureText(text).width > 470) { size -= 4; c.font = `bold ${size}px 'Yomogi', 'Zen Maru Gothic', sans-serif`; }
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, 256, 68);
  });
}

/**
 * 自校の体育館を g に組み立てる。lights に光（全体の明るさ・窓からの光と影）を入れる。
 * 得点板の置き場所（board）を返す
 */
export function buildSchool(g: THREE.Group, banners: string[]): { boardPos: [number, number, number]; lights: THREE.Light[]; rollBounds: RollBounds } {
  const S = SCHOOL;
  const at = (o: THREE.Object3D, x: number, y: number, z: number) => { o.position.copy(v3(x, y, z)); g.add(o); return o; };
  const box = (w: number, d: number, h: number, m: THREE.Material) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  const flatOnFloor = (m: THREE.Mesh) => { m.rotation.x = -Math.PI / 2; return m; };

  // ---------- 床：木目の板張り。コートの面も同じ板（線だけ引いてある） ----------
  const wood = woodTexture();
  wood.repeat.set(S.sideWall * 2 / 8, (S.farWall + 30) / 8);
  const floor = flatOnFloor(new THREE.Mesh(new THREE.PlaneGeometry(S.sideWall * 2, S.farWall + 30), new THREE.MeshLambertMaterial({ map: wood })));
  floor.receiveShadow = true;
  at(floor, 0, (S.farWall - 30) / 2, -0.012);
  // ほかの競技の線（バスケットボールのコート 28m×15m。外の線と中央の円）
  const lines = canvasTexture(1120, 600, c => {
    c.strokeStyle = S.otherLines; c.lineWidth = 4;
    c.strokeRect(2, 2, 1116, 596);
    c.beginPath(); c.moveTo(560, 0); c.lineTo(560, 600); c.stroke();
    c.beginPath(); c.arc(560, 300, 72, 0, Math.PI * 2); c.stroke();
    for (const x of [0, 1120]) { c.beginPath(); c.arc(x, 300, 270, 0, Math.PI * 2); c.stroke(); }
  });
  const other = flatOnFloor(new THREE.Mesh(new THREE.PlaneGeometry(28, 15), new THREE.MeshBasicMaterial({ map: lines, transparent: true, depthWrite: false })));
  at(other, 0, 0, -0.006);
  // コート：板に塗った線（かすれ）、コートの中のつや、すり減り・靴のこすれた跡（courtMarks.ts）
  g.add(schoolCourtOverlay());

  // ---------- 奥の壁：腰板・壁のクッション・舞台・ギャラリー・窓と暗幕・時計・非常口 ----------
  const wallMat = lambert(S.wall);
  // 奥の壁は、舞台の開口をあけて4枚に分ける（開口の奥に緞帳が見える）
  {
    const st0 = S.stage, half = st0.w / 2, top0 = st0.floorZ + st0.h;
    const sideW = S.sideWall - half;
    for (const sx of [-1, 1]) at(new THREE.Mesh(new THREE.PlaneGeometry(sideW, S.wallH), wallMat), sx * (half + sideW / 2), S.farWall, S.wallH / 2);
    at(new THREE.Mesh(new THREE.PlaneGeometry(st0.w, S.wallH - top0), wallMat), 0, S.farWall, top0 + (S.wallH - top0) / 2);
    at(new THREE.Mesh(new THREE.PlaneGeometry(st0.w, st0.floorZ), wallMat), 0, S.farWall, st0.floorZ / 2);
    // 開口の奥の左右と天井（暗がり）
    const dark = lambert('#3a2a22');
    for (const sx of [-1, 1]) {
      const sw = new THREE.Mesh(new THREE.PlaneGeometry(1.0, st0.h), dark);
      sw.rotation.y = -sx * Math.PI / 2;
      at(sw, sx * half, S.farWall + 0.5, st0.floorZ + st0.h / 2);
    }
  }
  at(new THREE.Mesh(new THREE.PlaneGeometry(S.sideWall * 2, S.wainscotH), lambert(S.wainscot)), 0, S.farWall - 0.02, S.wainscotH / 2);
  for (const sx of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.PlaneGeometry(S.farWall + 30, S.wallH), wallMat);
    side.rotation.y = -sx * Math.PI / 2;
    at(side, sx * S.sideWall, (S.farWall - 30) / 2, S.wallH / 2);
    const sw = new THREE.Mesh(new THREE.PlaneGeometry(S.farWall + 30, S.wainscotH), lambert(S.wainscot));
    sw.rotation.y = -sx * Math.PI / 2;
    at(sw, sx * (S.sideWall - 0.02), (S.farWall - 30) / 2, S.wainscotH / 2);
  }
  // 壁のクッション（青い当て物）：舞台の左右の腰の高さ
  const cush = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 1.0, 0.12), lambert(S.cushion), 12);
  const m4 = new THREE.Matrix4();
  let ci = 0;
  for (const x of [-15, -13.8, -12.6, -11.4, -10.2, -9, 9, 10.2, 11.4, 12.6, 13.8, 15]) {
    const p = v3(x, S.farWall - 0.08, 0.6);
    m4.makeTranslation(p.x, p.y, p.z);
    cush.setMatrixAt(ci++, m4);
  }
  g.add(cush);

  // 舞台：開口のまわりの枠、閉じた緞帳、舞台の床の前の面、上に校章
  const st = S.stage;
  const frameMat = lambert(st.frame);
  const top = st.floorZ + st.h;
  at(box(st.w + 0.8, 0.2, 0.45, frameMat), 0, S.farWall - 0.1, top + 0.22);
  for (const sx of [-1, 1]) at(box(0.4, 0.2, top, frameMat), sx * (st.w / 2 + 0.2), S.farWall - 0.1, top / 2);
  const curtain = new THREE.Mesh(new THREE.PlaneGeometry(st.w, st.h), new THREE.MeshLambertMaterial({ map: curtainTexture() }));
  at(curtain, 0, S.farWall + 0.6, st.floorZ + st.h / 2);
  // 開口の奥（緞帳の手前の舞台の床と、左右の暗がり）
  at(box(st.w, 1.2, 0.02, lambert('#6b4a2c')), 0, S.farWall + 0.05, st.floorZ);
  const stageFront = box(st.w + 1.2, 0.2, st.floorZ, lambert('#7a5232'));
  at(stageFront, 0, S.farWall - 0.6, st.floorZ / 2);
  at(box(st.w + 1.2, 0.8, 0.06, lambert('#8a5f3a')), 0, S.farWall - 0.3, st.floorZ);
  const emblem = new THREE.Mesh(new THREE.CircleGeometry(0.42, 32), new THREE.MeshLambertMaterial({ map: emblemTexture() }));
  emblem.scale.setScalar(0.8);
  at(emblem, 0, S.farWall - 0.22, top + 0.22);

  // 2階のギャラリー（舞台の左右）：床の張り出し・手すり・横断幕
  const railMat = lambert(S.rail);
  const segs: [number, number][] = [[-S.sideWall, -st.w / 2 - 0.7], [st.w / 2 + 0.7, S.sideWall]];
  for (const [x0, x1] of segs) {
    const w = x1 - x0, cx = (x0 + x1) / 2;
    at(box(w, 1.6, 0.25, lambert('#c2ab84')), cx, S.farWall - 0.8, S.galleryZ);
    at(box(w, 0.06, 0.06, railMat), cx, S.farWall - 1.55, S.galleryZ + 1.0);
    const n = Math.floor(w / 1.2);
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.04, 1.0, 0.04), railMat, n);
    for (let i = 0; i < n; i++) {
      const p = v3(x0 + 0.5 + i * 1.2, S.farWall - 1.55, S.galleryZ + 0.5);
      m4.makeTranslation(p.x, p.y, p.z);
      posts.setMatrixAt(i, m4);
    }
    g.add(posts);
  }
  // 横断幕：左のギャラリーに学校の名前、右に2枚
  const bannerAt = (text: string, x: number, w: number) => {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(w, 1.0), new THREE.MeshLambertMaterial({ map: bannerTexture(text, S.banner, S.bannerInk) }));
    at(b, x, S.farWall - 1.6, S.galleryZ + 0.4);
  };
  bannerAt(banners[0] ?? '', -11.2, 5.4);
  if (banners[1]) bannerAt(banners[1], 9.0, 3.6);
  if (banners[2]) bannerAt(banners[2], 13.0, 3.6);

  // 高い窓と暗幕：ガラスは明るく、左右に寄せた黒いカーテン
  const glass = new THREE.MeshBasicMaterial({ color: '#dbe9f3' });
  const drape = new THREE.MeshLambertMaterial({ map: drapeTexture() });
  const sash = lambert('#9aa1a8');
  for (const x of [-14, -10.6, -7.2, 7.2, 10.6, 14]) {
    at(new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.7), glass), x, S.farWall - 0.03, 5.0);
    at(box(0.05, 0.04, 1.7, sash), x, S.farWall - 0.05, 5.0);
    at(box(2.2, 0.04, 0.05, sash), x, S.farWall - 0.05, 5.0);
    for (const sx of [-1, 1]) at(new THREE.Mesh(new THREE.PlaneGeometry(0.45, 2.1), drape), x + sx * 1.25, S.farWall - 0.06, 4.95);
  }
  // 窓の上の明かりのにじみ（逆光の窓が明るく見える）
  const glow = glowTexture();
  const glowMat = new THREE.MeshBasicMaterial({ map: glow, color: '#fff6e0', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const x of [-14, -10.6, -7.2, 7.2, 10.6, 14]) at(new THREE.Mesh(new THREE.PlaneGeometry(4, 3), glowMat), x, S.farWall - 0.1, 5.0);

  // 時計と非常口
  at(new THREE.Mesh(new THREE.CircleGeometry(0.38, 32), new THREE.MeshLambertMaterial({ map: clockTexture() })), 8.0 + 3.2 * 0.5, S.farWall - 0.04, 4.05);
  at(box(1.0, 0.05, 2.1, lambert('#7b8189')), -14.6, S.farWall - 0.04, 1.05); // 非常口の扉
  at(new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.34), new THREE.MeshBasicMaterial({ map: exitTexture() })), -14.6, S.farWall - 0.06, 2.35);

  // ---------- コートまわり：支柱カバー・審判台・ボールかご・ベンチ・タオル・水筒 ----------
  const pad = lambert('#2c4f9a');
  // 手前の支柱はカメラとコートの間に入るので、カバーは奥の支柱だけ
  for (const y of [5]) {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 1.9, 16), pad);
    c.castShadow = true;
    at(c, 0, y, 0.95);
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.152, 0.152, 0.08, 16), lambert('#f4f4f4'));
    at(stripe, 0, y, 1.6);
  }
  // 審判台（奥の支柱の外）：4本の脚・足場・手すり
  const metal = lambert('#8c939b');
  const ref = new THREE.Group();
  for (const [dx, dy] of [[-0.35, -0.3], [0.35, -0.3], [-0.35, 0.3], [0.35, 0.3]]) {
    const leg = box(0.05, 0.05, 1.4, metal);
    leg.position.set(dx, 0.7, -dy);
    ref.add(leg);
  }
  const deck = box(0.8, 0.7, 0.06, lambert('#5d636b'));
  deck.position.set(0, 1.4, 0);
  const back = box(0.8, 0.05, 0.6, metal);
  back.position.set(0, 1.7, -0.33);
  ref.add(deck, back);
  ref.traverse(o => { o.castShadow = true; });
  at(ref, 0, 5.9, 0);
  // ボールかご：網のかごに、黄色と青のボール
  const cart = new THREE.Group();
  const net = new THREE.MeshLambertMaterial({ color: '#c8ccd2', transparent: true, opacity: 0.45 });
  const basket = box(0.9, 0.9, 0.7, net);
  basket.position.y = 0.6;
  cart.add(basket);
  const ballG = new THREE.SphereGeometry(0.11, 12, 10);
  const ballY = lambert('#f2cf3a'), ballB = lambert('#2f63c9');
  for (let i = 0; i < 14; i++) {
    const b = new THREE.Mesh(ballG, i % 3 === 0 ? ballB : ballY);
    b.position.set(-0.3 + (i % 4) * 0.2, 0.62 + Math.floor(i / 8) * 0.18, -0.3 + (Math.floor(i / 4) % 2) * 0.25 + (i % 2) * 0.1);
    cart.add(b);
  }
  cart.traverse(o => { o.castShadow = true; });
  at(cart, -11.6, 6.4, 0);
  // ベンチ（チームの控え）とタオル・水筒
  const benchWood = lambert('#b07b45');
  const towelColors = ['#d63a30', '#f4f4f4', '#2f63c9', '#f4c430'];
  for (const cx of [-6.5, 6.5]) {
    const bench = new THREE.Group();
    const seat = box(3.6, 0.35, 0.06, benchWood);
    seat.position.y = 0.42;
    bench.add(seat);
    for (const dx of [-1.6, 1.6]) { const l = box(0.06, 0.3, 0.42, metal); l.position.set(dx, 0.21, 0); bench.add(l); }
    for (let i = 0; i < 4; i++) {
      const towel = box(0.32, 0.3, 0.05, lambert(towelColors[(i + (cx > 0 ? 2 : 0)) % 4]));
      towel.position.set(-1.3 + i * 0.85, 0.48, 0);
      bench.add(towel);
      const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.24, 10), lambert(i % 2 ? '#7fc1e6' : '#f2f2f2'));
      bottle.position.set(-1.1 + i * 0.85, 0.12, 0.3);
      bench.add(bottle);
    }
    bench.traverse(o => { o.castShadow = true; });
    at(bench, cx, 7.3, 0);
  }

  // ---------- 光：天井の照明が床に映るつや、窓から差し込む光 ----------
  // 照明のつや：天井の照明の並び（4列×5）が、磨いた床にぼんやり映る
  const glossMat = new THREE.MeshBasicMaterial({ map: glow, color: '#fff4dc', transparent: true, opacity: S.gloss, blending: THREE.AdditiveBlending, depthWrite: false });
  for (let ix = -2; ix <= 2; ix++) for (const y of [-6, -1, 4]) {
    const r = flatOnFloor(new THREE.Mesh(new THREE.PlaneGeometry(2.6, 4.2), glossMat));
    at(r, ix * 6.2, y, -0.002);
  }
  // 窓から差し込む光：斜めの光の帯（うすく）と、床に落ちた明るい形
  const shaftTex = canvasTexture(64, 256, c => {
    const gr = c.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, 'rgba(255,248,230,0.9)');
    gr.addColorStop(1, 'rgba(255,248,230,0)');
    c.fillStyle = gr;
    c.fillRect(0, 0, 64, 256);
  });
  const shaftMat = new THREE.MeshBasicMaterial({ map: shaftTex, transparent: true, opacity: S.shaft, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const patchMat = new THREE.MeshBasicMaterial({ map: glow, color: '#fff1d0', transparent: true, opacity: S.gloss * 1.1, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const x of [-14, -10.6, -7.2, 7.2, 10.6, 14]) {
    const shaft = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 6.5), shaftMat);
    shaft.rotation.x = -0.75; // 窓から手前の床へ斜めに下りる
    at(shaft, x + 1.0, S.farWall - 2.6, 2.6);
    const patch = flatOnFloor(new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.0), patchMat));
    at(patch, x + 1.6, S.farWall - 5.6, -0.001);
  }

  // 全体の明るさ（あたたかい色）と、窓から差し込む光（影を落とす）
  const hemi = new THREE.HemisphereLight(S.hemiSky, S.hemiGround, S.hemi);
  const sun = new THREE.DirectionalLight('#fff1d6', S.sun);
  sun.position.copy(v3(...S.sunPos));
  sun.target.position.copy(v3(0, 0, 0));
  // ボールが転がる範囲：左右と奥の壁（奥は舞台の前まで）。ベンチ・ボールかご・審判台・得点板・支柱で止まる
  const rollBounds: RollBounds = {
    xMin: -S.sideWall, xMax: S.sideWall, yMin: -12, yMax: S.farWall - 0.7,
    obstacles: [
      { x0: -8.3, x1: -4.7, y0: 7.1, y1: 7.5 }, { x0: 4.7, x1: 8.3, y0: 7.1, y1: 7.5 },
      { x0: -12.05, x1: -11.15, y0: 5.95, y1: 6.85 }, { x0: -0.4, x1: 0.4, y0: 5.6, y1: 6.2 },
      { x0: 1.6, x1: 3.2, y0: 6.3, y1: 6.5 }, { x0: -0.15, x1: 0.15, y0: 4.85, y1: 5.15 },
    ],
  };
  return { boardPos: [2.4, 6.4, 1.35], lights: [hemi, sun], rollBounds };
}
