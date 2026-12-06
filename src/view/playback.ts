// 記録（RallyRecord）から、ある時刻の見た目の状態を求める。描画はこれを使う。
// 試合計算の結果を読むだけで、計算はしない。
// 移動の始まり・終わりの時刻と位置は記録どおり。途中の速さの付け方（加速・減速）だけをここで決める。

import { RECORD } from '../sim/constants';
import { runDistAt, runProfile, runSpeedAt, type RunProfile } from '../sim/runCap';
import { ROLL, rollPath, type RollBounds } from './ballRoll';
import { EMOTE, hopHeight, planEmotes, type EmoteBig, type EmoteKind, type EmotePlan } from './emote';
import type { ActionType, BallSegment, RallyEvent, RallyRecord, Role, ServeType, TeamId, Vec2, Vec3 } from '../sim/types';

export type Pose = 'ready' | 'serve' | 'toss' | 'receive' | 'set' | 'spike' | 'block' | 'tip' | 'dig' | 'cover' | 'dive' | 'dump';

/** ジャンプの段階：踏み込み（沈む）→ 空中 → 着地（膝で沈む） */
export type JumpPhase = 'none' | 'prep' | 'air' | 'land';

/** 移動の種類：普通の移動／スパイクの助走（踏み切りに着く）／飛びつきの走り込み（触る時刻まで走る）／空中で流れる（ジャンプサーブ） */
export type MoveKind = 'none' | 'run' | 'approach' | 'dive' | 'air' | 'slide';

/**
 * ジャンプサーブの空中の流れ（見た目だけ。試合の計算は変えない）。
 * 打つ瞬間に、ボールが体の前（front m）・打つ腕の側の肩の上（RECORD.hitSide）に来るよう、空中で体を流す。
 * 前へ流れる時は、打った後も着地まで同じ速さで流れる
 */
export const SERVE_AIR = { front: 0.3 };

/** ボールに触る瞬間に手を寄せる情報 */
export interface Contact {
  /** 触る点（世界座標） */
  pos: Vec3;
  /** 寄せ具合 0〜1（触る瞬間に1） */
  w: number;
  /** both＝両手（レシーブ・トス・ブロック）、hit＝利き腕（スパイク・サーブ） */
  hands: 'both' | 'hit';
  action: ActionType;
  /** 両手の置き場所を手ごとに決める時（ブロック）：[右手, 左手]（世界座標） */
  handPos?: [Vec3, Vec3];
}

/**
 * ブロックの見せ方（見た目だけ。試合の計算は変えない）
 *   over：手をネットの上から相手側へ突き出す距離（m）
 *   spread：手の間隔の半分（1枚の時・外側の手）、meet：隣のブロッカーと内側の手どうしの間隔（m）、spreadMax：内側の手を寄せる上限
 *   release：着地のこれだけ前まで手を突き出したままにする（秒）
 *   turn：着地からこの時間は、ボールの方へ素早く振り向く（秒）
 *   handSide：体の位置と記録の手の位置がずれた時、手を横に出して合わせる上限（体の中心から、m）
 */
export const BLOCK_VIEW = { over: 0.15, spread: 0.17, meet: 0.08, spreadMax: 0.4, release: 0.1, turn: 0.5, handSide: 0.5 };

export interface PlayerFrame {
  id: string;
  team: TeamId;
  number: number;
  role: Role;
  /** 身長（m） */
  height: number;
  x: number;
  y: number;
  /** ジャンプの高さ（足が床から離れている分、m） */
  z: number;
  pose: Pose;
  /** ポーズの進み具合 0〜1（腕の振りなど） */
  poseT: number;
  /** 速度・加速度（世界座標、m/s・m/s²） */
  vx: number;
  vy: number;
  ax: number;
  ay: number;
  /** 移動の速さ（m/s） */
  speed: number;
  moveKind: MoveKind;
  /** 移動の中の進み具合 0〜1 */
  moveT: number;
  /** 今の移動の距離（m。動いていなければ0） */
  moveLen: number;
  jumpPhase: JumpPhase;
  /** ジャンプの段階の中の進み具合 0〜1 */
  jumpT: number;
  /** 片足で踏み切るジャンプ（ブロード） */
  oneFoot?: boolean;
  /** ブロックの跳び（踏み込み・空中・着地）：上体を起こしたまま真上に跳ぶ */
  blockJump?: boolean;
  /** 左利き（打つ腕が左。描画で腕の左右を入れ替える） */
  left?: boolean;
  /** サーブの種類（サーブのトス・打つ動作の間）。フローターとジャンプ系で腕の振りを変える */
  serveKind?: ServeType;
  contact?: Contact;
  /** 動作のために向く点（世界座標）。なければ移動の方向かボールの方を向く */
  faceTo?: Vec2;
  /** ブロックの着地の直後：ボールの方へ素早く振り向く */
  quickTurn?: boolean;
  /** バックトス（向いている方の後ろへ上げる） */
  setBack?: boolean;
  /** 飛び込み：触ってからの時間 t（秒、触る前は負）と、起き上がり終えるまでの時間 len（秒） */
  fall?: { t: number; len: number };
  /** 動作のポーズの中で、ボールに触る瞬間の進み具合（0〜1） */
  poseHit?: number;
  /** レシーブ・ディグの受け方：push＝膝で押し出す、absorb＝腕を引いて強いボールの勢いを吸う、lift＝アンダーハンドのトス（高く柔らかく運ぶ） */
  bump?: 'push' | 'absorb' | 'lift';
  /** 構え：receive＝サーブレシーブ、defend＝相手の攻撃を待つ守備、net＝ネット前でブロックに備える */
  stance?: Stance;
  /** 得点の後の喜ぶ・悔しがる動き（emote.ts）：形、形を取り始めてからの時間（秒）、大きさ */
  emote?: { kind: EmoteKind; t: number; big: EmoteBig };
  /** スプリットステップ（相手が打つ瞬間に合わせた小さな跳び）の進み具合 0〜1 */
  split?: number;
}

