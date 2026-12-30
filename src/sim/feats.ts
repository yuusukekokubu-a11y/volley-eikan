// 試合の活躍を数える（特能を覚えるきっかけ。spec.md「特能の覚え方」）。
// 1ラリーの記録から、選手ごとに「何を何本やったか」だけを数える。どの活躍で何を覚えるかは育成の側（grow/feats.ts）で決める。

import type { BallSegment, PointReason, RallyEvent, RallyRecord, TeamId } from './types';

type Act = Extract<RallyEvent, { type: 'action' }>;

/** 数えるもの。得点はすべて「自分で決めた得点」 */
export type FeatKey =
  | 'pts' | 'kills' | 'clutchPts' | 'errors' | 'netTouch'
  // サーブ：種類ごとのエース、1人のサーブで続けて取った点（一番長いもの）、途中出場のサーブで同じもの
  | 'ace' | 'aceFloat' | 'aceJumpFloat' | 'aceSpike' | 'serveRun' | 'subServeRun'
  // 攻撃の得点
  | 'straight' | 'cross' | 'tip' | 'blockOut' | 'second' | 'direct' | 'quick' | 'timeDiff' | 'high' | 'recycled'
  // ブロック
  | 'block' | 'blockFast' | 'oneTouch' | 'cover'
  // レシーブ（A＝セッターの近くに返した）
  | 'recvA' | 'recvAJumpFloat' | 'recvSoft' | 'digHard' | 'digTip' | 'digDive' | 'digA' | 'chase' | 'diveScore'
  // トス（その後に味方が決めた数）
  | 'assist' | 'assistQuick' | 'assistBack' | 'assistBad' | 'assistSpin' | 'assistGood' | 'assistJump' | 'assistFree' | 'secondAssist';

export type FeatCounts = Partial<Record<FeatKey, number>>;

/** 数える時の区切り */
export const FEAT_LINE = {
  /** セッターの近く（A）と見る位置のずれ（m）、勢いを殺したと見る回転・勢い */
  goodOffset: 1, softSpin: 0.15,
  /** 乱れた返球（m）・回転の残った返球 */
  badOffset: 2, spin: 0.4,
  /** ストレート・クロスを数えるのは、コートの端の方から打った時（|y|、m） */
  sideY: 1.5,
  /** 後ろへのトス：トスを上げた所より、これだけ後ろ（m） */
  back: 0.5,
  /** 最大値で持つもの（セットをまたいで足さない） */
  max: ['serveRun', 'subServeRun'] as FeatKey[],
};

const SCORE: Partial<Record<PointReason, 'attack' | 'block' | 'ace'>> = { kill: 'attack', tipKill: 'attack', blockOut: 'attack', blockKill: 'block', ace: 'ace' };
const ATTACK = new Set(['spike', 'tip', 'dump']);
const ERRORS = new Set<PointReason>(['serveFault', 'attackError', 'netTouch', 'ballHandling']);

/** b の活躍を a に足す */
export function addFeats(a: FeatCounts, b: FeatCounts): FeatCounts {
  for (const [k, v] of Object.entries(b) as [FeatKey, number][]) a[k] = FEAT_LINE.max.includes(k) ? Math.max(a[k] ?? 0, v) : (a[k] ?? 0) + v;
  return a;
}

/** 1セットの間、ラリーごとに数える */
export class FeatCounter {
  readonly counts: Record<string, FeatCounts> = {};
  private run = { id: '', n: 0 };

