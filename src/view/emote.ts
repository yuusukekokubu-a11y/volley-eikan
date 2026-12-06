// 得点の後の喜ぶ・悔しがる動き（描画だけ。試合の計算・結果には関係しない）。
// ボールが転がる間（EMOTE.total 秒）に収まる短い動き。
//   得点した側：得点した選手の近くの選手が集まって、ガッツポーズ・両手を上げる・手をたたく・ハイタッチ
//   取られた側：うつむく・膝に手をつく・頭を抱える
// セットを取った時・試合が決まった時は大きめ（全員が集まって跳ぶ／しゃがみ込む）。
// 形は記録から決まった乱数で選ぶ（同じラリーは何度見ても同じ動き）。

import type { RallyEvent, RallyRecord, TeamId, Vec2, Vec3 } from '../sim/types';

/** 喜ぶ形：fist＝ガッツポーズ、raise＝両手を上げる、clap＝手をたたく、highFive＝ハイタッチ、jump＝跳んで喜ぶ（セット・試合） */
export type CheerKind = 'fist' | 'raise' | 'clap' | 'highFive' | 'jump';
/** 悔しがる形：headDown＝うつむく、knees＝膝に手をつく、headHands＝頭を抱える、squat＝しゃがみ込む（セット・試合） */
export type SulkKind = 'headDown' | 'knees' | 'headHands' | 'squat';
export type EmoteKind = CheerKind | SulkKind;

/** 大きさ：0＝ふだんの得点、1＝セットを取った・落とした、2＝試合が決まった */
export type EmoteBig = 0 | 1 | 2;

/** 決まり（秒・m） */
export const EMOTE = {
  /** 得点から動き出すまで（選手ごとに spread だけばらつく） */
  delay: 0.12, spread: 0.2,
  /** 得点からの長さ（ボールが転がる間） */
  total: 1.5,
  /** 得点した選手からこの距離の味方が集まる（セット・試合は全員） */
  gatherR: 3.4,
  /** 集まった時の、輪の真ん中からの距離（ふだん・セットや試合） */
  ring: 0.6, ringBig: 0.8,
  /** 集まる速さ（m/秒）と、集まる動きにかける時間の下限。これより近ければ動かない */
  run: 3.6, minDur: 0.3, minMove: 0.3,
  /** 集まり終える時刻の上限（得点から。ふだん・セットや試合）。遠い選手は途中まで寄る */
  gatherBy: 0.95, gatherByBig: 1.25,
  /** セット・試合の時は走って集まる速さ（m/秒） */
  runBig: 4.5,
  /** 輪の真ん中はネットからこれ以上離す */
  netGap: 1.6,
  /** ハイタッチ：手を合わせる高さ（身長に対する割合）と、手を出し始めてから合わせるまで・合わせている時間 */
  highFive: { height: 1.12, reach: 0.25, hold: 0.15 },
  /** 跳んで喜ぶ：跳ぶ高さ・1回の時間・回数（セット・試合） */
  hop: { h: [0.2, 0.28] as const, dur: 0.42, count: [1, 2] as const },
  /** ふだんの得点で、得点した選手が近くの味方とハイタッチする割合 */
  highFiveRate: 0.5,
  /** ほかの選手の喜ぶ形の選びやすさ（ふだんの得点） */
  cheerWeights: { fist: 3, raise: 2, clap: 2 } as Record<'fist' | 'raise' | 'clap', number>,
  /** 悔しがる形の選びやすさ（ふだん・セットや試合） */
  sulkWeights: { headDown: 3, knees: 2, headHands: 2, squat: 0 } as Record<SulkKind, number>,
  sulkWeightsBig: { headDown: 1, knees: 2, headHands: 1, squat: 3 } as Record<SulkKind, number>,
};

/** 確認用（inspect.html の ?kind=）：喜ぶ側・悔しがる側の形を、すべてこの形にする */
export const EMOTE_DEBUG: { cheer: CheerKind | null; sulk: SulkKind | null } = { cheer: null, sulk: null };

export interface EmotePlan {
  kind: EmoteKind;
  /** 形を取り始める時刻（集まる選手は着いた時刻） */
  start: number;
  big: EmoteBig;
  /** 集まる移動（なければその場） */
  move?: { t: number; from: Vec2; to: Vec2; dur: number };
  /** 向く点 */
  faceTo?: Vec2;
  /** ハイタッチ：手を合わせる点と、合わせる時刻 */
  meet?: { pos: Vec3; t: number };
}