export type Stance = 'receive' | 'defend' | 'net';

/**
 * 構え：ネット前とみなす距離（m）。
 * スプリットステップ：相手が打つ時刻の before 秒前に跳び、dur 秒で着く。高さ h（m）。動いている（速さ moving 以上）選手はしない
 */
export const STANCE = { netDist: 2.0 };
export const SPLIT = { before: 0.2, dur: 0.3, h: 0.07, moving: 1.0 };

/** 踏み込み・着地の時間（秒） */
/**
 * 飛び込んだ後、床を滑る（描画だけ。触る時刻・位置は記録どおり）
 *   dist：走り込みの速さ fullSpeed m/秒の時に滑る距離（m）、dur：滑る時間（秒）
 */
export const SLIDE = { dist: 0.6, fullSpeed: 5, dur: 0.35 };
/**
 * フローターサーブ：記録の位置でトスを上げ、一歩踏み込んで打つ（描画だけ。打つ時刻・ボールの位置は記録どおり）
 *   step：踏み込む距離（m）。from：トスからこの秒数後に踏み込み始める
 */
export const FLOAT_STEP = { step: 0.25, from: 0.1 };
export const JUMP_PREP = 0.32;
export const JUMP_LAND = 0.35;

/** 触る瞬間に手を寄せ始める時間・離す時間（秒） */
const CONTACT_IN = 0.3;
const CONTACT_HOLD = 0.06;
const CONTACT_OUT = 0.22;
/**
 * 片手で打つ時（スパイク・フェイント・サーブ・ツーアタック）は、腕の振りで打つ点まで来るので、手を寄せるのは触る直前だけにする
 * （早くから寄せると、振りかぶった手が頭の真上から出てくるように見えるため）
 */
const CONTACT_IN_HIT = 0.05;
/** レシーブ・ディグ：飛んでくるボールがこの速さ（m/s）より速いディグは、腕を引いて勢いを吸う（サーブレシーブはいつも膝で押し出す） */
export const BUMP_VIEW = { hardSpeed: 13 };
/** オーバーハンドのトス：上げる先が、レフト側を向いた体の後ろへこれ（m）より回り込む時はバックトス */
export const SET_VIEW = { backFrom: 0.3 };

export interface Frame {
  t: number;
  players: PlayerFrame[];
  ball: Vec3;
  ballVisible: boolean;
  /** 得点が入った後なら、その情報 */
  point?: Extract<RallyEvent, { type: 'point' }>;
  /** 最後のスパイク（打点・到達点の表示用） */
  lastAttack?: Extract<RallyEvent, { type: 'action' }>;
}

interface MoveSeg {
  t: number; from: Vec2; to: Vec2; dur: number; kind: MoveKind;
  /** 走り（run）の速さの付け方：加速し終える時刻・減速し始める時刻（秒、移動の始まりから）と一番速いところ（m/s） */
  prof?: RunProfile;
}

type ActionEv = Extract<RallyEvent, { type: 'action' }>;
type JumpEv = Extract<RallyEvent, { type: 'jump' }>;
type PostureEv = Extract<RallyEvent, { type: 'posture' }>;

/** ポーズを取る時間（動作の時刻の前後、秒）。前の時間は「着いてから」に切り詰める */
export const POSE_WINDOW: Partial<Record<ActionType, { pose: Pose; before: number; after: number }>> = {
  serve: { pose: 'serve', before: 0.6, after: 0.25 },
  toss: { pose: 'toss', before: 0.2, after: 0.35 },
  receive: { pose: 'receive', before: 0.5, after: 0.3 },
  dig: { pose: 'dig', before: 0.4, after: 0.35 },
  set: { pose: 'set', before: 0.35, after: 0.2 },
  spike: { pose: 'spike', before: 0.35, after: 0.3 },
  tip: { pose: 'tip', before: 0.35, after: 0.25 },
  dump: { pose: 'dump', before: 0.35, after: 0.25 },
  block: { pose: 'block', before: 0.35, after: 0.35 },
  freeball: { pose: 'set', before: 0.3, after: 0.2 },
  cover: { pose: 'dig', before: 0.3, after: 0.3 },
};

const HANDS: Partial<Record<ActionType, Contact['hands']>> = {
  receive: 'both', dig: 'both', cover: 'both', set: 'both', freeball: 'both', block: 'both',
  spike: 'hit', tip: 'hit', serve: 'hit', dump: 'hit',
};

