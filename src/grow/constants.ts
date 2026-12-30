// 育成（双六）の数値。仕様の「案」や数値は試作で調整する前提なので、ここにまとめる。

import type { FeatCounts, FeatKey } from '../sim/feats';
import type { Role, TrainKey } from '../sim/types';
import type { PanelKind } from './board';

/** 1年は4月1日から3月31日まで（1マス＝1日） */
export const YEAR_START = { month: 4, day: 1 };
export const DAYS_IN_YEAR = 365;

/** 進行カード：手札の枚数と、進む日数の範囲 */
export const HAND = { size: 5, minDays: 1, maxDays: 5 };

/**
 * パネルの出やすさ（色のパネルの重み）。月ごとに変えられる（今は1年同じ）。
 * 青＝いいイベント、赤＝悪いイベント、白＝ランダムなイベント、緑＝体力の回復、黄＝練習の進行カードで止まると経験値が増える、特訓
 */
export const PANEL_WEIGHTS: Record<'default', Partial<Record<PanelKind, number>>> = {
  default: { blue: 22, red: 14, white: 26, green: 14, yellow: 18, training: 6 },
};

/** ルート分岐：分かれ道が出る割合（1日あたり）と、分かれている日数 */
/** ルート分岐：分岐パネルの出やすさ（1日あたり）、止まった時に分かれる道の数と、1本に戻るまでの日数 */
export const BRANCH = { chance: 0.03, roads: 3, minDays: 3, maxDays: 6 };

/** 育成用の体力（0〜100） */
export const ENERGY = {
  max: 100,
  /** 練習1日あたりに減る量 */
  perPracticeDay: 4,
  /** 緑パネルで回復する量、休み1日で回復する量 */
  green: 25,
  rest: 15,
  /**
   * 体力が低いほど練習の伸びが落ちる：体力が lowFrom より低いと、経験 ×（1 − lowPenalty ×（lowFrom − 体力）/ lowFrom）。
   * プレイヤーが過度に意識しなくてよい程度（体力0でも経験は7割）
   */
  lowFrom: 50,
  lowPenalty: 0.3,
  /** イベントの怪我：体力が低いほど起きやすい（体力0で確率が injuryLowMul 倍。lowFrom 以上なら1倍） */
  injuryLowMul: 2,
};

/** 黄パネル：練習の進行カードで止まると、その練習の経験値がこれだけ増える（倍率。練習の効果は「練習」の段階で） */
export const YELLOW_BONUS = 1.5;

/**
 * 決まった日の行事（定期イベントのパネル）。日付は仮。中身（文章・効果）は「イベントの中身の作り方」で入れる。
 * stop：大会は試合をするので必ず止まる。それ以外の行事は止まらず、通り過ぎても起きる。
 * 大会の日程は第3段階の「大会」で決め直す
 */
export interface FixedEvent {
  id: string;
  name: string;
  month: number;
  day: number;
  stop: boolean;
  /** 同じ種類の行事が何回かある時の種類（練習試合）。イベントのきっかけはこの種類で見る */
  kind?: string;
}

export const FIXED_EVENTS: FixedEvent[] = [
  { id: 'entrance', name: '入学式', month: 4, day: 7, stop: false },
  { id: 'physical', name: '身体測定', month: 4, day: 15, stop: false },
  { id: 'interhighPrelim', name: 'インターハイ予選', month: 6, day: 1, stop: true },
  { id: 'interhigh', name: 'インターハイ本戦', month: 7, day: 28, stop: true },
  { id: 'campSummer', name: '夏合宿', month: 7, day: 20, stop: false },
  { id: 'harukouPrelim', name: '春高予選', month: 11, day: 1, stop: true },
  { id: 'campWinter', name: '冬合宿', month: 12, day: 15, stop: false },
  { id: 'harukou', name: '春高本戦', month: 1, day: 5, stop: true },
  { id: 'retire', name: '3年生の引退', month: 1, day: 15, stop: false },
  { id: 'graduation', name: '卒業式', month: 3, day: 1, stop: false },
];

