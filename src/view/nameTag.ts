// 頭の上の札：動いた選手（サーブを打つ・スパイクを打つ・追いかけて拾った・ブロックで止めた・得点を決めた）の頭の上に、名前と背番号を一瞬だけ出して消す。
// 選手を見分けるための描画だけの仕組み（試合の計算は知らない。記録の出来事を見て出す）。

import * as THREE from 'three';
import { canvasTexture } from './figure';
import type { RallyEvent } from '../sim/types';

/** 札の出し方（秒）と大きさ（m） */
export const TAG = { show: 1.3, fadeIn: 0.12, fadeOut: 0.45, w: 2.3, h: 0.65, above: 0.55, point: 1.8 };

export interface TagInfo { name: string; number: number; color: string }

function tagTexture(info: TagInfo): THREE.CanvasTexture {
  return canvasTexture(384, 108, c => {
    c.fillStyle = 'rgba(255,255,255,0.94)';
    c.beginPath(); c.roundRect(4, 4, 376, 100, 50); c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.15)'; c.lineWidth = 3; c.stroke();
    c.fillStyle = info.color;
    c.beginPath(); c.arc(56, 54, 40, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ffffff';
    c.font = "900 46px 'Zen Maru Gothic', sans-serif";
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(String(info.number), 56, 57);
    c.fillStyle = '#1c2230';
    c.textAlign = 'left';
    let size = 50;
    c.font = `700 ${size}px 'Zen Maru Gothic', sans-serif`;
    while (size > 26 && c.measureText(info.name).width > 270) { size -= 3; c.font = `700 ${size}px 'Zen Maru Gothic', sans-serif`; }
    c.fillText(info.name, 108, 57);
  });
}

export class NameTags {
  group = new THREE.Group();
  private info = new Map<string, TagInfo>();
  private tex = new Map<string, THREE.CanvasTexture>();
  private live = new Map<string, { sprite: THREE.Sprite; t0: number; dur: number }>();
  private events: RallyEvent[] = [];
  private lastT = 0;

  setPlayers(list: (TagInfo & { id: string })[]) {
    this.info = new Map(list.map(p => [p.id, p]));
    for (const t of this.tex.values()) t.dispose();
    this.tex.clear();
  }

  /** 新しいラリー：出来事を覚え、出ている札を消す */
  setRally(events: RallyEvent[]) {
    this.events = events;
    this.lastT = -1;
    for (const v of this.live.values()) this.group.remove(v.sprite);
    this.live.clear();
  }

  private flash(id: string, t: number, dur: number) {
    const info = this.info.get(id);
    if (!info) return;
    let tex = this.tex.get(id);
    if (!tex) { tex = tagTexture(info); this.tex.set(id, tex); }
    const old = this.live.get(id);
    if (old) this.group.remove(old.sprite);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sprite.scale.set(TAG.w, TAG.h, 1);
    sprite.renderOrder = 10;
    this.group.add(sprite);
    this.live.set(id, { sprite, t0: t, dur });
  }

  /** 再生の時刻 t まで進める。headOf(id) はその選手の頭の上の位置（three の座標） */
  update(t: number, headOf: (id: string) => THREE.Vector3 | null) {
    if (t < this.lastT) this.lastT = -1;
    for (const e of this.events) {
      if (e.t <= this.lastT || e.t > t) continue;
      if (e.type === 'action' && (e.action === 'serve' || e.action === 'spike' || e.action === 'tip' || e.action === 'dump')) this.flash(e.playerId, e.t, TAG.show);
      // 乱れたボールを追いかけて拾った選手
      if (e.type === 'action' && e.info?.chase) this.flash(e.playerId, e.t, TAG.show);
      // ブロックで止めた選手（得点の出来事の関係者がブロックした選手）
      if (e.type === 'point' && e.playerId) this.flash(e.playerId, e.t, TAG.point);
    }
    this.lastT = t;
    for (const [id, v] of this.live) {
      const k = t - v.t0;
      const pos = headOf(id);
      if (k > v.dur || !pos) { this.group.remove(v.sprite); this.live.delete(id); continue; }
      v.sprite.position.copy(pos);
      v.sprite.position.y += TAG.above;
      (v.sprite.material as THREE.SpriteMaterial).opacity = Math.min(1, k / TAG.fadeIn, (v.dur - k) / TAG.fadeOut);
    }
  }
}