type PointEv = Extract<RallyEvent, { type: 'point' }>;

/** 記録から決まる乱数（0〜1） */
function hashRand(...xs: (number | string)[]): () => number {
  let h = 2166136261;
  for (const x of xs) for (const ch of String(x)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return () => {
    h += 0x6d2b79f5;
    let r = Math.imul(h ^ (h >>> 15), 1 | h);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<K extends string>(w: Record<K, number>, r: number): K {
  const keys = (Object.keys(w) as K[]).filter(k => w[k] > 0);
  const sum = keys.reduce((s, k) => s + w[k], 0);
  let x = r * sum;
  for (const k of keys) { x -= w[k]; if (x < 0) return k; }
  return keys[keys.length - 1];
}

/**
 * 喜ぶ・悔しがる動きの予定を、選手ごとに決める。
 * posAt：その時刻の位置、freeAt：動作・ジャンプ・倒れた体勢が終わって動ける時刻（得点の後）、height：身長（m）
 */
export function planEmotes(
  rec: RallyRecord, big: EmoteBig,
  posAt: (id: string, t: number) => Vec2, freeAt: (id: string, after: number) => number, height: (id: string) => number,
): Map<string, EmotePlan> {
  const out = new Map<string, EmotePlan>();
  const point = rec.events.find((e): e is PointEv => e.type === 'point');
  if (!point) return out;
  const E = EMOTE;
  const rnd = hashRand(rec.duration, point.t, rec.events.length, point.winner, rec.placements.map(p => p.playerId).join());
  const winner: TeamId = point.winner;
  const ids = (team: TeamId) => rec.placements.filter(p => p.team === team).map(p => p.playerId);
  const free = new Map<string, number>();
  for (const p of rec.placements) free.set(p.playerId, freeAt(p.playerId, point.t + E.delay + rnd() * E.spread));
  const pos = (id: string) => posAt(id, free.get(id)!);

  // ---- 得点した側 ----
  const wins = ids(winner);
  // 輪の中心になる選手：得点した選手 → 最後に触った味方 → コートの真ん中に近い選手
  const lastTouch = rec.events.filter(e => e.type === 'action' && e.t <= point.t && wins.includes(e.playerId)).pop();
  const fx = winner === 'A' ? -1 : 1;  // 自分のコートの側（x の符号）
  let key = point.playerId && wins.includes(point.playerId) ? point.playerId : lastTouch?.type === 'action' ? lastTouch.playerId : undefined;
  if (!key) key = [...wins].sort((a, b) => Math.hypot(pos(a).x - fx * 4.5, pos(a).y) - Math.hypot(pos(b).x - fx * 4.5, pos(b).y))[0];
  const kp = pos(key);
  let group = big > 0 ? [...wins] : wins.filter(id => Math.hypot(pos(id).x - kp.x, pos(id).y - kp.y) <= E.gatherR);
  if (group.length < 2) {
    const near = wins.filter(id => id !== key).sort((a, b) => Math.hypot(pos(a).x - kp.x, pos(a).y - kp.y) - Math.hypot(pos(b).x - kp.x, pos(b).y - kp.y))[0];
    group = [key, near];
  }
  // 輪の真ん中：ふだんは得点した選手の所、セット・試合はみんなの真ん中。ネットからは離す
  const cen = big > 0
    ? { x: group.reduce((s, id) => s + pos(id).x, 0) / group.length, y: group.reduce((s, id) => s + pos(id).y, 0) / group.length }
    : { x: (kp.x * 2 + group.reduce((s, id) => s + pos(id).x, 0) / group.length) / 3, y: (kp.y * 2 + group.reduce((s, id) => s + pos(id).y, 0) / group.length) / 3 };
  if (cen.x * fx < E.netGap) cen.x = fx * E.netGap;
  // 輪に並ぶ：今いる向きの順に、輪の上へ等しく並べる（重ならない）
  const ring = big > 0 ? E.ringBig : E.ring;
  const ang = (id: string) => Math.atan2(pos(id).y - cen.y, pos(id).x - cen.x);
  const sorted = [...group].sort((a, b) => ang(a) - ang(b));
  const a0 = ang(sorted[0]);
  const spots = new Map<string, Vec2>();
  sorted.forEach((id, i) => {
    const a = group.length === 2 ? ang(id) : a0 + (2 * Math.PI * i) / group.length;
    // 2人なら向かい合う（真ん中を挟んで）
    const aa = group.length === 2 ? (i === 0 ? a : ang(sorted[0]) + Math.PI) : a;
    spots.set(id, { x: cen.x + ring * Math.cos(aa), y: cen.y + ring * Math.sin(aa) });
  });
  const arrive = new Map<string, number>();
  for (const id of group) {
    const from = pos(id), to0 = spots.get(id)!;
    const t0 = free.get(id)!;
    const d = Math.hypot(to0.x - from.x, to0.y - from.y);
    if (d < E.minMove) { arrive.set(id, t0); continue; }
    // 間に合う所まで寄る
    const run = big > 0 ? E.runBig : E.run;
    const maxDur = Math.max(E.minDur, point.t + (big > 0 ? E.gatherByBig : E.gatherBy) - t0);
    const dur = Math.min(maxDur, Math.max(E.minDur, d / run));
    const k = Math.min(1, (dur * run) / d);
    const to = { x: from.x + (to0.x - from.x) * k, y: from.y + (to0.y - from.y) * k };
    out.set(id, { kind: 'fist', start: t0 + dur, big, move: { t: t0, from, to, dur }, faceTo: cen });
    arrive.set(id, t0 + dur);
  }
  // 形を選ぶ
  const used = new Set<string>();
  if (big === 0 && group.length >= 2) {
    // ハイタッチ：得点した選手と、いちばん近くに着いた味方
    const partner = group.filter(id => id !== key).sort((a, b) => {
      const pa = out.get(a)?.move?.to ?? pos(a), pb = out.get(b)?.move?.to ?? pos(b);
      return Math.hypot(pa.x - kp.x, pa.y - kp.y) - Math.hypot(pb.x - kp.x, pb.y - kp.y);
    })[0];
    if (partner && (EMOTE_DEBUG.cheer ? EMOTE_DEBUG.cheer === 'highFive' : rnd() < E.highFiveRate)) {
      const pa = out.get(key)?.move?.to ?? pos(key), pb = out.get(partner)?.move?.to ?? pos(partner);
      const h = Math.min(height(key), height(partner)) * E.highFive.height;
      const t = Math.max(arrive.get(key)!, arrive.get(partner)!) + E.highFive.reach;
      const mid = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
      const dd = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
      // 手の表面が合うように、それぞれ相手の側へボール1個分ずらした点に手を置く
      const off = (s: number) => ({ x: mid.x + s * (pb.x - pa.x) / dd * 0.09, y: mid.y + s * (pb.y - pa.y) / dd * 0.09, z: h });
      for (const [id, s, other] of [[key, 1, pb], [partner, -1, pa]] as const) {
        const prev = out.get(id);
        out.set(id, { ...(prev ?? {}), kind: 'highFive', start: arrive.get(id)!, big, faceTo: other, meet: { pos: off(s), t } });
        used.add(id);
      }
    }
  }
  for (const id of wins) {
    if (used.has(id)) continue;
    const kind: CheerKind = big > 0 ? (big === 2 || rnd() < 0.6 ? 'jump' : 'raise') : pick(E.cheerWeights, rnd());
    const prev = out.get(id);
    const start = arrive.get(id) ?? free.get(id)!;
    // 集まらない味方は、その場で輪の方を向いて喜ぶ
    out.set(id, { ...(prev ?? {}), kind: EMOTE_DEBUG.cheer ?? kind, start, big, faceTo: prev?.faceTo ?? cen });
  }

  // ---- 取られた側：その場で悔しがる ----
  for (const id of ids(winner === 'A' ? 'B' : 'A')) {
    const kind = pick(big > 0 ? E.sulkWeightsBig : E.sulkWeights, rnd());
    out.set(id, { kind: EMOTE_DEBUG.sulk ?? kind, start: free.get(id)! + rnd() * E.spread, big });
  }
  return out;
}

/** 跳んで喜ぶ時の高さ（m）。e：形を取り始めてからの時間 */
export function hopHeight(big: EmoteBig, e: number): number {
  const H = EMOTE.hop, i = big >= 2 ? 1 : 0;
  if (e < 0 || e > H.dur * H.count[i]) return 0;
  const u = (e % H.dur) / H.dur;
  return H.h[i] * 4 * u * (1 - u);
}