/**
 * 合宿：夏（7月下旬）と冬（12月中旬）の年2回、days 日間。開催は自動（選ぶ場面はない）。日付は仮。
 * 合宿中は手札が練習カードだけになり（ほかのカードは練習カードに入れ替わる）、緑パネルはない。
 * 合宿の間は、練習の経験が expMul 倍、体力の減りが energyMul 倍。
 * 練習ごと（カード1枚ごと）に traitRolls 回、ランダムな選手1人とその練習の種類に合った特能を1つ選び、
 * その特能の取りやすさの確率（TRAIT_EASE）で覚える
 */
export const CAMP = {
  summer: { name: '夏合宿', start: { month: 7, day: 20 } },
  winter: { name: '冬合宿', start: { month: 12, day: 15 } },
  days: 5,
  expMul: 2,
  energyMul: 2,
  traitRolls: 3,
};

/**
 * 練習試合（本家と同じく3つの入り口）。試合そのもの・相手校の自動生成・評判は第3段階でつなぐ
 * ・練習試合申し込みカード：まれに手札に来る。使うと3校から相手を選び、次の土曜日に試合
 * ・白パネルでまれに他校から申し込み（受ける／断る）。次の土曜日に試合
 * ・1年目の6月に1回、マネージャーが組む（6月に入って最初に止まった時に知らせ、firstYear 以降の最初の土曜日に試合）
 * 大会の closeDays 日前からは申し込めない（カードは使えず、白パネルの申し込みも来ない）
 */
export const PRACTICE_MATCH = {
  cardChance: 0.02,
  whiteInviteChance: 0.08,
  candidates: 3,
  closeDays: 20,
  firstYear: { month: 6, day: 20 },
};

/** 曜日：1年目の4月1日の曜日（0＝日曜 … 6＝土曜）。1年は365日なので、年度ごとに1つずれる。仮 */
export const FIRST_WEEKDAY = 1;
export const SATURDAY = 6;

/** 練習指示：変えられるのは毎月1日（通り過ぎても止まる）と、練習指示カードを使った時。カードが手札に来る確率（1枚引くごと） */
export const INSTRUCTION_CARD_CHANCE = 0.03;

/**
 * 休養カード：進む日数は1〜5（ほかのカードと同じ）。進んだ日数の分は練習せず、全員の体力が回復する（1日あたり ENERGY.rest）。
 * 本家の「食事会」などにあたる。休むボタンはない（いつでも1日だけ進めると、手札の数字で止まるマスを狙う悩みどころがなくなるため）。
 * 1枚引くごとに出る確率。合宿中は出ない
 */
export const REST_CARD_CHANCE = 0.2;

/** 休養カードを使うと、数人（min〜max人、ランダム）の信頼度が少し上がる（本家の食事会と同じ。体力が満タンの時にも使う意味が残るように）。試合1セットで+1 */
export const REST_TRUST = { min: 2, max: 4, delta: 3 };


/**
 * 練習の経験（1日あたり）。経験は能力ごとの端数にたまり、1たまると能力が1上がる。
 * 経験＝ base × 体育館レベルの倍率 × 体力による落ち方 × 伸びにくさ（× 黄パネルの倍率）。練習指示は経験を指示した能力へ寄せる
 */
export const PRACTICE_GAIN = {
  /** 1つの能力を伸ばす練習の、1日あたりの経験の基本量 */
  base: 0.19,
  /**
   * 練習指示は「伸びる量を寄せる」選択：指示した能力と違う能力の練習では、その経験の focusShift の割合が
   * 指示した能力に回る（回る量は元の能力の伸びにくさで決まるので、合計はおまかせと同じ）。指示した能力の練習では、そのまま入る
   */
  focusShift: 0.07,
  /** 総合練習・紅白戦：6能力それぞれに入る割合 */
  generalShare: 0.25,
  /** 高効率カード：2つの能力それぞれに入る倍率 */
  efficient: 1.6,
  /** 伸びにくさ：能力が高いほど伸びにくい（倍率＝ pivot − 能力 × slope。下限 min） */
  pivot: 1.3,
  slope: 0.01,
  min: 0.2,
  /** 練習するポジションの適性の経験（1日あたり） */
  aptitude: 0.1,
};