const isDive = (a: ActionEv) => (a.action === 'dig' || a.action === 'receive' || a.action === 'cover') && a.pos.z <= 0.3;

export class Playback {
  private moves = new Map<string, MoveSeg[]>();
  private jumps = new Map<string, JumpEv[]>();
  /** 体勢（倒れた・崩れた・着地）。倒れたら起き上がるまで寝ている */
  private postures = new Map<string, PostureEv[]>();
  private actions = new Map<string, ActionEv[]>();
  private place = new Map<string, Vec2>();
  /** すべての動作（時刻の順） */
  private allActions: ActionEv[] = [];

  /** ラリーの後にボールが弾んで転がる道すじ（見た目だけ。ballRoll.ts） */
  private roll: { t0: number; pts: Vec3[] };

  /** 得点の後の喜ぶ・悔しがる動き（選手ごと） */
  private emotes = new Map<string, EmotePlan>();
  /** 得点の時刻（得点の後は構えない） */
  private pointT = Infinity;

  /** emote：得点の後の動きの大きさ（0＝ふだん、1＝セット、2＝試合が決まった）。null なら動かさない（確認用） */
  constructor(public readonly rec: RallyRecord, bounds?: RollBounds, emote: EmoteBig | null = 0) {
    const lastSeg = rec.ball[rec.ball.length - 1];
    this.roll = lastSeg ? rollPath(lastSeg, bounds) : { t0: 0, pts: [] };
    for (const pl of rec.placements) {
      this.moves.set(pl.playerId, []);
      this.jumps.set(pl.playerId, []);
      this.postures.set(pl.playerId, []);
      this.actions.set(pl.playerId, []);
      this.place.set(pl.playerId, pl.pos);
    }
    this.allActions = rec.events.filter((e): e is ActionEv => e.type === 'action');
    for (const e of rec.events) {
      if (e.type === 'jump') this.jumps.get(e.playerId)!.push(e);
      if (e.type === 'posture') this.postures.get(e.playerId)!.push(e);
      else if (e.type === 'action') this.actions.get(e.playerId)!.push(e);
    }
    // 移動は、前の移動の途中からでも次の移動に切り替わる
    const cur = new Map<string, MoveSeg>();
    for (const pl of rec.placements) cur.set(pl.playerId, { t: 0, from: pl.pos, to: pl.pos, dur: 0, kind: 'run' });
    // 飛び込んだ後に床を滑る：走り込んだ勢いのまま、触った所から前へ少し流れる。
    // 立ち直った後に記録の移動で動き出す選手だけ（滑った所から歩き出す。次に触る位置は記録どおり）
    const slides: { id: string; t: number }[] = [];
    if (rec.events.some(e => e.type === 'posture')) {
      for (const [id, ps] of this.postures) {
        for (const p of ps) {
          if (p.kind !== 'dive') continue;
          const nextMove = rec.events.find(x => x.type === 'move' && x.playerId === id && x.t >= p.t + SLIDE.dur);
          const nextAct = this.actions.get(id)!.find(a => a.t > p.t + 1e-6);
          if (nextMove && (!nextAct || nextAct.t > nextMove.t)) slides.push({ id, t: p.t });
        }
      }
    }
    const slideFlush = (id: string, upTo: number) => {
      for (let i = 0; i < slides.length; i++) {
        const sl = slides[i];
        if (sl.id !== id || sl.t > upTo) continue;
        slides.splice(i--, 1);
        const prev = cur.get(id)!;
        if (prev.kind !== 'dive' || prev.dur <= 0 || Math.abs(prev.t + prev.dur - sl.t) > 0.05) continue;
        const dx = prev.to.x - prev.from.x, dy = prev.to.y - prev.from.y, len = Math.hypot(dx, dy);
        if (len < 0.3) continue;
        const d = SLIDE.dist * Math.min(1, len / prev.dur / SLIDE.fullSpeed);
        const from = segAt(prev, sl.t);
        const seg: MoveSeg = { t: sl.t, from, to: { x: from.x + (dx / len) * d, y: from.y + (dy / len) * d }, dur: SLIDE.dur, kind: 'slide' };
        this.moves.get(id)!.push(seg);
        cur.set(id, seg);
      }
    };
    for (const e of rec.events) {
      if (e.type !== 'move') continue;
      slideFlush(e.playerId, e.t);
      const prev = cur.get(e.playerId)!;
      const end = e.t + e.dur;
      // 踏み切りに着く移動は助走、飛びつきの時刻まで走る移動は走り込み
      let kind: MoveKind = 'run';
      if (this.jumps.get(e.playerId)!.some(j => Math.abs(j.t - end) < 0.03)) kind = 'approach';
      if (this.actions.get(e.playerId)!.some(a => this.diving(a) && Math.abs(a.t - end) < 0.03)) kind = 'dive';
      const seg: MoveSeg = { t: e.t, from: segAt(prev, e.t), to: e.to, dur: e.dur, kind };
      if (kind === 'run') {
        // 走っている途中なら、その速さのうち新しい向きの分を引き継ぐ。走り終わりにすぐ次の移動が続くなら減速しない
        const d = Math.hypot(e.to.x - seg.from.x, e.to.y - seg.from.y);
        let v0 = 0;
        if (prev.prof && e.t < prev.t + prev.dur && d > 1e-6) {
          const pd = Math.hypot(prev.to.x - prev.from.x, prev.to.y - prev.from.y);
          v0 = Math.max(0, runSpeedAt(prev.prof, prev.dur, e.t - prev.t)
            * ((prev.to.x - prev.from.x) * (e.to.x - seg.from.x) + (prev.to.y - prev.from.y) * (e.to.y - seg.from.y)) / (pd * d));
        }
        const next = rec.events.find(x => x.type === 'move' && x.playerId === e.playerId && x.t > e.t);
        seg.prof = runProfile(d, e.dur, v0, !!next && Math.abs(next.t - end) < 0.02);
      }
      this.moves.get(e.playerId)!.push(seg);
      cur.set(e.playerId, seg);
    }
    this.serveDrift(rec);
    this.floatStep();
    this.blockWalls();
    if (emote !== null) this.planEmotes(emote);
  }

