// 1年の進行（双六）。手札から進行カードを1枚選び、書いてある日数だけ進んで、止まったマスのパネル・イベントが起きる。
// 練習の効果は practice.ts。育成用の体力は練習で減り、緑パネルや休みで回復する（低いほど練習の伸びが落ちる）。
// 練習できなくなる「怪我の状態」はない。怪我はイベントの効果の1つ（events.ts）。調子は日々少しずつ変わる。
// お金：部費（年度の初めに入る）と、試合の勝利の報奨。機材を買うと体育館レベルが上がる。
// 描画は知らない。仮の画面（grow.html）はこの状態を見て操作するだけ。

import { Rng } from '../sim/rng';
import type { Gender, Player, Role, Squad, TrainKey } from '../sim/types';
import { gradeOf, TRAIN_KEYS } from '../sim/player';
import { TRUST } from '../sim/constants';
import { gainTrait, TRAITS } from '../sim/traits';
import { easeChance } from './traitEase';
import { canUseBook, learnPool } from './learn';
import { learnFromMatch, learnGold } from './feats';
import { bookName, bookPrice, countWin, emptyLibrary, randomBook, randomGoldBook, type Library } from './books';
import { MANAGER_SKILLS } from '../sim/manager';
import { branchRoads, campOf, dateOf, indexOf, makeBoard, weekdayOf, type BoardDay, type Panel } from './board';
import { drawCard, PRACTICE, type Card, type PracticeDef, type TeamPolicy } from './cards';
import { BOOKS, CAMP, DAYS_IN_YEAR, ENERGY, FIXED_EVENTS, HAND, MONEY, PRACTICE_MATCH, SATURDAY, SCHOOLS, TOURNAMENTS, REPUTATION, REST_TRUST, EVENT_AMOUNTS, EFFICIENCY, YELLOW_BONUS, type TournamentDef } from './constants';
import { autoLineup, autoRegister, checkRegistration, makeNationals, makePrefecture, makeSchoolPlayers, randomTactics, teamStrength, type School } from './school';
import { Tournament, type BoutSim, type Entry, type TournamentData } from './tournament';
import { applyMatchExp, outcomeOf, runMatch, setCount, type MatchOutcome } from './matchplay';
import { addReputation, learnSkill, rankOf, rollSkill, type OwnedSkill, type Reputation, type SkillSource } from './reputation';
import type { MatchOptions } from '../sim/game';
import { SURNAMES } from './names';
import { fill, TEXTS, type Message } from './texts';
import { addEfficiency, applyPractice, dailyCondition, EQUIPMENT, gymLevel } from './practice';
import { TRAINING_TEXT } from './panelEvents';
import { enroll, graduate, measure, type Graduate } from './roster';
import { LOOK_VERSION } from '../sim/look';
import { buildLineup, DEFAULT_TACTICS, type Lineup, type MatchPlan } from './lineup';
import { EVENTS, pickEvent, pickSome, resolveEvent, type EventDef, type EventWorld, type PendingEvent } from './events';

/** 練習を渡す口：使ったカードの練習・練習した日数・経験値の倍率（黄パネルで増える）・練習した選手 */
export type PracticeHook = (practice: PracticeDef, days: number, mul: number, players: Player[]) => void;

export interface SeasonOptions {
  seed: number;
  squad: Squad;
  year?: number;
  /** 男女（新入生を作る時に使う） */
  gender?: Gender;
  policy?: TeamPolicy;
  /** 印（年度をまたいで引き継ぐ） */
  flags?: Record<string, boolean>;
  money?: number;
  /** 持っている機材（ID） */
  equipment?: string[];
  /** イベントの一覧（省くとゲームのイベント。テストでは仮のイベントを渡す） */
  events?: EventDef[];
  onPractice?: PracticeHook;
  /** 県内の学校（育成全体で持つ。省くと seed から作る） */
  schools?: School[];
  /** 評判（育成全体で持つ。省くと弱小から） */
  reputation?: Reputation;
  /** 持っている監督特能（育成全体で持つ） */
  managerSkills?: OwnedSkill[];
  /** 卒業生の名簿（OBパネルで来るOB。いればOBパネルを置く） */
  obs?: Graduate[];
  /** 自分の学校の名前と県（育成全体で持つ） */
  school?: SchoolInfo;
  /** マネージャー（育成全体で持つ） */
  staff?: Staff;
  /** 特能の本（育成全体で持つ） */
  library?: Library;
  /** 試合前の設定（前の年度から引き継ぐ） */
  matchPlan?: MatchPlan;
}

/** 試合を待っている（大会の1試合・練習試合）。playMatch（結果だけ）か、試合画面で行って finishMatch で続ける */
export interface PendingMatch {
  kind: 'tournament' | 'practice';
  tournamentId?: TournamentDef['id'];
  /** 「インターハイ予選 2回戦」「練習試合」など */
  title: string;
  opponent: { id: string; name: string; strength: number };
  bestOf: 3 | 5;
  /** 登録の人数の決まりがある（大会） */
  limit: boolean;
  /** 練習試合の相手の格（同格以上に勝つと評判が上がる） */
  level?: MatchOpponent['level'];
}

/** 自分の学校の名前と県（名前は後で変えられる） */
export interface SchoolInfo {
  name: string;
  prefectureId: string;
}

/** マネージャー：選手と同じく生徒。毎年1人ずつ入学式で入り、3年の卒業式で抜ける（ふだんは各学年に1人ずつ、最大3人）。名前は名字だけ */
export interface Manager {
  name: string;
  enrollYear: number;
}

export interface Staff {
  managers: Manager[];
}

/** 台詞を話すマネージャー：一番上の学年 */
export function leadManager(staff: Staff): Manager | null {
  return [...staff.managers].sort((a, b) => a.enrollYear - b.enrollYear)[0] ?? null;
}

/** 監督特能を覚えられるが、3つ持っているので入れ替えか見送りを選ぶ（answerSkill で続ける） */
export interface SkillOffer {
  id: string;
  source: SkillSource;
}

const SOURCE_NAME: Record<SkillSource, string> = { seminar: '研修会', ob: 'OB', coach: '他校の監督', cup: '大会の実績' };

/** 試合の画面に渡すもの（自チーム＝A） */
export interface MatchSetup {
  options: MatchOptions;
  /** 先発（第1セットの始まり） */
  starters: string[];
  registered: string[];
}

const STOP_TOURNAMENTS = new Set<string>(Object.keys(TOURNAMENTS));

/** テスト用：他校同士の試合を、試合の計算ではなく強さの差の確率で決める（速く回すため） */
let quickBouts = false;
export function useQuickBouts(on = true) {
  quickBouts = on;
}

/** 文字列から種を作る */
function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) % 1000000007;
}

/** 1回の行動（カード・休み）の結果 */
export interface StepResult {
  /** 進んだ日数 */
  moved: number;
  /** 止まったマス */
  panel?: Panel;
  /** 分かれ道で、どちらの道を通るかを選ぶ必要がある（chooseBranch で続ける） */
  needBranch?: boolean;
  /** 起きたイベント（選択肢を待っている時は choose で続ける） */
  event?: PendingEvent;
  /** 練習指示を変えられる（月初め・練習指示カード） */
  practiceOpen?: boolean;
  /** 月初めを通り過ぎる途中で一時停止した（練習指示を変えてから resume で残りの日数を進む） */
  paused?: boolean;
  /** 練習試合申し込みカードを使った：3校から相手を選ぶ（chooseMatch で続ける） */
  matchChoices?: MatchOpponent[];
  /** 白パネルで他校から練習試合の申し込みが来た（answerInvite で続ける） */
  matchInvite?: MatchOpponent;
  /** 練習試合の日に止まった（試合とつなぐのは第3段階） */
  match?: ScheduledMatch;
  /** 監督特能の入れ替えか見送りを待っている（answerSkill で続ける） */
  skillOffer?: SkillOffer;
  /** 出来事の一言（仮の画面に出す） */
  notes: string[];
  /** 見せる文章（マネージャーの台詞など。仮の画面では順に出す） */
  messages?: Message[];
}

/** 練習試合の相手（仮。相手校の自動生成は第3段階。level は自チームと比べた強さ） */
export interface MatchOpponent {
  name: string;
  level: 'above' | 'equal' | 'below';
  /** 強さ（自チームの強さと level から決める） */
  strength: number;
}

/** 予定している練習試合。via：申し込みカード／他校からの申し込み／マネージャー（1年目の6月） */
export interface ScheduledMatch {
  day: number;
  opponent: MatchOpponent;
  via: 'card' | 'invite' | 'manager';
}