/** 体育館レベル：持っている機材で決まる（下位機材 basic 点・上位機材 advanced 点）。機材は壊れない */
export const GYM = {
  points: { basic: 1, advanced: 2 },
  /** レベル＝ 1 ＋ 点の合計 ÷ perLevel（切り捨て） */
  perLevel: 1,
  /** 1レベルあたり、すべての練習の経験が増える割合 */
  perLevelGain: 0.06,
  /** 上限。機材を全部そろえた時（下位6点＋上位12点＝18点）のレベル。経験は 1 ＋ 18 × perLevelGain 倍 */
  maxLevel: 19,
};

/** お金（単位：円）。部費（年度の初めに入る。評判で決まる：REPUTATION.budget）と、試合の勝利の報奨（後援会・OB会からの支援） */
export const MONEY = {
  /** 勝利の報奨：練習試合1勝、大会1勝（大会は勝ち進むほど roundMul 倍ずつ増える） */
  winPractice: 5000,
  winTournament: 10000,
  roundMul: 1.3,
  /** 機材の値段 */
  price: { basic: 40000, advanced: 120000 },
};

/** 調子（-2〜+2）の日々の変わり方 */
export const CONDITION = {
  /** 1日に調子が変わる確率：普通の時 leaveNormal、それ以外の時 dailyChance */
  leaveNormal: 0.04,
  dailyChance: 0.1,
  /** 変わる時に、普通（0）の方へ戻る確率 */
  towardNormal: 0.75,
  /** 安定感：普通から外れにくい（leaveNormal の倍率） */
  stableLeave: 0.4,
  /** ムラっ気：普通から外れやすく（leaveNormal の倍率）、戻りにくい（普通の方へ戻る確率） */
  moodyLeave: 2.5,
  moodyToward: 0.6,
};

/** 部員の入れ替わり（新入生・卒業・身体測定）。本家と同じく人数と能力はランダム。評判による増減は第3段階で */
export const ROSTER = {
  /** 新入生の人数（毎年この範囲で決まる） */
  newcomers: { min: 4, max: 7 },
  /** 新入生の能力の平均とばらつき */
  newcomerAvg: 35,
  newcomerSpread: 8,
  /** 新入生の本職の出やすさ */
  roleWeights: { S: 2, OH: 4, MB: 3, OP: 2, L: 2 } as Record<'S' | 'OH' | 'MB' | 'OP' | 'L', number>,
  /** 新入生が特能を1つ持って入ってくる確率（青・赤。サーブの解禁・金・緑は持たない） */
  traitChance: { blue: 0.12, red: 0.1 },
  /** 身体測定：身長の伸びしろのうち、2年の4月に伸びる割合（残りは3年の4月）。1年は入学したばかりで伸びない */
  heightShareSecond: 0.6,
};

/** 大会の登録：人数と、そのうちリベロ（一番適性の高い位置がリベロの選手）の人数の上限 */
export const SQUAD_LIMIT = { size: 12, libero: 2 };

/**
 * 相手校。県内は31校（自チームと合わせて32校）で毎年同じ。強さ＝選手の能力の平均の目安。
 * 名門が少なく、中堅・弱小が多い（bands）。本戦の相手（他県の代表）は national の範囲で、その都度作る
 */
export const SCHOOLS = {
  bands: [
    { count: 2, strength: 66 },
    { count: 4, strength: 58 },
    { count: 8, strength: 50 },
    { count: 10, strength: 43 },
    { count: 7, strength: 36 },
  ],
  spread: 2,
  national: { min: 62, max: 76 },
  /** 地名が足りない時に学校の名前に付ける形（「〇〇東高校」など） */
  nameSuffixes: ['東', '西', '南', '北', '中央', '第一', '工業', '商業'],
  /** 控え（8人目から）は先発より少し弱い */
  benchGap: 4,
  /** 青特能の数：(強さ − traitFrom) ÷ traitPer 個くらい。赤は1人ごとに redChance */
  traitFrom: 40,
  traitPer: 16,
  /** 部員ごとの6能力の平均のばらつき */
  playerSpread: 3,
  redChance: 0.1,
  /** 年度の終わりの強さの動き：成績（勝った試合の数）で上下し、作った時の強さへ少し戻る。ばらつき */
  drift: { perWin: 0.15, expectedWins: 1, toBase: 0.3, noise: 1.2, min: 30, max: 76 },
  /** 練習試合の相手の強さ：自チームの強さとの差（格上・同格・格下） */
  practiceGap: { above: 6, equal: 0, below: -6, noise: 2 },
};