  /** 得点の後の喜ぶ・悔しがる動き（emote.ts）。集まる選手は、動けるようになってから走って寄る */
  private planEmotes(big: EmoteBig) {
    const point = this.rec.events.find(e => e.type === 'point');
    if (!point) return;
    this.pointT = point.t;
    // 動ける時刻：得点の時の動作・ジャンプ（着地まで）・倒れた体勢・移動が終わってから
    const freeAt = (id: string, after: number) => {
      let f = after;
      for (const a of this.actions.get(id)!) {
        const w = POSE_WINDOW[a.action];
        if (a.t <= point.t && w) f = Math.max(f, a.t + w.after);
      }
      for (const j of this.jumps.get(id)!) if (j.t <= point.t) f = Math.max(f, j.t + j.dur + JUMP_LAND);
      for (const p of this.postures.get(id)!) if (p.t <= point.t + 0.01) f = Math.max(f, p.until);
      for (const m of this.moves.get(id)!) if (m.t <= point.t) f = Math.max(f, m.t + m.dur);
      return f;
    };
    const height = (id: string) => (this.rec.placements.find(p => p.playerId === id)?.height ?? 180) / 100;
    this.emotes = planEmotes(this.rec, big, (id, t) => this.posAt(id, t), freeAt, height);
    for (const [id, pl] of this.emotes) {
      if (!pl.move) continue;
      const m = pl.move;
      const segs = this.moves.get(id)!.filter(s => s.t < m.t);
      const d = Math.hypot(m.to.x - m.from.x, m.to.y - m.from.y);
      segs.push({ t: m.t, from: m.from, to: m.to, dur: m.dur, kind: 'run', prof: runProfile(d, m.dur, 0, false) });
      this.moves.set(id, segs);
    }
  }

  /** ブロックの手の置き場所（BLOCK_VIEW）。同じ時に跳ぶ2枚・3枚は、内側の手を寄せて壁にする */
  private blockHands = new Map<ActionEv, [Vec3, Vec3]>();
  private blockWalls() {
    const blocks = this.allActions.filter(a => a.action === 'block');
    for (const a of blocks) {
      const fx = a.team === 'A' ? 1 : -1;
      const mates = blocks.filter(b => b !== a && b.team === a.team && Math.abs(b.t - a.t) < 0.05);
      // 体の右＝ (0, −fx)。右・左の隣までの距離
      const side = (dir: number) => {
        const d = mates.map(b => (b.pos.y - a.pos.y) * -fx * dir).filter(x => x > 0);
        return d.length ? Math.min(BLOCK_VIEW.spreadMax, Math.max(BLOCK_VIEW.spread, Math.min(...d) / 2 - BLOCK_VIEW.meet / 2)) : BLOCK_VIEW.spread;
      };
      const x = fx * BLOCK_VIEW.over;
      // 体が跳んだ位置と記録の位置がずれていれば、手を横に出して合わせる（上限 handSide）
      const body = this.posAt(a.playerId, a.t);
      const cy = body.y + Math.max(-BLOCK_VIEW.handSide, Math.min(BLOCK_VIEW.handSide, a.pos.y - body.y));
      this.blockHands.set(a, [
        { x, y: cy - fx * side(1), z: a.pos.z },
        { x, y: cy + fx * side(-1), z: a.pos.z },
      ]);
    }
  }

  /** フローターサーブの踏み込み（FLOAT_STEP）：トスを上げてから一歩踏み込み、ボールの下へ入って打つ */
  private floatStep() {
    const sv = this.allActions.find(a => a.action === 'serve');
    if (!sv || sv.info?.serveType !== 'float') return;
    const toss = this.allActions.find(a => a.action === 'toss' && a.playerId === sv.playerId);
    const segs = this.moves.get(sv.playerId)!;
    if (!toss || segs.some(m => m.t < sv.t)) return;
    const at = this.place.get(sv.playerId)!;
    const fx = sv.team === 'A' ? 1 : -1;
    const to = { x: at.x + fx * FLOAT_STEP.step, y: at.y };
    const t0 = toss.t + FLOAT_STEP.from, t1 = sv.t - 0.05;
    const seg: MoveSeg = { t: t0, from: at, to, dur: Math.max(0.1, t1 - t0), kind: 'run' };
    segs.unshift(seg);
    // 次の移動は、踏み込んだ先から始める
    if (segs[1]) segs[1].from = segAt(seg, segs[1].t);
  }