/** 止まるマスの見通し（preview の結果） */
export interface LandingPreview {
  /** 通る日（止まる日は含まない） */
  pass: number[];
  /** 止まる日と、その日の道（分かれ道で道がまだ決まっていなければ両方） */
  land: number;
  lanes: number[];
  /** 月初めで一時停止する日（練習指示を変えてから続きを進む） */
  pauses: number[];
  /** 止まる理由：書いてある日数／大会で止まる／練習試合・大会の次の回戦の日 */
  reason: 'days' | 'tournament' | 'match';
}

/** 1年度分のセーブする形（盤面も保存する。作り方を後で直しても、古いセーブの盤面は変わらない） */
export interface SeasonData {
  seed: number;
  year: number;
  board: BoardDay[];
  day: number;
  lane: number;
  hand: Card[];
  squad: Squad;
  policy: TeamPolicy;
  flags: Record<string, boolean>;
  money: number;
  equipment: string[];
  /** 待っているイベント（イベントは ID で持つ） */
  pending: SavedEvent | null;
  queue: SavedEvent[];
  /** 前の形のセーブ（2本の道が前から見えていた形）の、道を選ぶ待ち。読み込むと残りの日数をそのまま進む形にする */
  branchWait?: { left: number; card: Card | null } | null;
  branchOffer?: { start: number; roads: Panel[][] } | null;
  monthWait: { left: number; card: Card | null } | null;
  rng: number;
  gender: Gender;
  graduates: Graduate[];
  newcomerIds: string[];
  measured: { id: string; cm: number }[];
  practiceOpen: boolean;
  outbox: Message[];
  campEnding: boolean;
  tournaments: Partial<Record<TournamentDef['id'], TournamentData>>;
  qualified: Partial<Record<TournamentDef['id'], boolean>>;
  tournamentDay: number | null;
  pendingMatch: PendingMatch | null;
  repGained: number;
  skillOffer: SkillOffer | null;
  scheduledMatch: ScheduledMatch | null;
  matchChoices: MatchOpponent[] | null;
  matchInvite: MatchOpponent | null;
  cardEff?: Record<string, number> | null;
  matchPlan?: MatchPlan;
  regLock?: { tournamentId: string; ids: string[] } | null;
  lookVersion?: number;
}

interface SavedEvent {
  defId: string;
  subjectId?: string;
  groupIds?: string[];
  text: string;
  /** 特訓の2段目：挑戦する特能の候補 */
  traitIds?: string[];
}

/** 読み戻す時に、育成全体と共有するもの */
export interface SeasonLinks {
  schools: School[];
  reputation: Reputation;
  managerSkills: OwnedSkill[];
  obs: Graduate[];
  school: SchoolInfo;
  staff: Staff;
  library: Library;
  events?: EventDef[];
  onPractice?: PracticeHook;
}

export class Season {
  board: BoardDay[];
  year: number;
  /** 今いる日（年の中の日。0＝4月1日）と道（分かれ道の中では0か1） */
  day = 0;
  lane = 0;
  hand: Card[] = [];
  squad: Squad;
  policy: TeamPolicy;
  flags: Record<string, boolean> = {};
  money: number;
  /** 持っている機材（ID）。持っていると、その練習のカードが手札に出る。体育館レベルが上がる */
  equipment: string[];
  /** 選択肢を待っているイベント */
  pending: PendingEvent | null = null;
  /** 続けて起きるのを待っているイベント（通り過ぎた行事など。今のイベントが終わったら順に出す） */
  private queue: PendingEvent[] = [];
  /** 分かれ道で止まっている時の、残りの日数と使ったカード */
  /** ルート分岐：分岐パネルに止まった時に分かれた道（start の日から、道ごとのパネルの並び）。選ぶまで待つ */
  branchOffer: { start: number; roads: Panel[][] } | null = null;
  /** 月初めを通り過ぎる時に一時停止している時の、残りの日数と使ったカード（練習指示を変えてから resume で続ける） */
  private monthWait: { left: number; card: Card | null } | null = null;
  readonly events: EventDef[];
  private rng: Rng;
  private onPractice?: PracticeHook;
  log: string[] = [];
  readonly gender: Gender;
  /** この年度に卒業した選手（卒業式で入る。名簿は育成全体の側で持つ） */
  graduates: Graduate[] = [];
  /** この年度に入部した選手と、身体測定の結果（仮の画面で見せる用） */
  newcomers: Player[] = [];
  measured: { id: string; cm: number }[] = [];
  /** 練習指示を変えられる状態（月初めに止まった時・練習指示カードを使った時。次に進むと閉じる）。4月1日は最初から開いている */
  practiceOpen = true;
  /** 見せる文章（次の行動の結果で返す） */
  private outbox: Message[] = [];
  /** 今使っている練習カードで効く練習効率（選手ごと。カードを使った時に取り出す） */
  private cardEff: Record<string, number> | null = null;
  /** 試合前の設定（スタメン・並び・作戦）。前の試合から引き継ぐ */
  matchPlan: MatchPlan = { lineup: null, tactics: { ...DEFAULT_TACTICS } };
  /** 大会の登録（1試合目の後は、その大会の間は変えられない） */
  regLock: { tournamentId: string; ids: string[] } | null = null;
  /** 相手校の選手の見た目を決める部品の一覧の版（年度の初めの版。部品を足しても、その年の見た目は変わらない） */
  lookVersion = LOOK_VERSION;
  private readonly effOf = (p: Player): number => this.cardEff?.[p.id] ?? 1;
  /** 合宿の最後の日を過ぎた（その日の練習の後に、終わりの台詞を出す） */
  private campEnding = false;
  /** 県内の学校 */
  readonly schools: School[];
  private readonly seed: number;
  /** この年度の大会 */
  tournaments: Partial<Record<TournamentDef['id'], Tournament>> = {};
  /** 予選を勝ち抜いて出られる本戦 */
  qualified: Partial<Record<TournamentDef['id'], boolean>> = {};
  /** 予選の次の回戦の日（その日に止まる） */
  tournamentDay: number | null = null;
  /** 試合を待っている */
  pendingMatch: PendingMatch | null = null;
  /** 評判（育成全体と共有） */
  readonly reputation: Reputation;
  /** 持っている監督特能（育成全体と共有） */
  readonly managerSkills: OwnedSkill[];
  /** この年度に得た評判の点（年度の終わりの下がり方に使う） */
  repGained = 0;
  /** 監督特能の入れ替えか見送りを待っている */
  skillOffer: SkillOffer | null = null;
  /** 卒業生の名簿（育成全体と共有） */
  private readonly obs: Graduate[];
  /** 自分の学校の名前と県・マネージャー（育成全体と共有） */
  readonly school: SchoolInfo;
  readonly staff: Staff;
  /** 特能の本：持っている本と、買い物に並ぶ本（育成全体と共有） */
  readonly library: Library;
  /** 予定している練習試合（1つまで） */
  scheduledMatch: ScheduledMatch | null = null;
  /** 申し込みカードを使って、相手を選ぶのを待っている3校 */
  matchChoices: MatchOpponent[] | null = null;
  /** 他校からの申し込みの返事を待っている */
  matchInvite: MatchOpponent | null = null;

  constructor(o: SeasonOptions) {
    this.board = makeBoard(o.seed, { ob: !!o.obs?.length });
    this.year = o.year ?? 1;
    this.squad = o.squad;
    this.policy = o.policy ?? 'all';
    this.gender = o.gender ?? 'male';
    this.flags = o.flags ?? {};
    // 年度の初めに部費が入る（評判による増減は第3段階で）
    this.reputation = o.reputation ?? { points: 0 };
    this.managerSkills = o.managerSkills ?? [];
    this.obs = o.obs ?? [];
    this.school = o.school ?? { name: '自校', prefectureId: 'tokyo' };
    this.staff = o.staff ?? { managers: [] };
    this.library = o.library ?? emptyLibrary();
    if (o.matchPlan) this.matchPlan = o.matchPlan;
    this.money = o.money ?? REPUTATION.budget[rankOf(this.reputation.points)];
    this.equipment = [...(o.equipment ?? [])];
    this.events = o.events ?? EVENTS;
    this.rng = new Rng(o.seed * 131 + 17);
    this.onPractice = o.onPractice;
    this.seed = o.seed;
    this.schools = o.schools ?? makePrefecture(o.seed, o.school?.prefectureId);
    for (let i = 0; i < HAND.size; i++) this.hand.push(this.draw());
  }