/** 大会の日程。予選は1回戦ごとに数日あけ（その日に止まる）、本戦は続けて試合をする（間に練習なし） */
export interface TournamentDef {
  id: 'interhighPrelim' | 'interhigh' | 'harukouPrelim' | 'harukou';
  name: string;
  kind: 'prelim' | 'national';
  /** 1回戦ごとの日付（本戦は最初の日だけ。そこから1日ずつ） */
  dates: { month: number; day: number }[];
  /** 1回戦ごとのセット数（32校で5回戦：1回戦・2回戦・準々決勝・準決勝・決勝） */
  bestOf: (3 | 5)[];
  /** 予選なら、勝ち抜くと出られる本戦 */
  next?: 'interhigh' | 'harukou';
}

export const TOURNAMENTS: Record<TournamentDef['id'], TournamentDef> = {
  interhighPrelim: { id: 'interhighPrelim', name: 'インターハイ予選', kind: 'prelim', dates: [{ month: 6, day: 1 }, { month: 6, day: 4 }, { month: 6, day: 7 }, { month: 6, day: 10 }, { month: 6, day: 13 }], bestOf: [3, 3, 3, 3, 3], next: 'interhigh' },
  interhigh: { id: 'interhigh', name: 'インターハイ本戦', kind: 'national', dates: [{ month: 7, day: 28 }], bestOf: [3, 3, 3, 3, 5] },
  harukouPrelim: { id: 'harukouPrelim', name: '春高予選', kind: 'prelim', dates: [{ month: 11, day: 1 }, { month: 11, day: 4 }, { month: 11, day: 7 }, { month: 11, day: 10 }, { month: 11, day: 13 }], bestOf: [3, 3, 3, 3, 3], next: 'harukou' },
  harukou: { id: 'harukou', name: '春高本戦', kind: 'national', dates: [{ month: 1, day: 5 }], bestOf: [3, 3, 3, 5, 5] },
};

export const ROUND_NAMES = ['1回戦', '2回戦', '準々決勝', '準決勝', '決勝'];

/**
 * 試合の経験：練習何日分か（練習指示の能力に入る。おまかせなら6能力に等分）。
 * スタメン＞途中出場＞ベンチ入り（登録されたが出ていない）＞ベンチ外（登録されていない）
 */
export const MATCH_EXP = { starter: 3, sub: 2, bench: 1, out: 0.5 };

/**
 * 評判（本家の最新作に合わせて6段階）。内部は点（0〜100）で持ち、段階で見せる。最初は弱小
 * 上がる：大会の成績・練習試合で同格以上に勝つ。下がる：年度の終わりに、その年に得た点が今の段階に見合わなければ少し下がる
 * 名門を引きずり下ろす特別な仕組みは入れない
 */
export const REPUTATION = {
  ranks: ['弱小', 'そこそこ', '中堅', '強豪', '名門', '超名門'],
  /** 段階が上がる点 */
  at: [0, 12, 26, 42, 60, 80],
  max: 100,
  gain: { prelimWin: 1, qualify: 4, nationalEntry: 3, nationalWin: 2, nationalChampion: 6, practiceWin: 0.3 },
  /** 段階ごとの、1年で見合う点。足りない分 × fall だけ年度の終わりに下がる */
  expected: [0, 4, 7, 11, 16, 22],
  fall: 0.5,
  /** 部費（年度の初めに入る） */
  budget: [100000, 130000, 170000, 220000, 300000, 400000],
  /** 新入生の人数と能力の平均 */
  newcomers: [
    { min: 4, max: 6, avg: 33 },
    { min: 4, max: 7, avg: 35 },
    { min: 5, max: 7, avg: 36 },
    { min: 5, max: 8, avg: 38 },
    { min: 6, max: 8, avg: 40 },
    { min: 6, max: 8, avg: 42 },
  ],
  /** 相手校の評判：強さがこの値以上で、その段階 */
  schoolAt: [0, 42, 48, 54, 60, 66],
};

