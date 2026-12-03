// 走り出しの加速（計算と描画で共通）。
// 構えた所からの一歩目は速い：速さ BODY.quickSpeed までは BODY.quickAccel で、その先は BODY.runAccel で加速する。

import { BODY } from './constants';

/** v0 から v まで加速する時間と、その間に進む距離（v ≥ v0） */
export function accelSpan(v0: number, v: number): { t: number; d: number } {
  let t = 0, d = 0, cur = v0;
  if (cur < BODY.quickSpeed && v > cur) {
    const v1 = Math.min(v, BODY.quickSpeed);
    const tt = (v1 - cur) / BODY.quickAccel;
    t += tt; d += ((cur + v1) / 2) * tt; cur = v1;
  }
  if (v > cur) {
    const tt = (v - cur) / BODY.runAccel;
    t += tt; d += ((cur + v) / 2) * tt;
  }
  return { t, d };
}

/** v0 から加速して（上限 vmax）、t 秒後の速さと、それまでに進んだ距離 */
export function accelAt(v0: number, vmax: number, t: number): { v: number; d: number } {
  let cur = v0, d = 0, rem = Math.max(0, t);
  if (cur < BODY.quickSpeed && cur < vmax) {
    const v1 = Math.min(vmax, BODY.quickSpeed);
    const tt = Math.min(rem, (v1 - cur) / BODY.quickAccel);
    d += cur * tt + (BODY.quickAccel * tt * tt) / 2; cur += BODY.quickAccel * tt; rem -= tt;
  }
  if (rem > 0 && cur < vmax) {
    const tt = Math.min(rem, (vmax - cur) / BODY.runAccel);
    d += cur * tt + (BODY.runAccel * tt * tt) / 2; cur += BODY.runAccel * tt; rem -= tt;
  }
  if (rem > 0) d += cur * rem;
  return { v: cur, d };
}