  /** 見せる文章をためる（行動の結果で返す） */
  private say(text: string, speaker?: 'manager') {
    this.outbox.push(speaker ? { speaker, text } : { text });
  }

  /** ためた文章を取り出す */
  private drain(): { messages?: Message[] } {
    if (!this.outbox.length) return {};
    const messages = this.outbox;
    this.outbox = [];
    return { messages };
  }

  /** 日付の「〇日」 */
  private dayOfMonth(day: number): number {
    return dateOf(day).day;
  }

  /** 1年目の6月に1回、マネージャーが練習試合を組む（6月に入って最初に止まった時に知らせる） */
  private managerMatch() {
    if (this.year !== 1 || this.flags.managerMatchDone || this.scheduledMatch) return;
    if (this.day < indexOf(6, 2) || this.date.month !== 6) return;
    const d = this.saturdayFrom(indexOf(PRACTICE_MATCH.firstYear.month, PRACTICE_MATCH.firstYear.day));
    const opponent = this.makeOpponent();
    this.scheduledMatch = { day: d, opponent, via: 'manager' };
    this.flags.managerMatchDone = true;
    this.say(fill(TEXTS.managerMatch, { day: this.dayOfMonth(d), school: opponent.name }), 'manager');
  }

  /** 曜日（0＝日曜 … 6＝土曜） */
  weekday(day = this.day): number {
    return weekdayOf(this.year, day);
  }

  /** from 以降で最初の土曜日 */
  private saturdayFrom(from: number): number {
    let d = from;
    while (this.weekday(d) !== SATURDAY) d++;
    return d;
  }

  /** 練習試合の相手（仮の名前と強さ） */
  private makeOpponent(): MatchOpponent {
    const level = this.rng.pick(['above', 'equal', 'below'] as const);
    const g = SCHOOLS.practiceGap;
    const strength = Math.round((this.ownStrength() + g[level] + this.rng.normal() * g.noise) * 10) / 10;
    return { name: `${this.rng.pick(SURNAMES)}高校`, level, strength };
  }

  /** 自チームの強さ（自動で決めた先発7人の6能力の平均） */
  ownStrength(): number {
    const ps = this.active();
    return ps.length >= 6 ? teamStrength(ps) : 0;
  }

  /** 大会が近い（closeDays 日以内）ので、練習試合を申し込めない */
  matchClosed(): boolean {
    if (this.tournamentDay !== null && this.tournamentDay - this.day <= PRACTICE_MATCH.closeDays) return true;
    return FIXED_EVENTS.some(f => {
      if (!f.stop) return false;
      const d = indexOf(f.month, f.day);
      return d >= this.day && d - this.day <= PRACTICE_MATCH.closeDays;
    });
  }

  /** そのカードを今使えるか（申し込みカードは、大会が近い時・もう予定がある時は使えない） */
  canUse(card: Card): boolean {
    if (card.special === 'matchOffer') return !this.matchClosed() && !this.scheduledMatch && this.saturdayFrom(this.day + 1) < DAYS_IN_YEAR - 1;
    return true;
  }

  /** 今使える最初のカードの番号（確認用スクリプト・テスト用） */
  firstUsable(): number {
    return this.hand.findIndex(c => this.canUse(c));
  }

  /** 申し込みカードの3校から、相手を選ぶ（次の土曜日に試合） */
  chooseMatch(i: number) {
    if (!this.matchChoices) throw new Error('相手を選ぶ場面ではありません');
    const opp = this.matchChoices[i];
    if (!opp) throw new Error('その学校はありません');
    this.matchChoices = null;
    this.scheduledMatch = { day: this.saturdayFrom(this.day + 1), opponent: opp, via: 'card' };
    return { text: fill(TEXTS.matchDecided, { school: opp.name, day: this.dayOfMonth(this.scheduledMatch.day) }) } as Message;
  }

  /** 他校からの申し込みに返事をする（受けると次の土曜日に試合） */
  answerInvite(accept: boolean) {
    if (!this.matchInvite) throw new Error('申し込みは来ていません');
    const opp = this.matchInvite;
    this.matchInvite = null;
    if (!accept) return null;
    this.scheduledMatch = { day: this.saturdayFrom(this.day + 1), opponent: opp, via: 'invite' };
    return { text: fill(TEXTS.matchDecided, { school: opp.name, day: this.dayOfMonth(this.scheduledMatch.day) }) } as Message;
  }

  /** 1枚引く。合宿中は練習カードだけ。練習試合申し込みカードは手札に1枚まで（使えない時期に手札が埋まらないように） */
  private draw(): Card {
    for (;;) {
      const c = drawCard(this.rng, this.policy, this.equipment, !!campOf(this.day));
      if (c.special !== 'matchOffer' || !this.hand.some(h => h.special === 'matchOffer')) return c;
    }
  }

  /** 合宿中は手札が練習カードだけになる（ほかのカードは練習カードに入れ替わる） */
  private campHand() {
    if (!campOf(this.day)) return;
    this.hand = this.hand.map(c => c.special ? drawCard(this.rng, this.policy, this.equipment, true) : c);
  }

  get date(): { month: number; day: number } {
    return dateOf(this.day);
  }

  get over(): boolean {
    return this.day >= DAYS_IN_YEAR - 1;
  }

  /** その日の、今の道のパネル */
  panelAt(day: number, lane = this.lane): Panel {
    const d = this.board[day];
    return d.lanes[Math.min(lane, d.lanes.length - 1)];
  }

  /** この先 n 日分のマス（仮の画面で見せる用） */
  ahead(n: number): BoardDay[] {
    return this.board.slice(this.day + 1, this.day + 1 + n);
  }

  /** 手札の i 枚目のカードを使う */
  useCard(i: number): StepResult {
    this.ready();
    const card = this.hand[i];
    if (!card) throw new Error('そのカードはありません');
    if (!this.canUse(card)) throw new Error(this.scheduledMatch ? 'もう練習試合の予定があります' : '大会が近いので、練習試合は申し込めません');
    this.hand.splice(i, 1);
    this.hand.push(this.draw());
    this.cardEff = null;
    if (card.special === 'instruction') {
      this.practiceOpen = true;
      return { moved: 0, practiceOpen: true, notes: ['練習指示カード'] };
    }
    if (card.special === 'rest') {
      // 休養：書いてある日数だけ進み、その間は練習しないで体力が回復する。数人の信頼度が少し上がる
      this.practiceOpen = false;
      const ps = [...this.active()];
      const n = Math.min(ps.length, REST_TRUST.min + Math.floor(this.rng.range(0, REST_TRUST.max - REST_TRUST.min + 1)));
      const got: Player[] = [];
      for (let k = 0; k < n; k++) got.push(...ps.splice(Math.floor(this.rng.range(0, ps.length)), 1));
      for (const p of got) p.trust = Math.min(TRUST.max, p.trust + REST_TRUST.delta);
      const r = this.move(card.days, null);
      r.notes.unshift('休養');
      return r;
    }
    if (card.special === 'matchOffer') {
      this.matchChoices = Array.from({ length: PRACTICE_MATCH.candidates }, () => this.makeOpponent());
      return { moved: 0, matchChoices: this.matchChoices, notes: ['練習試合申し込みカード'], messages: [{ text: TEXTS.matchAsk }] };
    }
    this.practiceOpen = false;
    // 練習効率：このカードで使う分を取り出し、残りの回数を1つ減らす（イベントで足された効き目は次の練習カードから）
    this.cardEff = {};
    for (const p of this.active()) {
      if (!p.efficiency) continue;
      this.cardEff[p.id] = p.efficiency.mul;
      p.efficiency.left--;
      if (p.efficiency.left <= 0) p.efficiency = null;
    }
    return this.move(card.days, card);
  }

  /** 体育館レベル（持っている機材の数と種類で決まる） */
  get gym(): number {
    return gymLevel(this.equipment);
  }

  /** 機材を買う。値段が足りなければ買えない */
  buy(id: string) {
    const eq = EQUIPMENT.find(e => e.id === id);
    if (!eq) throw new Error(`機材がありません: ${id}`);
    if (this.equipment.includes(id)) throw new Error('もう持っています');
    const price = MONEY.price[eq.equipment as 'basic' | 'advanced'];
    if (this.money < price) throw new Error('お金が足りません');
    this.money -= price;
    this.equipment.push(id);
  }