  /** clutch：セット終盤か。subbedIn：途中から入った選手 */
  add(rec: RallyRecord, clutch: boolean, subbedIn: readonly string[] = []) {
    const inc = (id: string, k: FeatKey) => { const c = (this.counts[id] ??= {}); c[k] = (c[k] ?? 0) + 1; };
    const top = (id: string, k: FeatKey, v: number) => { const c = (this.counts[id] ??= {}); c[k] = Math.max(c[k] ?? 0, v); };
    const acts = rec.events.filter((e): e is Act => e.type === 'action' && e.action !== 'toss' && e.action !== 'fakeJump');
    /** ブロックを除いた、ボールに触ったプレー */
    const touches = acts.filter(e => e.action !== 'block');
    const serve = touches[0];
    if (!serve) return;
    const key = rec.keyPlayerId;

    // ---- サーブ ----
    const kept = rec.winner === rec.serving;
    this.run = { id: serve.playerId, n: kept ? (this.run.id === serve.playerId ? this.run.n : 0) + 1 : 0 };
    top(serve.playerId, 'serveRun', this.run.n);
    if (subbedIn.includes(serve.playerId)) top(serve.playerId, 'subServeRun', this.run.n);
    if (rec.reason === 'ace') {
      inc(serve.playerId, 'ace');
      inc(serve.playerId, serve.info?.serveType === 'jumpFloat' ? 'aceJumpFloat' : serve.info?.serveType === 'spike' ? 'aceSpike' : 'aceFloat');
    }
    if (ERRORS.has(rec.reason)) {
      const who = rec.reason === 'serveFault' ? serve.playerId : key;
      if (who) inc(who, 'errors');
      if (who && rec.reason === 'netTouch') inc(who, 'netTouch');
    }

    // ---- レシーブ ----
    const dived = (e: Act) => rec.events.some(x => x.type === 'posture' && x.kind === 'dive' && x.playerId === e.playerId && Math.abs(x.t - e.t) < 0.3);
    const divers = new Set<string>();
    touches.forEach((e, i) => {
      const next = touches[i + 1];
      const up = !!next && next.team === e.team;
      const good = (e.info?.offset ?? 99) <= FEAT_LINE.goodOffset;
      if (e.action === 'receive' && good) {
        inc(e.playerId, 'recvA');
        if (serve.info?.serveType === 'jumpFloat') inc(e.playerId, 'recvAJumpFloat');
        if ((e.info?.spin ?? 1) <= FEAT_LINE.softSpin) inc(e.playerId, 'recvSoft');
      }
      if (e.action === 'dig' && e.info?.offset !== undefined && up) {
        const from = touches[i - 1];
        if (from?.action === 'tip' || from?.action === 'dump') inc(e.playerId, 'digTip');
        else if (from?.action === 'spike') inc(e.playerId, 'digHard');
        if (good) inc(e.playerId, 'digA');
        if (dived(e)) { inc(e.playerId, 'digDive'); divers.add(e.playerId); }
      }
      if (e.info?.chase && up) inc(e.playerId, 'chase');
      if (e.action === 'cover' && up) inc(e.playerId, 'cover');
    });

    // ---- ワンタッチ：ブロックに当たって自分のコートの側に上がり、味方が拾った ----
    for (const seg of rec.ball.filter((s: BallSegment) => s.kind === 'deflect')) {
      const near = acts.filter(e => e.action === 'block' && Math.abs(e.t - seg.t0) < 0.02).sort((a, b) => Math.abs(a.pos.y - seg.from.y) - Math.abs(b.pos.y - seg.from.y))[0];
      if (!near) continue;
      const at = touches.findIndex(e => e.t > near.t);
      if (at >= 0 && touches[at].team === near.team && touches[at + 1]?.team === near.team) inc(near.playerId, 'oneTouch');
    }

    // ---- 得点 ----
    const how = SCORE[rec.reason];
    if (!how || !key) return;
    inc(key, 'pts');
    if (clutch) inc(key, 'clutchPts');
    if (divers.has(key)) inc(key, 'diveScore');
    const last = [...touches].reverse().find(e => ATTACK.has(e.action));
    if (how === 'block') {
      inc(key, 'block');
      if (last?.info?.setType && last.info.setType !== 'high' && last.info.setType !== 'back') inc(key, 'blockFast');
      return;
    }
    if (how !== 'attack' || last?.playerId !== key) return;
    inc(key, 'kills');
    if (rec.reason === 'blockOut') inc(key, 'blockOut');
    if (last.action !== 'spike') inc(key, 'tip');
    if (last.info?.direct) inc(key, 'direct');
    const type = last.info?.setType;
    if (type === 'quick' || type === 'timeDiff' || type === 'high') inc(key, type);
    const land = [...rec.events].reverse().find((e): e is Extract<RallyEvent, { type: 'land' }> => e.type === 'land');
    if (last.action === 'spike' && land && Math.abs(last.pos.y) >= FEAT_LINE.sideY) inc(key, Math.sign(land.pos.y) === Math.sign(last.pos.y) ? 'straight' : 'cross');
    // 自分の攻撃が止められ、味方が拾って、もう一度自分で決めた
    const li = touches.indexOf(last);
    if (touches.some((e, i) => i < li && e.playerId === key && ATTACK.has(e.action) && touches[i + 1]?.team === e.team
      && acts.some(b => b.action === 'block' && b.team !== e.team && b.t >= e.t && b.t <= touches[i + 1].t))) inc(key, 'recycled');

    // ---- トス ----
    const set = touches[li - 1];
    if (set?.action !== 'set' || set.team !== last.team) return;
    if (set.info?.secondary) { inc(key, 'second'); inc(set.playerId, 'secondAssist'); return; }
    const pass = touches[li - 2];
    inc(set.playerId, 'assist');
    if (type === 'quick') inc(set.playerId, 'assistQuick');
    // 自分のコートから見て、右から左へ v が増える向き（rally.ts の world）。後ろは v が減る方
    const v = (e: Act, t: TeamId) => (t === 'A' ? e.pos.y : -e.pos.y);
    if (v(last, last.team) < v(set, last.team) - FEAT_LINE.back) inc(set.playerId, 'assistBack');
    if ((pass?.info?.offset ?? 0) > FEAT_LINE.badOffset) inc(set.playerId, 'assistBad');
    if ((pass?.info?.spin ?? 0) > FEAT_LINE.spin) inc(set.playerId, 'assistSpin');
    if ((pass?.info?.offset ?? 99) <= FEAT_LINE.goodOffset) inc(set.playerId, 'assistGood');
    if (set.info?.jumpSet) inc(set.playerId, 'assistJump');
    if ((last.info?.blockers?.length ?? 0) <= 1) inc(set.playerId, 'assistFree');
  }
}