/**
 * 監督特能の獲得・失効（spec「監督特能」）。3つまで持てる。取ってから years 年で失効し、取り直すと期限が延びる。
 * 獲得の場ごとの確率に、評判の段階の倍率（rankMul）を掛ける。勝負師は出にくい（weights）
 */
export const MANAGER_GAIN = {
  max: 3,
  years: 3,
  chance: { seminar: 0.085, ob: 0.085, coach: 0.021, cup: 0.18 },
  rankMul: [1, 1.3, 1.6, 1.9, 2.3, 2.6],
  /** 覚える特能の出やすさ（書いていないものは1） */
  weights: { shoubushi: 0.15 } as Record<string, number>,
  /** 研修会パネル・OBパネルの盤面での重み（OBパネルは卒業生がいる年だけ） */
  panel: { seminar: 2, ob: 2 },
};

/**
 * 練習効率（spec.md）：イベントの効き目。選手ごとに持ち、練習の経験の計算にもう1つ掛ける数として入る。
 * 倍率は決まった値（特能の段階と同じく、バランス調整では動かさない。調整はイベントの起きやすさで行う）。
 * 続く長さは練習カードを使った回数（1回か2回）。休養・練習指示・練習試合申し込みのカードは数えない。
 * 重なった時：アップ同士・ダウン同士は強い方を残して回数は長い方。アップとダウンは打ち消し合う（どちらも消える）
 */
export const EFFICIENCY = {
  up: { small: 1.2, normal: 1.5, big: 2.0 },
  down: { small: 0.9, normal: 0.75, big: 0.5 },
} as const;

/** パネルのイベントの量（docs/events/panel-events.md。バランス調整で動かす） */
export const EVENT_AMOUNTS = {
  /** 調子が上がる・下がる段階 */
  condition: 1,
  /** 信頼が少し上がる・下がる */
  trustUp: 3,
  trustDown: 3,
  /** 体力が減る */
  energyDown: 20,
  /** 経験が入る（練習指示の能力に。おまかせなら6能力に等分）：能力の値の分 */
  exp: 1.5,
  /** 能力が少し下がる（ランダムな1つ） */
  abilityDown: 2,
  /** 特訓：成功のしやすさは、特能の取りやすさの確率 ×（1 ＋ 信頼 × trainingPerTrust）（信頼0で×1、100で×2）。信頼が上がる量 */
  trainingPerTrust: 0.01,
  trainingTrust: 5,
  /** 特訓で選べる選手の数 */
  trainingCandidates: 3, trainingTraits: 3,
};

/**
 * 特能の取りやすさ（traitEase.ts）。chance：段階1〜5の確率（覚える機会が来た時に覚えられる確率）。
 * tier：特能ごとの段階。青は測った効き方が大きいほど、赤は害が大きいほど取りにくい（付きにくい）。金特はいつも5。
 * 一覧にないものは defaultTier
 */