  /** ジャンプサーブの空中の流れを、移動として足す（SERVE_AIR） */
  private serveDrift(rec: RallyRecord) {
    const sv = this.allActions.find(a => a.action === 'serve');
    if (!sv) return;
    const j = this.jumps.get(sv.playerId)?.find(x => x.t < sv.t && sv.t < x.t + x.dur);
    if (!j) return;
    const from = this.posAt(sv.playerId, j.t);
    const fx = sv.team === 'A' ? 1 : -1;
    const left = rec.placements.find(p => p.playerId === sv.playerId)?.hand === 'left';
    // 体の右（打つ腕が右なら）＝ 向き (fx, 0) を時計回りに90度
    const side = (left ? -1 : 1) * -fx;
    const want = { x: sv.pos.x - fx * SERVE_AIR.front, y: sv.pos.y - side * RECORD.hitSide };
    const rise = sv.t - j.t;
    const forward = (want.x - from.x) * fx > 0;
    const dur = forward ? j.dur : rise;
    const k = dur / rise;
    const to = { x: from.x + (want.x - from.x) * k, y: from.y + (want.y - from.y) * k };
    const segs = this.moves.get(sv.playerId)!;
    // 空中の間に始まる記録の移動は、着地の後へ回さずそのまま（着地後の移動は、流れた先から始まる）
    const i = segs.findIndex(x => x.t > j.t);
    const seg: MoveSeg = { t: j.t, from, to, dur, kind: 'air' };
    if (i < 0) segs.push(seg); else segs.splice(i, 0, seg);
    // 次の移動は、流れた先から始める
    const next = segs[segs.indexOf(seg) + 1];
    if (next) next.from = segAt(seg, next.t);
  }

  get duration(): number {
    return this.rec.duration;
  }

  private posAt(id: string, t: number): Vec2 {
    const segs = this.moves.get(id)!;
    for (let i = segs.length - 1; i >= 0; i--) if (segs[i].t <= t) return segAt(segs[i], t);
    return this.place.get(id)!;
  }

  /** その時刻に動いている移動（なければ undefined） */
  private segOf(id: string, t: number): MoveSeg | undefined {
    const segs = this.moves.get(id)!;
    for (let i = segs.length - 1; i >= 0; i--) if (segs[i].t <= t) return segs[i];
    return undefined;
  }

  /** その時刻の、チームごとの構え（相手がボールを持っている間だけ）と、相手が打つ時刻 */
  private stanceOf(t: number): { team?: TeamId; kind?: 'receive' | 'defend'; hits: { team: TeamId; t: number }[] } {
    const acts = this.allActions;
    const hits = acts.filter(a => a.action === 'serve' || a.action === 'spike' || a.action === 'tip' || a.action === 'dump').map(a => ({ team: a.team, t: a.t }));
    const serve = acts.find(a => a.action === 'serve');
    const last = [...acts].reverse().find(a => a.t <= t);
    // サーブを打つ前と、サーブが飛んでいる間は、受ける側がサーブレシーブの構え
    if (serve && (!last || last === serve || last.action === 'toss')) return { team: serve.team === 'A' ? 'B' : 'A', kind: 'receive', hits };
    if (!last || last.action === 'block') return { hits };
    // 相手が触った後（相手が攻撃を組み立てている・打った）は、守る側が構える
    return { team: last.team === 'A' ? 'B' : 'A', kind: 'defend', hits };
  }