  /** 試合に勝った時の報奨（練習試合／大会。大会は round 回戦ほど多い）。試合とつなぐのは練習試合・大会の段階で */
  rewardWin(kind: 'practice' | 'tournament', round = 1): number {
    const v = kind === 'practice' ? MONEY.winPractice : Math.round(MONEY.winTournament * Math.pow(MONEY.roundMul, round - 1));
    this.money += v;
    return v;
  }

  /** ルート分岐：分岐パネルに止まった時に分かれた道のうち、通る道（0〜BRANCH.roads-1）を選ぶ。選んだ道が盤面になる */
  chooseBranch(lane: number): StepResult {
    const o = this.branchOffer;
    if (!o) throw new Error('分かれ道ではありません');
    if (!o.roads[lane]) throw new Error('その道はありません');
    o.roads[lane].forEach((panel, k) => { this.board[o.start + k].lanes = [panel]; });
    this.branchOffer = null;
    return { moved: 0, notes: [], ...this.drain() };
  }

  /** ルート分岐で、道を選ぶのを待っている */
  get needBranch(): boolean {
    return !!this.branchOffer;
  }

  /** 月初めを通り過ぎる途中で一時停止している */
  get paused(): boolean {
    return !!this.monthWait;
  }

  /** 月初めの一時停止から、残りの日数を進む（練習指示はここで閉じる） */
  resume(): StepResult {
    if (!this.monthWait) throw new Error('一時停止していません');
    const { left, card } = this.monthWait;
    this.monthWait = null;
    this.practiceOpen = false;
    return this.move(left, card);
  }

  /** 起きているイベントの選択肢を選ぶ。続けて起きるイベントがあれば、それを返す */
  choose(index?: number): PendingEvent | null {
    if (!this.pending) throw new Error('イベントは起きていません');
    const ev = this.pending;
    const w = this.world();
    if (ev.def.special === 'training') {
      // 1段目：選んだ選手が挑戦する特能を、候補から選ぶ（2段目）
      this.pending = this.trainingStep2(ev, index ?? 0) ?? this.queue.shift() ?? null;
      return this.pending;
    } else if (ev.def.special === 'trainingTrait') {
      this.training(ev, index ?? 0);
      this.pending = this.queue.shift() ?? null;
    } else {
      this.pending = resolveEvent(ev, w, this.events, this.rng, index) ?? this.queue.shift() ?? null;
      this.money = w.money;
      if (ev.resultText) this.say(ev.resultText);
    }
    // 待っていたイベントが選択肢のないものなら、文章を出して、すぐに効果をかけて次へ
    if (this.pending && !this.pending.def.choices?.length) { this.say(this.pending.text, this.pending.def.speaker); return this.choose(); }
    return this.pending;
  }

  /** 特訓の2段目：選んだ選手が挑戦する特能の候補（その選手のポジションに合う青特能と解禁型から、まだ持っていないもの3つ） */
  private trainingStep2(ev: PendingEvent, index: number): PendingEvent | null {
    const p = this.squad.players.find(x => x.id === ev.groupIds?.[index]);
    if (!p) return null;
    const pool = learnPool(p, TRAIN_KEYS);
    const ids = pool.map(t => t.id);
    const picks: string[] = [];
    while (picks.length < EVENT_AMOUNTS.trainingTraits && ids.length) picks.push(ids.splice(Math.floor(this.rng.next() * ids.length), 1)[0]);
    return makeTrainingTrait(ev.def, p, picks);
  }

  /** 特訓の結果：信頼が高いほど成功しやすい（画面には出さない）。成功するとその特能を覚える。どちらでも練習効率と信頼が上がる */
  private training(ev: PendingEvent, index: number) {
    const p = this.squad.players.find(x => x.id === ev.groupIds?.[0]);
    const t = TRAITS[ev.traitIds?.[index] ?? ''];
    if (!p) return;
    const ok = !!t && this.rng.chance(Math.min(1, easeChance(t.id) * (1 + p.trust * EVENT_AMOUNTS.trainingPerTrust)));
    p.trust = Math.min(TRUST.max, p.trust + EVENT_AMOUNTS.trainingTrust);
    if (ok) {
      gainTrait(p, t.id);
      addEfficiency(p, EFFICIENCY.up.normal, 1);
      this.say(fill(TRAINING_TEXT.success, { name: p.name, trait: t.name }));
    } else {
      addEfficiency(p, EFFICIENCY.up.small, 1);
      this.say(fill(TRAINING_TEXT.fail, { name: p.name }));
    }
  }

  /** 見せる文章を取り出す（選択肢を選んだ後などに、画面が出す） */
  takeMessages(): Message[] {
    return this.drain().messages ?? [];
  }

  /** 練習指示を変える（月初めと、練習指示カードを使った時だけ。引退した選手は変えられない） */
  setPractice(playerId: string, change: { focus?: TrainKey | 'auto'; position?: Role }) {
    if (!this.practiceOpen) throw new Error('練習指示を変えられるのは、毎月1日と練習指示カードを使った時です');
    const p = this.players().find(x => x.id === playerId);
    if (!p) throw new Error('部員がいません');
    if (p.retired) throw new Error('引退した選手です');
    if (change.focus) p.practice.focus = change.focus;
    if (change.position) p.practice.position = change.position;
  }

  private ready() {
    if (this.pendingMatch) throw new Error('試合をしてください');
    if (this.skillOffer) throw new Error('監督特能を入れ替えるか見送るかを選んでください');
    if (this.matchChoices) throw new Error('練習試合の相手を選んでください');
    if (this.matchInvite) throw new Error('練習試合の申し込みに返事をしてください');
    if (this.pending) throw new Error('イベントの選択肢を先に選んでください');
    if (this.branchOffer) throw new Error('分かれ道で道を選んでください');
    if (this.monthWait) throw new Error('練習指示を変えたら、続きを進んでください');
    if (this.over) throw new Error('1年が終わりました');
  }

  private world(): EventWorld {
    return { year: this.year, month: this.date.month, players: this.active(), flags: this.flags, money: this.money };
  }

  private players(): Player[] {
    return this.squad.players;
  }

  /** 練習・イベントに出る部員（引退した3年生は出ない） */
  private active(): Player[] {
    return this.squad.players.filter(p => !p.retired);
  }

  /**
   * days 日進む。card が練習の進行カードなら、その日数だけ練習する（休みなら回復する）。
   * 定期イベントのマスでは、残りの日数があっても止まる。分岐パネルにちょうど止まった時は、道を選ぶまで待つ
   */
  private move(days: number, card: Card | null): StepResult {
    const notes: string[] = [];
    let moved = 0;
    let campMoved = 0;
    let left = days;
    while (left > 0 && !this.over) {
      this.day++;
      if (this.board[this.day].lanes.length === 1) this.lane = 0;
      moved++;
      left--;
      this.passDay(card);
      if (campOf(this.day) && card) campMoved++;
      if (campOf(this.day) && !campOf(this.day + 1)) this.campEnding = true;
      const here = this.panelAt(this.day);
      // 月初め：練習指示を変える日。通り過ぎても止まる
      const first = dateOf(this.day).day === 1;
      if (first) this.openMonth(notes);
      const matchDay = this.scheduledMatch?.day === this.day;
      // 大会と練習試合の日は必ず止まる。それ以外の行事は止まらず、通り過ぎても起きる（止まった時は下の land で起きる）
      const stop = here.kind === 'fixed' && this.stopsAt(here.fixedId!);
      const tourDay = this.tournamentDay === this.day;
      if (stop || matchDay || tourDay) break;
      // 月初めは一時停止するだけ（練習指示を変えてから残りの日数を進む）。ちょうど止まった時は普通に止まる
      if (first && left > 0) {
        if (here.kind === 'fixed') this.land(here, card, notes);
        this.monthWait = { left, card };
        this.afterDays(moved, card, notes, campMoved);
        this.managerMatch();
        return { moved, paused: true, practiceOpen: true, notes, ...this.drain() };
      }
      if (here.kind === 'fixed' && left > 0) this.land(here, card, notes);
    }
    this.afterDays(moved, card, notes, campMoved);
    const panel = this.panelAt(this.day);
    // 練習試合の日：試合をする（つなぐのは第3段階）。マネージャーが組んだものはそのイベントも起きる
    let match: ScheduledMatch | undefined;
    if (this.scheduledMatch?.day === this.day) {
      match = this.scheduledMatch;
      this.scheduledMatch = null;
      notes.push(`練習試合：${match.opponent.name}`);
      const o = match.opponent;
      this.pendingMatch = { kind: 'practice', title: '練習試合', opponent: { id: `pm-${this.day}`, name: o.name, strength: o.strength }, bestOf: 3, limit: false, level: o.level };
      this.trigger({ fixed: match.via === 'manager' ? 'managerMatch' : 'practiceMatch' }, '', notes);
    }
    // 予選の次の回戦の日
    if (this.tournamentDay === this.day) {
      this.tournamentDay = null;
      this.nextBout(notes);
    }
    const event = this.land(panel, card, notes);
    this.campHand();
    this.managerMatch();
    return {
      ...this.drain(),
      moved, panel, event: event ?? undefined, notes,
      ...(this.practiceOpen ? { practiceOpen: true } : {}),
      ...(this.matchInvite ? { matchInvite: this.matchInvite } : {}),
      ...(this.skillOffer ? { skillOffer: this.skillOffer } : {}),
      ...(match ? { match } : {}),
      ...(this.branchOffer ? { needBranch: true } : {}),
    };
  }