export const TRAIT_EASE = {
  chance: [0.6, 0.4, 0.25, 0.12, 0.05],
  defaultTier: 3,
  tier: {
    // 青：段階5（よく効く）
    clutch: 5, stable: 5,
    // 青：段階4
    jumpFloatPro: 4, digger: 4, crossHit: 4, quickHit: 4,
    // 青：段階3
    command: 3, softReceive: 3, straightHit: 3, reaction: 3, defenseCore: 3, oneTouch: 3,
    pinchServer: 3, serveStreak: 3, killBlock: 3,
    // 青：段階2
    shakeOk: 2, tossMaster: 2, blockOutHit: 2, receiveMaster: 2, secondHit: 2, pancake: 2, setEye: 2, courseRead: 2,
    // 青：段階1（効きがほとんど見えない）
    spikeServePro: 1, handling: 1, combo: 1, secondSet: 1, feint: 1, backSetPro: 1, underToss: 1, timeDiff: 1,
    badPassSet: 1, blockFollow: 1, tipPick: 1, direct: 1, weakSnipe: 1,
    // 第5段階2で足した特能（測ると、どれも効きは小さい）
    jumpSetOk: 1, jumpSetPro: 1, quickRecover: 1, netSense: 1, tenacity: 1,
    netTouchMany: 1, slowRecover: 1, roughSet: 1,
    // 解禁：ジャンフロ◯・スパイクサーブ◯は◎・金への入り口
    jumpFloat: 2, spikeServe: 2,
    // バックアタック・ツーアタックは、覚えると得点率が少し下がる（男女の平均で −0.8点・−0.4点）。ブロード +0.3点、リバウンド +0.8点
    backAttack: 1, dump: 1, broad: 2, rebound: 3,
    // 個性（入学時に決まる）：緑は4。効きの大きいものと、技巧派・力任せ・全力・サボり屋は5
    aggressiveServe: 4, safeServe: 4, shortServe: 4, longServe: 4, personServe: 4, seamServe: 4, straightPref: 4, crossPref: 4,
    hardHitter: 4, softHitter: 4, commitBlock: 4, readBlock: 4, overhandPass: 4, underhandPass: 4, aceSetter: 4, spreadSetter: 4,
    secondOverhand: 4, secondUnderhand: 4, activeDefense: 5, passiveDefense: 5, finesse: 5, brute: 5, slacker: 5,
    // 赤：害が大きいほど付きにくい
    backSetBad: 1, handlingBad: 1, badSetBad: 1, badPassBad: 1, feintObvious: 1, blockOutWeak: 1,
    suckedIn: 2, setTell: 2, serveMiss: 2, repeatBad: 2, hardBad: 2, moody: 2,
    serveTossBad: 3, serveReceiveBad: 3, shakeWeak: 3,
    receiveBad: 4, fastSetBad: 4,
    allOut: 5,
    pressureWeak: 5, netMany: 5, outMany: 5,
  } as Record<string, number>,
};

// ---------------- 特能の覚え方（spec.md「特能の覚え方」） ----------------

/** 解禁型の特能が、合宿でどの能力の練習の候補になるか */
export const UNLOCK_ABILITY: Record<string, TrainKey> = {
  jumpFloat: 'technique', dump: 'technique', rebound: 'technique', spikeServe: 'power', backAttack: 'jump', broad: 'speed',
};

/**
 * 活躍の条件。need：1試合でこの数以上。none：1本もない。roles：試合で主についた位置。
 * teamBlock：チームのブロック得点。share：a が b のこの割合以上。win：勝った試合
 */
export interface FeatRule {
  need: FeatCounts;
  none?: FeatKey[];
  roles?: Role[];
  teamBlock?: number;
  share?: { a: FeatKey; b: FeatKey; min: number };
  win?: boolean;
}