  frame(t: number): Frame {
    const st = this.stanceOf(t);
    const players: PlayerFrame[] = this.rec.placements.map(pl => {
      const id = pl.playerId;
      const pos = this.posAt(id, t);
      // 速度・加速度（前後の位置の差から）
      const h = 0.04;
      const p0 = this.posAt(id, t - h), p1 = this.posAt(id, t + h);
      const pm = this.posAt(id, t - 2 * h), pp = this.posAt(id, t + 2 * h);
      const vx = (p1.x - p0.x) / (2 * h), vy = (p1.y - p0.y) / (2 * h);
      const ax = (pp.x - 2 * pos.x + pm.x) / (4 * h * h), ay = (pp.y - 2 * pos.y + pm.y) / (4 * h * h);
      const seg = this.segOf(id, t);
      let moveKind: MoveKind = 'none';
      let moveT = 0;
      let moveLen = 0;
      if (seg && seg.dur > 0 && t <= seg.t + seg.dur) {
        moveKind = seg.kind;
        moveT = (t - seg.t) / seg.dur;
        moveLen = Math.hypot(seg.to.x - seg.from.x, seg.to.y - seg.from.y);
      }

      let z = 0;
      let jumpPhase: JumpPhase = 'none';
      let jumpT = 0;
      let oneFoot = false;
      let blockJump = false;
      const isBlockJump = (j: { t: number; dur: number }) => this.actions.get(id)!.some(a => a.action === 'block' && a.t >= j.t && a.t <= j.t + j.dur);
      for (const j of this.jumps.get(id)!) {
        const ph0: JumpPhase = jumpPhase;
        if (t >= j.t && t <= j.t + j.dur) {
          const s = (t - j.t) / j.dur;
          z = Math.max(z, j.height * 4 * s * (1 - s));
          jumpPhase = 'air';
          jumpT = s;
          oneFoot = !!j.oneFoot;
        } else if (jumpPhase === 'none' && t >= j.t - JUMP_PREP && t < j.t) {
          jumpPhase = 'prep';
          jumpT = (t - (j.t - JUMP_PREP)) / JUMP_PREP;
          oneFoot = !!j.oneFoot;
        } else if (jumpPhase === 'none' && t > j.t + j.dur && t <= j.t + j.dur + JUMP_LAND) {
          jumpPhase = 'land';
          jumpT = (t - j.t - j.dur) / JUMP_LAND;
        }
        if (jumpPhase !== ph0) blockJump = isBlockJump(j);
      }

      let pose: Pose = 'ready';
      let poseT = 0;
      let contact: Contact | undefined;
      let faceTo: Vec2 | undefined;
      let quickTurn = false;
      let poseHit: number | undefined;
      let bump: PlayerFrame['bump'];
      let fall: PlayerFrame['fall'];
      let setBack = false;
      let serveKind: ServeType | undefined;
      for (const a of this.actions.get(id)!) {
        // ジャンプ系のサーブは、スパイクと同じ腕振りで打つ
        const jumpServe = a.action === 'serve' && !!a.info?.serveType && a.info.serveType !== 'float';
        // アンダーハンドのトス（リベロがフロントゾーンで上げる）は、レシーブと同じ腕の形で上げる
        const act: ActionType = a.action === 'set' && a.info?.underhand ? 'dig' : a.action;
        const w = jumpServe ? POSE_WINDOW.spike : POSE_WINDOW[act];
        if (!w) continue;
        const dive = this.diving(a);
        // 倒れた・崩れた体勢（記録の体勢）：立ち直るまでポーズを続ける
        const down = this.postureAt(id, a.t, 'dive'), lunge = this.postureAt(id, a.t, 'lunge');
        // 移動 → 着いてからポーズ：構え始めは「その動作に向けた移動が終わった時刻」より前にしない
        const arrive = this.arrivalBefore(id, a.t);
        let start = a.t - (dive ? 0.35 : w.before);
        if (!dive && !jumpServe && a.action !== 'spike' && a.action !== 'tip' && a.action !== 'toss') {
          start = Math.max(start, Math.min(arrive, a.t - 0.1));
        }
        let end = down ? down.until : a.t + (dive ? 0.6 : w.after);
        if (lunge) end = Math.max(end, lunge.until);
        // ブロック：跳んでいる間だけ腕を上げ、着地したらすぐボールの方へ振り向く
        const bj = a.action === 'block' ? this.jumps.get(id)!.find(j => j.t <= a.t + 0.05 && a.t <= j.t + j.dur) : undefined;
        if (bj) {
          end = bj.t + bj.dur;
          if (t > end && t <= end + BLOCK_VIEW.turn) quickTurn = true;
        }
        if (t >= start && t <= end) {
          if (a.action === 'serve' || a.action === 'toss') serveKind = a.info?.serveType;
          pose = dive ? 'dive' : w.pose;
          poseT = (t - start) / (end - start);
          faceTo = this.faceTarget(a);
          // オーバーハンドのトス：レフト側（自分の左のサイドライン）を向いて構え、後ろへ上げる時は向いたまま反って上げる
          if (a.action === 'set') {
            const left = a.team === 'A' ? 1 : -1;
            if ((faceTo.y - a.pos.y) * left < -SET_VIEW.backFrom) { setBack = true; faceTo = { x: a.pos.x, y: a.pos.y + left * 5 }; }
          }
          poseHit = (a.t - start) / (end - start);
          if (!dive && (w.pose === 'receive' || w.pose === 'dig')) bump = a.action === 'set' ? 'lift' : this.bumpOf(a);
          fall = dive ? { t: t - a.t, len: (down ? down.until : end) - a.t } : undefined;
        }
        // 触る瞬間、手を触る点に寄せる
        const hands = HANDS[act];
        if (hands) {
          const inStart = hands === 'hit' ? a.t - CONTACT_IN_HIT : Math.max(a.t - CONTACT_IN, Math.min(start, a.t - 0.1));
          let cw = 0;
          const hold = bj ? Math.max(CONTACT_HOLD, bj.t + bj.dur - BLOCK_VIEW.release - a.t) : CONTACT_HOLD;
          if (t >= inStart && t < a.t) cw = smooth((t - inStart) / (a.t - inStart));
          else if (t >= a.t && t <= a.t + hold) cw = 1;
          else if (t > a.t + hold && t < a.t + hold + CONTACT_OUT) cw = 1 - smooth((t - a.t - hold) / CONTACT_OUT);
          const hp = this.blockHands.get(a);
          if (cw > (contact?.w ?? 0)) contact = { pos: a.pos, w: cw, hands, action: act, ...(hp ? { handPos: hp } : {}) };
        }
      }
      // 得点の後：喜ぶ・悔しがる（形を取り始めたら、動作のポーズや構えより優先）
      const em = this.emotes.get(id);
      let emote: PlayerFrame['emote'];
      if (em && t >= em.start && pose === 'ready' && jumpPhase === 'none') {
        emote = { kind: em.kind, t: t - em.start, big: em.big };
        if (em.faceTo) faceTo = em.faceTo;
        if (em.kind === 'jump') z = Math.max(z, hopHeight(em.big, t - em.start));
        if (em.meet) {
          // ハイタッチ：打つ腕の手を、合わせる点へ伸ばし、少し合わせてから離す
          const H = EMOTE.highFive, m = em.meet;
          let cw = 0;
          if (t < m.t) cw = smooth((t - (m.t - H.reach)) / H.reach);
          else if (t <= m.t + H.hold) cw = 1;
          else cw = 1 - smooth((t - m.t - H.hold) / 0.2);
          if (cw > 0) contact = { pos: m.pos, w: cw, hands: 'hit', action: 'spike' };
        }
      } else if (em?.move && t >= em.move.t && em.faceTo && Math.hypot(em.faceTo.x - pos.x, em.faceTo.y - pos.y) > 0.3) {
        // 集まる途中は、輪の方を向いて寄る
        faceTo = em.faceTo;
      }
      // 構え：相手がボールを持っている間、守る側の選手（動作のポーズ・ジャンプの最中を除く）
      let stance: Stance | undefined;
      let split: number | undefined;
      const speed = Math.hypot(vx, vy);
      if (!emote && !(em && t > this.pointT) && st.team === pl.team && pose === 'ready' && jumpPhase === 'none') {
        stance = st.kind === 'receive' ? (pl.role === 'S' ? undefined : 'receive')
          : Math.abs(pos.x) < STANCE.netDist ? 'net' : 'defend';
        // スプリットステップ：相手が打つ瞬間に合わせて小さく跳ぶ
        if (stance && speed < SPLIT.moving) {
          for (const h of st.hits) {
            if (h.team === pl.team) continue;
            const u = (t - (h.t - SPLIT.before)) / SPLIT.dur;
            if (u > 0 && u < 1) { split = u; z = Math.max(z, SPLIT.h * Math.sin(Math.PI * u)); }
          }
        }
      }
      return {
        id, team: pl.team, number: pl.number, role: pl.role, height: pl.height / 100,
        ...(stance ? { stance } : {}), ...(split !== undefined ? { split } : {}),
        x: pos.x, y: pos.y, z, pose, poseT, vx, vy, ax, ay, speed, moveKind, moveT, moveLen,
        jumpPhase, jumpT, contact, faceTo, ...(poseHit !== undefined ? { poseHit } : {}), ...(fall ? { fall } : {}), ...(setBack ? { setBack } : {}), ...(bump ? { bump } : {}), ...(quickTurn ? { quickTurn } : {}), ...(oneFoot ? { oneFoot } : {}), ...(blockJump && jumpPhase !== 'none' ? { blockJump } : {}), ...(serveKind ? { serveKind } : {}), ...(pl.hand === 'left' ? { left: true } : {}), ...(emote ? { emote } : {}),
      };
    });

    let { pos: ball, visible } = ballAt(this.rec.ball, t);
    // 最後に床に落ちた後は、弾んで転がる
    if (this.roll.pts.length && t > this.roll.t0) {
      ball = this.roll.pts[Math.min(this.roll.pts.length - 1, Math.floor((t - this.roll.t0) / ROLL.dt))];
      visible = true;
    }
    let point: Frame['point'];
    let lastAttack: Frame['lastAttack'];
    for (const e of this.rec.events) {
      if (e.t > t) break;
      if (e.type === 'point') point = e;
      if (e.type === 'action' && (e.action === 'spike' || e.action === 'tip' || e.action === 'dump')) lastAttack = e;
    }
    return { t, players, ball, ballVisible: visible, point, lastAttack };
  }