  // ---------------- 大会・試合 ----------------

  /** その行事の日に止まるか：大会以外は stop のとおり。本戦は予選を勝ち抜いた時だけ */
  private stopsAt(fixedId: string): boolean {
    const f = FIXED_EVENTS.find(x => x.id === fixedId);
    if (!f?.stop) return false;
    if (STOP_TOURNAMENTS.has(fixedId)) {
      const def = TOURNAMENTS[fixedId as TournamentDef['id']];
      return def.kind === 'prelim' || !!this.qualified[def.id];
    }
    return true;
  }

  /** 大会が始まる：出場校を決めてトーナメントを作り、自チームの1回戦を待つ */
  private startTournament(id: TournamentDef['id'], notes: string[]) {
    const def = TOURNAMENTS[id];
    if (def.kind === 'national' && !this.qualified[id]) { notes.push(`${def.name}（出場なし）`); return; }
    const own: Entry = { id: 'own', name: this.school.name, strength: this.ownStrength(), own: true };
    const rng = new Rng(hashSeed(`${id}-${this.year}-${this.seed}`));
    const others: Entry[] = def.kind === 'prelim'
      ? this.schools.map(sc => ({ id: sc.id, name: sc.name, strength: sc.strength }))
      : makeNationals(rng, 31, new Set(this.schools.map(sc => sc.name)), this.school.prefectureId);
    const t = new Tournament(def, [own, ...others], rng, this.year);
    this.tournaments[id] = t;
    notes.push(`${def.name}が始まりました`);
    if (def.kind === 'national') this.gainRep(REPUTATION.gain.nationalEntry, notes);
    this.nextBout(notes);
  }

  /** 自チームの次の試合を待つ（人数が足りなければ不戦敗） */
  private nextBout(notes: string[]) {
    const t = Object.values(this.tournaments).find(x => x && !x.over && x.ownBout());
    if (!t) return;
    const opp = t.ownOpponent()!;
    if (this.active().length < 6) {
      notes.push(`${t.def.name} ${t.roundName}：人数が足りず不戦敗`);
      this.afterBout(t, false, '0-' + (t.bestOf === 5 ? 3 : 2), notes);
      return;
    }
    this.pendingMatch = {
      kind: 'tournament', tournamentId: t.def.id, title: `${t.def.name} ${t.roundName}`,
      opponent: { id: opp.id, name: opp.name, strength: opp.strength }, bestOf: t.bestOf, limit: true,
    };
  }

  /** 他校同士の試合（試合の計算を結果だけで回す） */
  private boutSim(t: Tournament): BoutSim {
    return (a, b, bestOf, key) => {
      if (quickBouts) {
        const aWins = new Rng(hashSeed(key + t.year)).chance(1 / (1 + Math.exp(-(a.strength - b.strength) / 4)));
        return { aWins, sets: bestOf === 5 ? '3-1' : '2-1' };
      }
      const ta = this.schoolTeam(a, `${key}-a`);
      const tb = this.schoolTeam(b, `${key}-b`);
      const m = runMatch({ gender: this.gender, bestOf, seed: hashSeed(`${key}-${t.year}`), teams: { A: ta.team, B: tb.team }, bench: { A: ta.bench, B: tb.bench } });
      const sets = m.results.map(x => ({ own: x.A, opp: x.B }));
      return { aWins: m.winner === 'A', sets: setCount(sets) };
    };
  }

  /** 学校の部員と並び（その学校・年度で同じ部員） */
  private schoolTeam(e: { id: string; name: string; strength: number }, key: string) {
    const seed = hashSeed(`${e.id}-${this.year}-${this.seed}`);
    const players = makeSchoolPlayers(e, this.gender, seed, this.year, this.lookVersion);
    return autoLineup(players, e.name, randomTactics(new Rng(hashSeed(key))));
  }

  /** 大会の登録が決まっている（その大会の1試合目の後） */
  get registrationLocked(): boolean {
    const pm = this.pendingMatch;
    return !!pm?.limit && !!this.regLock && this.regLock.tournamentId === pm.tournamentId;
  }

  /** 登録の初期値（大会は12人まで。前の大会の登録を使えるだけ使う。練習試合は全員） */
  defaultRegistration(): string[] {
    const ps = this.active();
    if (!this.pendingMatch?.limit) return ps.map(p => p.id);
    if (this.registrationLocked) return this.regLock!.ids.filter(id => ps.some(p => p.id === id));
    const prev = this.regLock?.ids.filter(id => ps.some(p => p.id === id));
    if (prev && !checkRegistration(ps, prev)) return prev;
    return autoRegister(ps);
  }

  /** 試合前の画面で決めた並びと作戦を残す（次の試合に引き継ぐ） */
  setMatchPlan(plan: MatchPlan) {
    this.matchPlan = { ...this.matchPlan, ...plan, tactics: { ...plan.tactics } };
  }

  /** 登録した選手と、引き継いだ並び・作戦から作るチーム（並びが使えなければ自動で決める） */
  ownLineup(registered: string[]): Lineup {
    const ps = this.active().filter(p => registered.includes(p.id));
    return buildLineup(ps, this.matchPlan.lineup, this.school.name, this.matchPlan.tactics);
  }

  /** 相手のチーム（試合前の画面の「相手」でも使う。同じ試合なら同じ部員と並び） */
  opponentLineup(): Lineup {
    const pm = this.pendingMatch;
    if (!pm) throw new Error('試合はありません');
    return this.schoolTeam(pm.opponent, `${pm.title}-${this.day}-opp`);
  }

  /** 試合の画面に渡すもの。registered を省くと登録の初期値 */
  matchSetup(registered = this.defaultRegistration()): MatchSetup {
    const pm = this.pendingMatch;
    if (!pm) throw new Error('試合はありません');
    const ps = this.active();
    if (pm.limit) {
      if (this.registrationLocked) registered = this.defaultRegistration();
      const err = checkRegistration(ps, registered);
      if (err) throw new Error(err);
    }
    const own = this.ownLineup(registered);
    const opp = this.opponentLineup();
    const starters = [...own.team.rotation.map(s => s.player.id), ...(own.team.libero ? [own.team.libero.id] : [])];
    return {
      options: { managerSkills: this.managerSkills.map(x => x.id), gender: this.gender, bestOf: pm.bestOf, seed: hashSeed(`${pm.title}-${this.year}-${this.day}`), teams: { A: own.team, B: opp.team }, bench: { A: own.bench, B: opp.bench } },
      starters, registered,
    };
  }

  /** 評判が上がる */
  private gainRep(v: number, notes: string[]) {
    addReputation(this.reputation, v);
    this.repGained += v;
    notes.push(`評判 +${v}`);
  }

