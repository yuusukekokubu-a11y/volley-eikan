// パネルのイベント第1弾（docs/events/panel-events.md。こくぶさん添削済み）。選択肢はまだなし（特訓だけ、3人から1人を選ぶ）。
// {name} は選手の名前、{name2} は2人目の選手。マネージャーの台詞は speaker: 'manager'（話すのは一番上の学年のマネージャー）。
// 調子・信頼・体力・経験の量は EVENT_AMOUNTS（バランス調整で動かす）。練習効率の倍率と回数は決まった値（EFFICIENCY）。

import { EVENT_AMOUNTS as A } from './constants';
import type { EventDef } from './events';

import type { Cond } from './events';

/** 対象の選手：どの学年でも（引退した選手はイベントに出ない） */
const ALL: Cond = { kind: 'grade', in: [1, 2, 3] };

export const PANEL_EVENTS: EventDef[] = [
  // ---------------- 青パネル（良いことだけ） ----------------
  {
    id: 'blue-fullGym', trigger: { panel: ['blue'] }, speaker: 'manager',
    text: '監督、今日は他の部がお休みで、体育館を全部使えます！',
    effects: [{ kind: 'efficiency', dir: 'up', size: 'normal', uses: 1, target: 'team' }],
  },
  {
    id: 'blue-snack', trigger: { panel: ['blue'] },
    text: '保護者の方から、差し入れのおにぎりが届いた！',
    effects: [{ kind: 'energyFull', target: 'team' }, { kind: 'trust', delta: A.trustUp, target: { random: [2, 4] } }],
  },
  {
    id: 'blue-newspaper', trigger: { panel: ['blue'] }, speaker: 'manager',
    text: '監督！地元の新聞に、うちの部が載ってます！',
    effects: [{ kind: 'condition', delta: A.condition, target: { random: [2, 3] } }],
  },
  {
    id: 'blue-video', trigger: { panel: ['blue'] }, group: [2, 3],
    text: '{name}たちが、強豪校の試合のビデオを見て研究している',
    effects: [{ kind: 'efficiency', dir: 'up', size: 'big', uses: 1, target: 'group' }],
  },
  {
    id: 'blue-selfPractice', trigger: { panel: ['blue'] }, subject: [ALL],
    text: '{name}が、練習のあとも残って自主練をしていた',
    effects: [{ kind: 'focusExp', amount: A.exp }],
  },

  // ---------------- 赤パネル（悪いことだけ） ----------------
  {
    id: 'red-halfGym', trigger: { panel: ['red'] }, speaker: 'manager',
    text: '今日は他の部と体育館を半分ずつだそうです……',
    effects: [{ kind: 'efficiency', dir: 'down', size: 'small', uses: 1, target: 'team' }],
  },
  {
    id: 'red-sleepy', trigger: { panel: ['red'] }, group: [1, 2],
    text: '{name}があくびばかりしている。夜更かししたらしい',
    effects: [{ kind: 'condition', delta: -A.condition, target: 'group' }],
  },
  {
    id: 'red-quarrel', trigger: { panel: ['red'] }, group: [2, 2],
    text: '練習中に{name}と{name2}が言い合いになった',
    effects: [{ kind: 'trust', delta: -A.trustDown, target: 'group' }],
  },
  {
    id: 'red-finger', trigger: { panel: ['red'] }, subject: [ALL], subjectBy: 'lowEnergy',
    text: '{name}が練習中に指を痛めてしまった',
    effects: [{ kind: 'abilityDown', amount: A.abilityDown }, { kind: 'energy', delta: -A.energyDown }],
  },
  {
    id: 'red-makeup', trigger: { panel: ['red'] }, group: [2, 3],
    text: '{name}たちが補習で練習に遅れてきた',
    effects: [{ kind: 'efficiency', dir: 'down', size: 'normal', uses: 1, target: 'group' }],
  },
  {
    id: 'red-tired', trigger: { panel: ['red'] },
    text: 'なんだかみんな体が重そうだ。疲れがたまっているのかもしれない',
    effects: [{ kind: 'condition', delta: -A.condition, target: { random: [2, 3] } }],
  },

  // ---------------- 白パネル（場面は同じで、結果が良い方か悪い方にランダムに分かれる） ----------------
  {
    id: 'white-college', trigger: { panel: ['white'] },
    text: '近くの大学と合同練習をした',
    results: [
      { text: 'いい刺激になったみたいだ', effects: [{ kind: 'efficiency', dir: 'up', size: 'small', uses: 1, target: 'team' }] },
      { text: 'こてんぱんにされて、みんな落ち込んでいる', effects: [{ kind: 'condition', delta: -A.condition, target: { random: [2, 4] } }] },
    ],
  },
  {
    id: 'white-soreness', trigger: { panel: ['white'] }, subject: [ALL],
    text: '{name}が筋肉痛だと言っている',
    results: [
      { text: '体がきたえられてきた証拠だ', effects: [{ kind: 'focusExp', amount: A.exp }] },
      { text: '動きが重そうだ', effects: [{ kind: 'energy', delta: -A.energyDown }] },
    ],
  },
  {
    id: 'white-assembly', trigger: { panel: ['white'] },
    text: '全校集会で、部の紹介をした',
    results: [
      { text: '大きな拍手をもらった！', effects: [{ kind: 'condition', delta: A.condition, target: { random: [2, 4] } }] },
      { text: 'すべってしまった……', effects: [{ kind: 'condition', delta: -A.condition, target: { random: [2, 4] } }] },
    ],
  },
  {
    id: 'white-rain', trigger: { panel: ['white'] },
    text: '外は雨。体育館の中が蒸し暑い',
    results: [
      { text: 'それでもみんな集中している', effects: [{ kind: 'efficiency', dir: 'up', size: 'small', uses: 1, target: 'team' }] },
      { text: 'みんなばててしまった', effects: [{ kind: 'energy', delta: -A.energyDown, target: 'team' }] },
    ],
  },

  // ---------------- 特訓パネル（3人から1人を選ぶ。中身は仕組みの側：Season.training） ----------------
  {
    id: 'training', trigger: { panel: ['training'] }, speaker: 'manager', special: 'training',
    text: '監督、特訓を見てほしいって選手がいます！',
  },
];

/** 特訓の結果の文章（{name} は選手、{trait} は覚えた特能） */
export const TRAINING_TEXT = {
  /** 2段目（挑戦する特能を選ぶ）：選んだ選手の台詞 */
  ask: '監督！特訓、よろしくお願いします！',
  success: '{name}が『{trait}』を身につけた！',
  fail: '{name}は惜しくも身につけられなかった。でも、手ごたえはあったみたいだ',
};