  /** その時刻に向けた移動が終わる時刻（動いていなければ -∞） */
  private arrivalBefore(id: string, t: number): number {
    const seg = this.segOf(id, t);
    return seg ? seg.t + seg.dur : -Infinity;
  }

  /** その時刻に崩した体勢（記録の体勢）。なければ undefined */
  private postureAt(id: string, t: number, kind: PostureEv['kind']): PostureEv | undefined {
    return this.postures.get(id)!.find(p => p.kind === kind && Math.abs(p.t - t) < 0.01);
  }

  private hasPosture?: boolean;
  /** 飛び込んで触る：記録の体勢が「倒れた」。体勢のない古い記録は触る高さで決める */
  private diving(a: ActionEv): boolean {
    this.hasPosture ??= this.rec.events.some(e => e.type === 'posture');
    if (this.hasPosture) return !!this.postureAt(a.playerId, a.t, 'dive');
    return isDive(a);
  }

  /** レシーブ・ディグの受け方：速いボールのディグは勢いを吸い、それ以外は膝で押し出す */
  private bumpOf(a: ActionEv): 'push' | 'absorb' {
    if (a.action !== 'dig' && a.action !== 'cover') return 'push';
    const inc = this.rec.ball.find(s => Math.abs(s.t1 - a.t) < 0.005);
    if (!inc || inc.t1 <= inc.t0) return 'push';
    const d = Math.hypot(inc.to.x - inc.from.x, inc.to.y - inc.from.y, inc.to.z - inc.from.z);
    return d / (inc.t1 - inc.t0) > BUMP_VIEW.hardSpeed ? 'absorb' : 'push';
  }