  /**
   * 監督特能の獲得の機会（確率は獲得の場と評判で決まる）。文章はこくぶさん作（texts.ts）。
   * 研修会・OBは覚えなくても文章が出る。他校の監督・大会の実績は覚えた時だけ
   */
  private trySkill(source: SkillSource, notes: string[], ctx: { school?: string; cup?: string } = {}): Graduate | undefined {
    let ob: Graduate | undefined;
    if (source === 'seminar') this.say(TEXTS.seminarIntro, 'manager');
    if (source === 'ob') {
      ob = this.obs.length ? this.rng.pick(this.obs) : undefined;
      if (ob) this.say(fill(TEXTS.obVisit, { name: ob.name, year: ob.gradYear }));
    }
    const id = rollSkill(this.rng, source, this.reputation.points);
    if (!id) {
      if (source === 'seminar') this.say(TEXTS.seminarNone);
      if (source === 'ob' && ob) this.say(fill(TEXTS.obNoneLine, { name: ob.name }));
      return ob;
    }
    const skill = MANAGER_SKILLS[id].name;
    // 覚えるきっかけの文章
    if (source === 'ob' && ob) this.say(fill(TEXTS.obGotLine, { name: ob.name }));
    if (source === 'coach') this.say(fill(TEXTS.coachLine, { school: ctx.school ?? '相手校' }));
    const result = learnSkill(this.managerSkills, id, this.year);
    if (result === 'full') {
      this.skillOffer = { id, source };
      notes.push(`${SOURCE_NAME[source]}：監督特能「${skill}」`);
      this.say(fill(TEXTS.skillFull, { skill }));
      return ob;
    }
    notes.push(`${SOURCE_NAME[source]}：監督特能「${skill}」を${result === 'refresh' ? '磨き直した' : '覚えた'}`);
    if (result === 'refresh') this.say(fill(TEXTS.skillRefresh, { skill }));
    else if (source === 'seminar') this.say(fill(TEXTS.seminarGot, { skill }));
    else if (source === 'cup') this.say(fill(TEXTS.cupGot, { skill, cup: ctx.cup ?? '大会' }));
    else this.say(fill(TEXTS.skillGot, { skill }));
    return ob;
  }

  // ---------------- 特能の本 ----------------

  /** 来てくれたOBが、まれに本をくれる（多くて1冊。金特の本を先に判定する） */
  private obBook(ob: Graduate | undefined, notes: string[]) {
    if (!ob) return;
    const r = this.rng.next();
    const gold = r < BOOKS.ob.gold;
    if (!gold && r >= BOOKS.ob.gold + BOOKS.ob.blue) return;
    const id = gold ? randomGoldBook(this.rng) : randomBook(this.rng);
    this.library.owned.push(id);
    this.say(fill(gold ? TEXTS.obGoldBook : TEXTS.obBook, { name: ob.name }));
    this.say(bookName(id));
    notes.push(bookName(id));
  }

  /** 並んでいる本を買う */
  buyBook(id: string) {
    const i = this.library.shelf.indexOf(id);
    if (i < 0) throw new Error('その本は並んでいません');
    if (this.money < bookPrice(id)) throw new Error('お金が足りません');
    this.money -= bookPrice(id);
    this.library.shelf.splice(i, 1);
    this.library.owned.push(id);
  }

  /** その本を使える選手 */
  bookTargets(id: string): Player[] {
    return this.active().filter(p => canUseBook(p, id));
  }

  /** 本を使う：選んだ選手が必ず覚える。本はなくなる */
  useBook(id: string, playerId: string): Message {
    const i = this.library.owned.indexOf(id);
    if (i < 0) throw new Error('その本は持っていません');
    const p = this.bookTargets(id).find(x => x.id === playerId);
    if (!p) throw new Error('その選手には使えません');
    this.library.owned.splice(i, 1);
    gainTrait(p, id);
    return { text: fill(TEXTS.bookTrait, { name: p.name, trait: TRAITS[id].name }) };
  }

  /** 3つ持っている時：replaceId を手放して覚える（null なら見送る） */
  answerSkill(replaceId: string | null): Message {
    const offer = this.skillOffer;
    if (!offer) throw new Error('監督特能の入れ替えは待っていません');
    this.skillOffer = null;
    if (!replaceId) return { text: TEXTS.skillSkipped };
    const i = this.managerSkills.findIndex(x => x.id === replaceId);
    if (i < 0) throw new Error('その監督特能は持っていません');
    this.managerSkills.splice(i, 1);
    learnSkill(this.managerSkills, offer.id, this.year);
    return { text: fill(TEXTS.skillReplaced, { old: MANAGER_SKILLS[replaceId].name, skill: MANAGER_SKILLS[offer.id].name }) };
  }

  /** 結果だけ：試合を全部おまかせで計算して、結果を入れる */
  playMatch(registered?: string[]): StepResult {
    const setup = this.matchSetup(registered);
    const m = runMatch(setup.options);
    return this.finishMatch(outcomeOf(m, setup.starters), setup.registered);
  }

  /** 試合の結果を入れる（試合画面で行った時もここ）。経験・報奨・大会の進み */
  finishMatch(o: MatchOutcome, registered: string[]): StepResult {
    const pm = this.pendingMatch;
    if (!pm) throw new Error('試合はありません');
    this.pendingMatch = null;
    const notes: string[] = [];
    applyMatchExp(this.active(), o, registered);
    notes.push(`${pm.title}：${pm.opponent.name}に${setCount(o.sets, false)}で${o.win ? '勝ち' : '負け'}`);
    // 活躍した選手が特能を覚えることがある。本戦では金特も
    for (const x of learnFromMatch(this.rng, this.active(), o.lines, o.win)) this.say(fill(TEXTS.matchTrait, { name: x.player.name, trait: TRAITS[x.traitId].name }));
    if (pm.tournamentId && TOURNAMENTS[pm.tournamentId].kind === 'national') {
      for (const x of learnGold(this.rng, this.active(), o.lines, o.win)) this.say(fill(TEXTS.nationalTrait, { name: x.player.name, trait: TRAITS[x.traitId].name }));
    }
    if (o.win) countWin(this.library, this.rng);
    if (pm.kind === 'practice') {
      if (o.win) notes.push(`報奨 ${this.rewardWin('practice').toLocaleString()}円`);
      if (o.win && pm.level !== 'below') this.gainRep(REPUTATION.gain.practiceWin, notes);
      // 練習試合の後：他校の監督から教わることがある
      this.trySkill('coach', notes, { school: pm.opponent.name });
    } else {
      const t = this.tournaments[pm.tournamentId!]!;
      // 大会の登録：1試合目の後は、その大会の間は変えられない
      if (this.regLock?.tournamentId !== pm.tournamentId) this.regLock = { tournamentId: pm.tournamentId!, ids: [...registered] };
      if (o.win) notes.push(`報奨 ${this.rewardWin('tournament', t.round + 1).toLocaleString()}円`);
      if (o.win) this.gainRep(t.def.kind === 'prelim' ? REPUTATION.gain.prelimWin : REPUTATION.gain.nationalWin, notes);
      this.afterBout(t, o.win, setCount(o.sets), notes);
    }
    return { moved: 0, notes, ...this.drain() };
  }

  /** 自チームの試合の後：他校同士の試合を決め、次の回戦へ。負ければ最後まで決めて大会を終える */
  private afterBout(t: Tournament, win: boolean, sets: string, notes: string[]) {
    t.recordOwn(win, sets);
    const sim = this.boutSim(t);
    t.playOthers(sim);
    t.advance();
    if (!win || t.over) {
      t.finish(sim);
      const res = t.ownResult();
      notes.push(`${t.def.name}：${res.text}（優勝 ${t.champion!.name}）`);
      if (t.over && t.ownAlive && t.def.next) {
        this.qualified[t.def.next] = true;
        notes.push(`${TOURNAMENTS[t.def.next].name}に出場します`);
        this.gainRep(REPUTATION.gain.qualify, notes);
        this.trySkill('cup', notes, { cup: t.def.name });
      }
      if (t.def.kind === 'national') {
        if (t.over && t.ownAlive) this.gainRep(REPUTATION.gain.nationalChampion, notes);
        // 本戦でベスト4以上：大会の実績で監督特能を覚えることがある
        if (res.wins >= 3) this.trySkill('cup', notes, { cup: t.def.name });
      }
      return;
    }
    if (t.def.kind === 'prelim') {
      const d = t.def.dates[t.round];
      this.tournamentDay = indexOf(d.month, d.day);
      notes.push(`次は${t.roundName}（${d.month}/${d.day}）`);
    } else {
      // 本戦は続けて試合をする（間に練習なし。日付だけ進む）
      this.day++;
      for (const p of this.active()) dailyCondition(p, this.rng);
      this.nextBout(notes);
    }
  }

  /** 月初め：練習指示を変えられるようにする。合宿の1ヶ月前なら、開催するかの返事を待つ */
  private openMonth(notes: string[]) {
    this.practiceOpen = true;
    notes.push('月初め');
  }

  /** 1日が過ぎる：練習（体力が減る）か休み（体力が回復する）。調子が少し変わる */
  private passDay(card: Card | null) {
    const drop = ENERGY.perPracticeDay * (campOf(this.day) ? CAMP.energyMul : 1);
    for (const p of this.active()) {
      dailyCondition(p, this.rng);
      p.energy = card ? Math.max(0, p.energy - drop) : Math.min(ENERGY.max, p.energy + ENERGY.rest);
    }
  }