/** 試合の活躍 → 覚える特能（青・解禁型）。1試合に rolls 個だけ選んで判定する。5〜15%くらいで起きる本数（scripts/feat-check.ts で測る） */
export const FEAT_ROLLS = 1;
export const FEATS: Record<string, FeatRule> = {
  // サーブ
  jumpFloat: { need: { aceFloat: 1 } },
  spikeServe: { need: { pts: 12 } },
  jumpFloatPro: { need: { aceJumpFloat: 2 } },
  spikeServePro: { need: { aceSpike: 1 } },
  weakSnipe: { need: { ace: 2 } },
  serveStreak: { need: { serveRun: 5 } },
  pinchServer: { need: { subServeRun: 3 } },
  // 攻撃
  straightHit: { need: { straight: 6 } },
  crossHit: { need: { cross: 6 } },
  feint: { need: { tip: 2 } },
  blockOutHit: { need: { blockOut: 2 } },
  secondHit: { need: { second: 2 } },
  direct: { need: { direct: 1 } },
  quickHit: { need: { quick: 7 } },
  timeDiff: { need: { timeDiff: 3 } },
  backAttack: { need: { high: 6 } },
  broad: { need: { kills: 10 } },
  dump: { need: { kills: 1 }, roles: ['S'] },
  rebound: { need: { recycled: 1 } },
  // ブロック
  killBlock: { need: { block: 4 } },
  reaction: { need: { blockFast: 3 } },
  courseRead: { need: { block: 3 }, roles: ['OH', 'OP'] },
  oneTouch: { need: { oneTouch: 4 } },
  blockFollow: { need: { cover: 2 } },
  command: { need: {}, teamBlock: 12, roles: ['MB'] },
  netSense: { need: { block: 3 }, none: ['netTouch'] },
  // レシーブ
  receiveMaster: { need: { recvA: 10 } },
  shakeOk: { need: { recvAJumpFloat: 4 } },
  softReceive: { need: { recvSoft: 7 } },
  digger: { need: { digHard: 10 } },
  tipPick: { need: { digTip: 6 } },
  pancake: { need: { digDive: 5 } },
  tenacity: { need: { chase: 1 } },
  quickRecover: { need: { diveScore: 1 } },
  defenseCore: { need: { digA: 8 } },
  underToss: { need: { secondAssist: 2 }, roles: ['L'] },
  // トス
  secondSet: { need: { secondAssist: 2 } },
  tossMaster: { need: { assist: 35 } },
  combo: { need: { assistQuick: 12 } },
  setEye: { need: { assist: 20 }, share: { a: 'assistFree', b: 'assist', min: 0.8 } },
  backSetPro: { need: { assistBack: 9 } },
  badPassSet: { need: { assistBad: 4 } },
  handling: { need: { assistSpin: 7 } },
  jumpSetOk: { need: { assistGood: 28 } },
  jumpSetPro: { need: { assistJump: 9 } },
  // 全般
  clutch: { need: { clutchPts: 5 } },
  stable: { need: { pts: 8 }, none: ['errors'] },
};

/** 本戦の活躍 → 覚える金特（元の青を持つ選手。青より条件はゆるい）。当てはまる選手全員を、段階5の確率で判定する */
export const GOLD_FEATS: Record<string, FeatRule> = {
  magicBall: { need: { aceJumpFloat: 1 } },
  cannonServe: { need: { aceSpike: 1 } },
  ironWall: { need: { block: 3 } },
  readAll: { need: { block: 2 } },
  guardian: { need: { digHard: 7 } },
  perfectCut: { need: { recvA: 8 } },
  commander: { need: { assist: 30 } },
  airCommander: { need: { assistJump: 7 } },
  godSpeed: { need: { quick: 5 } },
  showman: { need: { clutchPts: 3 } },
  aceAura: { need: { pts: 15 }, win: true },
};

/** 特能の本。買い物に並ぶ数・入れ替わる勝ち数・値段（段階1〜5）、金特の本。OBがくれる確率 */
export const BOOKS = {
  perWins: 5, shelf: 3,
  price: [20000, 30000, 50000, 80000, 120000],
  goldChance: 0.05, goldPrice: 300000,
  ob: { blue: 0.12, gold: 0.05 },
  /** 元の青がない金特の本を使える位置 */
  auraRoles: ['OH', 'OP'] as Role[],
};

/** 個性（入学時に決まる）：緑の組のほかに、対になっているもの */
export const PERSONALITY_PAIRS: [string, string][] = [['finesse', 'brute'], ['allOut', 'slacker']];

/** 相手校の選手が持つ特能：学校の評判の段階（弱小 … 超名門）ごとの、取りやすさの段階（0＝持たない） */
export const OPPONENT_TRAITS = {
  jumpFloat: [4, 3, 2, 2, 1, 1],
  spikeServe: [5, 4, 3, 3, 2, 2],
  backAttack: [5, 4, 3, 2, 1, 1],
  broad: [5, 4, 4, 3, 2, 2],
  dump: [5, 4, 3, 3, 2, 2],
  rebound: [5, 5, 4, 4, 3, 3],
  /** サーブの◎（◯を持つ選手） */
  servePro: [0, 0, 5, 5, 4, 3],
  /** 金特（元の青を持つ選手） */
  gold: [0, 0, 0, 0, 5, 4],
};