  /** 動作の時に向く点：受けるボールは来る方向、トス・スパイク・サーブは打つ方向、ブロックはネットの向こう */
  private faceTarget(a: ActionEv): Vec2 {
    const segs = this.rec.ball;
    if (a.action === 'block') return { x: a.pos.x + (a.team === 'A' ? 3 : -3), y: a.pos.y };
    if (a.action === 'receive' || a.action === 'dig' || a.action === 'cover') {
      const inc = segs.find(s => Math.abs(s.t1 - a.t) < 0.005);
      if (inc) return inc.from;
    } else {
      const out = segs.find(s => Math.abs(s.t0 - a.t) < 0.005 && s.t1 > s.t0);
      if (out) return out.to;
    }
    return { x: a.team === 'A' ? 5 : -5, y: a.pos.y };
  }
}

const smooth = (k: number) => {
  const c = Math.min(1, Math.max(0, k));
  return c * c * (3 - 2 * c);
};

/**
 * 移動の途中の進み具合。始まりと終わりの時刻・位置は記録どおりで、速さの付け方だけ種類で変える。
 *   run：ゆっくり動き出して加速し、止まる前に減速する
 *   approach：踏み込むほど速くなる（減速しない）
 *   dive：加速したまま触る瞬間まで走り込む
 *   air：空中で同じ速さで流れる
 *   slide：飛び込んだ後、床を滑って止まる
 */
function progress(kind: MoveKind, k: number): number {
  if (kind === 'air') return k;
  if (kind === 'approach') return Math.pow(k, 1.7);
  if (kind === 'dive') return Math.pow(k, 1.35);
  if (kind === 'slide') return 1 - (1 - k) * (1 - k);  // 勢いのまま滑り出し、床との摩擦で止まる
  // 走りの速さの付け方がない時（距離0など）の出だしと止まり
  return k * k * (3 - 2 * k);
}

function segAt(s: MoveSeg, t: number): Vec2 {
  if (s.dur <= 0) return t >= s.t ? s.to : s.from;
  const k = Math.min(1, Math.max(0, (t - s.t) / s.dur));
  const d = Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y);
  const e = s.prof ? Math.min(1, runDistAt(s.prof, s.dur, k * s.dur) / d) : progress(s.kind, k);
  return { x: s.from.x + (s.to.x - s.from.x) * e, y: s.from.y + (s.to.y - s.from.y) * e };
}

export function ballAt(segs: BallSegment[], t: number): { pos: Vec3; visible: boolean } {
  if (!segs.length) return { pos: { x: 0, y: 0, z: 0 }, visible: false };
  if (t <= segs[0].t0) return { pos: segs[0].from, visible: true };
  for (const s of segs) {
    if (t >= s.t0 && t <= s.t1) {
      const k = s.t1 > s.t0 ? (t - s.t0) / (s.t1 - s.t0) : 1;
      return {
        pos: {
          x: s.from.x + (s.to.x - s.from.x) * k,
          y: s.from.y + (s.to.y - s.from.y) * k,
          z: Math.max(0.11, s.from.z + (s.to.z - s.from.z) * k + 4 * s.bulge * k * (1 - k)),
        },
        visible: true,
      };
    }
  }
  const last = segs[segs.length - 1];
  return { pos: { ...last.to, z: Math.max(0.11, last.to.z) }, visible: true };
}

/** 得点の一言（画面の端に出す） */
export function pointText(rec: RallyRecord, teamName: (t: TeamId) => string): string {
  const key = rec.placements.find(p => p.playerId === rec.keyPlayerId);
  const who = key ? `${teamName(key.team)} ${key.number}番` : '';
  const w = teamName(rec.winner);
  switch (rec.reason) {
    case 'kill': return `${who}のスパイク`;
    case 'tipKill': {
      const lastAct = rec.events.filter(e => e.type === 'action' && e.playerId === rec.keyPlayerId).pop();
      return lastAct?.type === 'action' && lastAct.action === 'dump' ? `${who}のツーアタック` : `${who}のフェイント`;
    }
    case 'blockKill': return `${who}のブロック`;
    case 'blockOut': return `${who}のブロックアウト`;
    case 'ace': return `${who}のサービスエース`;
    case 'serveFault': return `${who}のサーブミス`;
    case 'attackError': return `${who}のスパイクミス`;
    case 'receiveError': return `${who}のつなぎのミス`;
    case 'freeballDrop': return `${w}の得点（返球が落ちた）`;
    case 'netTouch': return `${who}のタッチネット`;
    case 'ballHandling': {
      const lastAct = rec.events.filter(e => e.type === 'action' && e.playerId === rec.keyPlayerId).pop();
      return lastAct?.type === 'action' && lastAct.info?.handling === 'catch' ? `${who}のキャッチ` : `${who}のダブルコンタクト`;
    }
  }
}