  /** 進んだ日数分の練習をする */
  private afterDays(moved: number, card: Card | null, notes: string[], campMoved = 0) {
    if (card && moved > 0) {
      const practice = PRACTICE[card.practiceId];
      const players = this.active();
      applyPractice(players, practice, moved, this.gym, 1, this.effOf);
      this.onPractice?.(practice, moved, 1, players);
      notes.push(`${practice.name}を${moved}日`);
      // 合宿の間は経験が多く入る
      if (campMoved > 0) {
        applyPractice(players, practice, campMoved, this.gym, CAMP.expMul - 1, this.effOf);
        this.onPractice?.(practice, campMoved, CAMP.expMul - 1, players);
        notes.push(`合宿で${campMoved}日`);
        this.campTrait(practice, notes);
      }
    }
    if (this.campEnding) {
      this.campEnding = false;
      this.say(TEXTS.campEnd, 'manager');
    }
  }

  /** 合宿の練習ごとに、ランダムな選手1人が、その練習の種類に合った特能を、その特能の取りやすさの確率で覚える */
  private campTrait(practice: PracticeDef, notes: string[]) {
    const players = this.active();
    if (!players.length) return;
    for (let i = 0; i < CAMP.traitRolls; i++) {
      const p = this.rng.pick(players);
      const pool = learnPool(p, practice.abilities);
      if (!pool.length) continue;
      const t = this.rng.pick(pool);
      if (!this.rng.chance(easeChance(t.id))) continue;
      gainTrait(p, t.id);
      notes.push(`合宿：${p.number}番が特能「${t.name}」を覚えた`);
      this.say(fill(TEXTS.campTrait, { name: p.name, trait: t.name }));
    }
  }

  /** 止まったマスのパネル */
  private land(panel: Panel, card: Card | null, notes: string[]): PendingEvent | null {
    switch (panel.kind) {
      case 'green':
        for (const p of this.active()) p.energy = Math.min(ENERGY.max, p.energy + ENERGY.green);
        notes.push('緑：体力が回復した');
        return null;
      case 'yellow':
        // 練習の進行カードで止まると、その練習の経験値が増える
        if (card) {
          const practice = PRACTICE[card.practiceId];
          const players = this.active();
          applyPractice(players, practice, 1, this.gym, YELLOW_BONUS - 1, this.effOf);
          this.onPractice?.(practice, 1, YELLOW_BONUS - 1, players);
          notes.push(`黄：${practice.name}の経験値が増えた`);
        }
        return null;
      case 'seminar':
      case 'ob':
        notes.push(panel.kind === 'seminar' ? '研修会パネル' : 'OBパネル');
        if (panel.kind === 'ob' && !this.obs.length) return null;
        this.obBook(this.trySkill(panel.kind, notes), notes);
        return null;
      case 'branch':
        // 分岐パネルにちょうど止まった：その先が分かれ、通る道を選ぶ（通り過ぎた時は分かれない）
        this.branchOffer = branchRoads(this.board, this.day, this.rng, this.obs.length > 0);
        notes.push('分岐');
        return null;
      case 'fixed': {
        const name = FIXED_EVENTS.find(f => f.id === panel.fixedId)?.name ?? panel.fixedId;
        // 結果を出すだけの行事（入学式・身体測定・引退・卒業式・合宿）は「中身はまだありません」を出さない
        if (STOP_TOURNAMENTS.has(panel.fixedId ?? '')) {
          this.startTournament(panel.fixedId as TournamentDef['id'], notes);
          return null;
        }
        const system = this.rosterEvent(panel.fixedId ?? '', notes);
        const def = FIXED_EVENTS.find(f => f.id === panel.fixedId);
        return this.trigger({ fixed: def?.kind ?? panel.fixedId }, system ? '' : (name ?? ''), notes);
      }
      default: {
        // 白パネル：まれに他校から練習試合の申し込み（大会が近い時・もう予定がある時は来ない）
        if (panel.kind === 'white' && !this.scheduledMatch && !this.matchClosed() && this.saturdayFrom(this.day + 1) < DAYS_IN_YEAR - 1
          && this.rng.chance(PRACTICE_MATCH.whiteInviteChance)) {
          this.matchInvite = this.makeOpponent();
          notes.push(`白：${this.matchInvite.name}から練習試合の申し込み`);
          this.say(fill(TEXTS.matchInvite, { school: this.matchInvite.name }), 'manager');
          return null;
        }
        const names: Record<string, string> = { blue: '青', red: '赤', white: '白', training: '特訓' };
        return this.trigger({ panel: panel.kind }, `${names[panel.kind]}パネル`, notes);
      }
    }
  }

  /** 行事のうち、部員の入れ替わりの仕組み（文章や選択肢はイベントの中身の側で入れる） */
  private rosterEvent(id: string, notes: string[]): boolean {
    if (!['entrance', 'physical', 'retire', 'campSummer', 'campWinter', 'graduation'].includes(id)) return false;
    if (id === 'entrance') {
      this.newcomers = enroll(this.squad, this.year, this.gender, this.rng, REPUTATION.newcomers[rankOf(this.reputation.points)]);
      notes.push(`新入生が${this.newcomers.length}人入部しました`);
      // マネージャーも毎年1人入る
      const m = newManager(this.rng, this.year, [...this.squad.players.map(p => p.name), ...this.staff.managers.map(x => x.name)]);
      this.staff.managers.push(m);
      notes.push(`マネージャーに${m.name}が入部しました`);
    } else if (id === 'physical') {
      this.measured = measure(this.squad, this.year);
      notes.push(`身体測定：${this.measured.length ? this.measured.map(m => `${this.squad.players.find(p => p.id === m.id)!.number}番 +${m.cm}cm`).join('、') : '身長が伸びた選手はいません'}`);
    } else if (id === 'retire') {
      const n = this.squad.players.filter(p => gradeOf(p, this.year) >= 3 && !p.retired);
      for (const p of n) p.retired = true;
      notes.push(`3年生${n.length}人が引退しました`);
    } else if (id === 'campSummer' || id === 'campWinter') {
      const k = id === 'campSummer' ? 'summer' : 'winter';
      notes.push(`${CAMP[k].name}が始まりました`);
      this.say(TEXTS.campStart[k], 'manager');
    } else if (id === 'graduation') {
      this.graduates = graduate(this.squad, this.year);
      notes.push(`3年生${this.graduates.length}人が卒業しました`);
      // 3年生のマネージャーも卒業する（あいさつの文章は後で）
      const leaving = this.staff.managers.filter(m => this.year - m.enrollYear + 1 >= 3);
      for (const m of leaving) {
        notes.push(`マネージャーの${m.name}が卒業しました`);
        this.outbox.push({ speaker: 'manager', name: m.name, text: TEXTS.managerFarewell });
      }
      this.staff.managers = this.staff.managers.filter(m => !leaving.includes(m));
    }
    return true;
  }

  private trigger(t: { panel?: Panel['kind']; fixed?: string }, empty: string, notes: string[]): PendingEvent | null {
    const ev = pickEvent(this.events, t, this.world(), this.rng);
    if (!ev) { if (empty) notes.push(empty); return null; }
    // 特訓：ランダムに選んだ何人かから1人を選ぶ（選択肢は選手の名前）
    if (ev.def.special === 'training') {
      const cands = pickSome(this.active(), [EVENT_AMOUNTS.trainingCandidates, EVENT_AMOUNTS.trainingCandidates], this.rng);
      ev.groupIds = cands.map(p => p.id);
      ev.def = trainingDef(ev.def, cands);
    }
    if (ev.def.speaker || !ev.def.choices?.length) notes.push(ev.text);
    // 前のイベントが選択肢を待っていれば、その後に出す
    if (this.pending) { this.queue.push(ev); return ev; }
    this.pending = ev;
    // 選択肢のないイベントは、文章を出して、すぐに効果をかける
    if (!ev.def.choices?.length) { this.say(ev.text, ev.def.speaker); this.choose(); }
    return ev;
  }

  // ---------------- 止まるマスの見通し ----------------

