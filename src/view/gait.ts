// 足の運び（描画だけ。数値だけを返し、Three.js は使わない）。
// 床に着いている足は床の上で止めておき（靴が滑らない）、動いている間は左右交互に一歩ずつ踏み出す。
// 一歩の幅は速さに合わせ、進む向き（前・横・後ろ）へ踏み出す。止まったら、ずれた足を一歩ずつ戻す。
// 座標は試合の座標（x・y、m）。体の向き yaw で「前」と「横」を決める。

/** 一歩の決まり（m・秒） */
export const GAIT = {
  /** 一歩の幅 = base + perSpeed × 速さ（上限 max）。横・後ろへの一歩は sideMax まで */
  stepBase: 0.16,
  stepPerSpeed: 0.09,
  stepMax: 0.7,
  sideMax: 0.4,
  /** 足を上げている時間の下限・上限 */
  swingMin: 0.09,
  swingMax: 0.26,
  /** 足を上げる高さ = liftBase + liftPerSpeed × 速さ（上限 liftMax） */
  liftBase: 0.035,
  liftPerSpeed: 0.022,
  liftMax: 0.16,
  /** 止まっている時、足が戻る位置からこれだけずれていたら一歩で戻す */
  settle: 0.1,
  /** 一歩の時間のうち、足を上げている割合 */
  swingShare: 0.9,
  /** 動いているとみなす速さ（m/s） */
  moving: 0.35,
  /** スパイクの助走：一歩の幅 = 助走の距離 ÷ approachSteps（approachMin〜approachMax）、足を上げる高さ approachLift */
  approachSteps: 2.2,
  approachMin: 0.4,
  approachMax: 1.1,
  approachLift: 0.13,
  /** 床に着いている足が、戻る位置（体の下）からこれ以上離れない（m）。離れそうなら体の方へ引き寄せる */
  maxDrift: 0.45,
  /** 止まっていた所から動き出す時は、体がこの割合（一歩の幅に対して）進んだら、すぐ一歩目を踏み出す */
  firstStep: 0.3,
  /** 一歩の途中の足が体の中心から離れる上限（m）。速く走っている時も足が体の下から置いていかれない */
  maxReach: 0.5,
};

export interface FootHome {
  /** 体から見た足の位置：前（+）・横（+で左）、m */
  fwd: number;
  side: number;
}

export interface FootOut {
  /** 体から見た足の位置（前・左、m）と、床からの高さ（m） */
  fwd: number;
  side: number;
  lift: number;
}

interface Foot {
  x: number;
  y: number;
  /** 一歩の途中なら、その出だし・行き先・時間 */
  swing?: { fx: number; fy: number; tx: number; ty: number; t: number; dur: number; h: number };
}

export class Gait {
  private feet: [Foot, Foot] | undefined;
  /** 前の一歩から進んだ距離 */
  private travel = 0;
  /** 止まっていた（次の一歩が動き出しの一歩目） */
  private still = true;
  /**
   * 脚と腕の振りの位相（pose.ts の runPhase）。手前の足が踏み出す間に −π/2 → π/2、奥の足が踏み出す間に π/2 → 3π/2。
   * 踏み出していない間は止まる
   */
  phase = 0;
  /** 一歩の途中の足の上がり具合（0〜1） */
  stepUp = 0;

  /** 足を、戻る位置へそのまま置き直す（場面が飛んだ時など） */
  reset() {
    this.feet = undefined;
  }

  /**
   * dt：経過時間、x・y：体の位置、vx・vy：速度、yaw：体の向き、home：止まった時の足の位置（体から見て）
   * approach：スパイクの助走の距離（0なら普通の走り）。大きく踏み出して、踏み切りまでを3歩にする
   * 返すのは、体から見た今の足の位置と高さ
   */
  update(dt: number, x: number, y: number, vx: number, vy: number, yaw: number, home: [FootHome, FootHome], approach = 0): [FootOut, FootOut] {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const toWorld = (h: FootHome, px: number, py: number) => ({ x: px + h.fwd * c - h.side * s, y: py + h.fwd * s + h.side * c });
    if (!this.feet || dt <= 0) {
      const a = toWorld(home[0], x, y), b = toWorld(home[1], x, y);
      this.feet = [{ x: a.x, y: a.y }, { x: b.x, y: b.y }];
      this.travel = 0;
      return this.local(x, y, c, s);
    }
    const speed = Math.hypot(vx, vy);
    // 一歩の途中の足を進める
    for (const f of this.feet) {
      if (!f.swing) continue;
      f.swing.t += dt;
      if (f.swing.t >= f.swing.dur) { f.x = f.swing.tx; f.y = f.swing.ty; f.swing = undefined; }
    }
    const swinging = this.feet.some(f => f.swing);
    this.updatePhase();
    if (speed > GAIT.moving) {
      // 進む向きが体の前か横・後ろかで、一歩の幅を変える
      const ux = vx / speed, uy = vy / speed;
      const along = ux * c + uy * s;
      const full = Math.min(GAIT.stepMax, GAIT.stepBase + GAIT.stepPerSpeed * speed);
      const len = approach > 0
        ? Math.min(GAIT.approachMax, Math.max(GAIT.approachMin, approach / GAIT.approachSteps))
        : along > 0.7 ? full : Math.min(full, GAIT.sideMax + (full - GAIT.sideMax) * Math.max(0, along) / 0.7);
      this.travel += speed * dt;
      // 体が一歩分進んだら、または足が体から離れすぎたら、遅れている方の足を踏み出す
      // 遅れている足は、もう片方の足が一歩の途中でも踏み出す（足が体の下から置いていかれないように）
      const drift = this.feet.map((f, i) => (f.swing ? -1 : Math.hypot(f.x - toWorld(home[i], x, y).x, f.y - toWorld(home[i], x, y).y)));
      const i = drift[0] >= drift[1] ? 0 : 1;
      const need = this.still ? len * GAIT.firstStep : len;
      // 引き寄せる上限（maxDrift）に届く前に踏み出す
      if (drift[i] >= 0 && ((!swinging && this.travel >= need) || drift[i] > Math.min(len * 0.6, GAIT.maxDrift * 0.85))) {
        this.still = false;
        // 足を上げている間に体が進む分の先の、戻る位置よりさらに半歩先へ
        const dur = Math.min(GAIT.swingMax, Math.max(GAIT.swingMin, (len / speed) * GAIT.swingShare));
        const px = x + vx * dur, py = y + vy * dur;
        const h = toWorld(home[i], px, py);
        const lift = approach > 0 ? GAIT.approachLift : Math.min(GAIT.liftMax, GAIT.liftBase + GAIT.liftPerSpeed * speed);
        this.step(i, h.x + ux * len * 0.5, h.y + uy * len * 0.5, dur, lift);
        this.travel = 0;
      }
    } else if (!swinging) {
      // 止まっている：戻る位置からずれた足を一歩で戻す（ずれの大きい方から）
      this.travel = 0;
      this.still = true;
      const d = this.feet.map((f, i) => { const h = toWorld(home[i], x, y); return { i, h, d: Math.hypot(f.x - h.x, f.y - h.y) }; })
        .sort((a, b) => b.d - a.d)[0];
      if (d.d > GAIT.settle) {
        this.step(d.i, d.h.x, d.h.y, Math.min(GAIT.swingMax, Math.max(GAIT.swingMin + 0.05, d.d * 0.6)), GAIT.liftBase);
      }
    }
    // 床に着いている足が体の下から離れすぎたら、体の方へ引き寄せる
    this.feet.forEach((f, i) => {
      if (f.swing) return;
      const h = toWorld(home[i], x, y), d = Math.hypot(f.x - h.x, f.y - h.y);
      if (d > GAIT.maxDrift) { f.x = h.x + (f.x - h.x) * GAIT.maxDrift / d; f.y = h.y + (f.y - h.y) * GAIT.maxDrift / d; }
    });
    return this.local(x, y, c, s);
  }

  private step(i: number, tx: number, ty: number, dur: number, h: number) {
    const f = this.feet![i];
    f.swing = { fx: f.x, fy: f.y, tx, ty, t: 0, dur, h };
  }

  private updatePhase() {
    this.stepUp = 0;
    this.feet!.forEach((f, i) => {
      if (!f.swing) return;
      const u = Math.min(1, f.swing.t / f.swing.dur);
      this.phase = (i === 0 ? -Math.PI / 2 : Math.PI / 2) + Math.PI * u;
      this.stepUp = Math.sin(Math.PI * u);
    });
  }

  private local(x: number, y: number, c: number, s: number): [FootOut, FootOut] {
    return this.feet!.map(f => {
      let fx = f.x, fy = f.y, lift = 0;
      if (f.swing) {
        const u = f.swing.t / f.swing.dur;
        const e = u * u * (3 - 2 * u);
        fx = f.swing.fx + (f.swing.tx - f.swing.fx) * e;
        fy = f.swing.fy + (f.swing.ty - f.swing.fy) * e;
        lift = f.swing.h * Math.sin(Math.PI * u);
      }
      let dx = fx - x, dy = fy - y;
      const d = Math.hypot(dx, dy);
      if (f.swing && d > GAIT.maxReach) { dx *= GAIT.maxReach / d; dy *= GAIT.maxReach / d; }
      return { fwd: dx * c + dy * s, side: -dx * s + dy * c, lift };
    }) as [FootOut, FootOut];
  }
}