  /**
   * 手札の i 枚目を使ったら、どこを通ってどこに止まるか（状態は変えない）。仮の画面で止まるマスを光らせる用。
   * 分かれ道の道をまだ選んでいない時は、止まるマスを両方の道で返す（lanes が [0, 1]）。
   * 月初めを通り過ぎる時は一時停止する日（pauses）も返す。進まないカード（練習指示・練習試合申し込み）は null
   */
  preview(i: number): LandingPreview | null {
    const card = this.hand[i];
    if (!card || card.special === 'instruction' || card.special === 'matchOffer') return null;
    const pass: number[] = [];
    const pauses: number[] = [];
    let d = this.day;
    let lane: number | null = this.lane;
    let left = card.days;
    let reason: LandingPreview['reason'] = 'days';
    while (left > 0 && d < DAYS_IN_YEAR - 1) {
      // 1本の道から分かれ道に入る：道はまだ決まっていない
      if (this.board[d + 1].lanes.length > 1 && this.board[d].lanes.length === 1) lane = null;
      d++;
      if (this.board[d].lanes.length === 1) lane = 0;
      left--;
      const here = this.board[d].lanes[Math.min(lane ?? 0, this.board[d].lanes.length - 1)];
      const stop = here.kind === 'fixed' && this.stopsAt(here.fixedId!);
      if (stop) { reason = 'tournament'; break; }
      if (this.scheduledMatch?.day === d || this.tournamentDay === d) { reason = 'match'; break; }
      if (dateOf(d).day === 1 && left > 0) pauses.push(d);
      if (left > 0) pass.push(d);
    }
    const lanes = this.board[d].lanes.length === 1 ? [0] : lane === null ? [0, 1] : [lane];
    return { pass, land: d, lanes, pauses, reason };
  }

  // ---------------- セーブ ----------------

  toData(): SeasonData {
    const ev = (e: PendingEvent): SavedEvent => ({ defId: e.def.id, subjectId: e.subjectId, groupIds: e.groupIds, text: e.text, ...(e.traitIds ? { traitIds: e.traitIds } : {}) });
    const tours: SeasonData['tournaments'] = {};
    for (const [id, t] of Object.entries(this.tournaments)) if (t) tours[id as TournamentDef['id']] = t.toData();
    return {
      seed: this.seed, year: this.year, board: this.board, day: this.day, lane: this.lane, hand: this.hand, squad: this.squad,
      policy: this.policy, flags: this.flags, money: this.money, equipment: this.equipment,
      pending: this.pending ? ev(this.pending) : null, queue: this.queue.map(ev),
      branchOffer: this.branchOffer, monthWait: this.monthWait, rng: this.rng.state, gender: this.gender,
      graduates: this.graduates, newcomerIds: this.newcomers.map(p => p.id), measured: this.measured,
      practiceOpen: this.practiceOpen, outbox: this.outbox, campEnding: this.campEnding, tournaments: tours,
      qualified: this.qualified, tournamentDay: this.tournamentDay, pendingMatch: this.pendingMatch, repGained: this.repGained,
      skillOffer: this.skillOffer, scheduledMatch: this.scheduledMatch, matchChoices: this.matchChoices, matchInvite: this.matchInvite,
      cardEff: this.cardEff, matchPlan: this.matchPlan, regLock: this.regLock, lookVersion: this.lookVersion,
    };
  }

  /** セーブから読み戻す（コンストラクタは通さない：盤面・手札・乱数はセーブのまま） */
  static fromData(d: SeasonData, links: SeasonLinks): Season {
    const s = Object.create(Season.prototype) as Season;
    const events = links.events ?? EVENTS;
    const ev = (e: SavedEvent): PendingEvent => {
      const def = events.find(x => x.id === e.defId);
      if (!def) throw new Error(`セーブのイベントが見つかりません: ${e.defId}`);
      // 特訓の選択肢（選手の名前）は、選んだ選手から作り直す
      if (e.traitIds) {
        const p = d.squad.players.find(x => x.id === e.groupIds?.[0]);
        if (p) return makeTrainingTrait(def, p, e.traitIds);
      }
      const d2 = def.special === 'training' ? trainingDef(def, d.squad.players.filter(p => e.groupIds?.includes(p.id))) : def;
      return { def: d2, subjectId: e.subjectId, groupIds: e.groupIds, text: e.text };
    };
    const rng = new Rng(0);
    rng.state = d.rng;
    const tournaments: Season['tournaments'] = {};
    for (const [id, t] of Object.entries(d.tournaments)) if (t) tournaments[id as TournamentDef['id']] = Tournament.fromData(t);
    Object.assign(s, {
      seed: d.seed, year: d.year, board: d.board, day: d.day, lane: d.lane, hand: d.hand, squad: d.squad,
      policy: d.policy, flags: d.flags, money: d.money, equipment: d.equipment,
      pending: d.pending ? ev(d.pending) : null, queue: d.queue.map(ev),
      branchOffer: d.branchOffer ?? null, monthWait: d.monthWait ?? d.branchWait ?? null, rng, gender: d.gender, events, onPractice: links.onPractice, log: [],
      graduates: d.graduates, newcomers: d.squad.players.filter(p => d.newcomerIds.includes(p.id)), measured: d.measured,
      practiceOpen: d.practiceOpen, outbox: d.outbox, campEnding: d.campEnding, tournaments,
      qualified: d.qualified, tournamentDay: d.tournamentDay, pendingMatch: d.pendingMatch, repGained: d.repGained,
      skillOffer: d.skillOffer, scheduledMatch: d.scheduledMatch, matchChoices: d.matchChoices, matchInvite: d.matchInvite,
      cardEff: d.cardEff ?? null, matchPlan: d.matchPlan ?? { lineup: null, tactics: { ...DEFAULT_TACTICS } }, regLock: d.regLock ?? null, lookVersion: d.lookVersion ?? 1, effOf: (p: Player) => s.cardEff?.[p.id] ?? 1,
      schools: links.schools, reputation: links.reputation, managerSkills: links.managerSkills, obs: links.obs, school: links.school, staff: links.staff, library: links.library,
    });
    // 前の形のセーブ：前から2本の道が見えていた日は、通っている道（まだなら上の道）の1本にする
    for (const day of s.board) if (day.lanes.length > 1) day.lanes = [day.lanes[Math.min(d.lane, day.lanes.length - 1)]];
    s.lane = 0;
    return s;
  }
}

/**
 * 分かれ道（lane の道を選ぶ）と月初めの一時停止（そのまま続ける）を、なくなるまで進める。
 * 確認用スクリプト・テストで、1回の行動を最後まで進める時に使う
 */
export function finishStep(s: Season, r: StepResult, lane = 0): StepResult {
  const notes = [...r.notes];
  const messages = [...(r.messages ?? [])];
  let moved = r.moved;
  while (r.needBranch || r.paused) {
    r = r.needBranch ? s.chooseBranch(lane) : s.resume();
    notes.push(...r.notes);
    messages.push(...(r.messages ?? []));
    moved += r.moved;
  }
  return { ...r, moved, notes, ...(messages.length ? { messages } : {}) };
}

/**
 * 確認用スクリプト・テストの進め方：体力の平均が restBelow を切っていて休養カードがあれば使う。
 * それ以外は、使える練習のカード（なければ使える最初のカード）
 */
export function autoCard(s: Season, restBelow = 45): number {
  const avg = s.squad.players.reduce((a, p) => a + p.energy, 0) / Math.max(1, s.squad.players.length);
  const rest = s.hand.findIndex(c => c.special === 'rest');
  if (avg < restBelow && rest >= 0) return rest;
  const practice = s.hand.findIndex(c => !c.special && s.canUse(c));
  return practice >= 0 ? practice : s.firstUsable();
}

/** 新しいマネージャー（名字だけ。部員の名前となるべくかぶらないもの） */
export function newManager(rng: Rng, enrollYear: number, avoid: string[] = []): Manager {
  let name = rng.pick(SURNAMES);
  for (let k = 0; k < 20 && avoid.includes(name); k++) name = rng.pick(SURNAMES);
  return { name, enrollYear };
}

/** 特訓のイベントに、選べる選手の名前を選択肢として足す */
function trainingDef(def: EventDef, cands: Player[]): EventDef {
  return { ...def, choices: cands.map(p => ({ label: p.name, effects: [] })) };
}

/** 特訓の2段目のイベント：選んだ選手（groupIds[0]）が挑戦する特能を、候補（traitIds）から選ぶ。文章は選手の名前だけ */
function makeTrainingTrait(def: EventDef, p: Player, traitIds: string[]): PendingEvent {
  return {
    def: { ...def, special: 'trainingTrait', speaker: undefined, choices: traitIds.map(id => ({ label: TRAITS[id]?.name ?? id, effects: [] })) },
    groupIds: [p.id], traitIds, text: TRAINING_TEXT.ask,
  };
}


