// イベントの仕組み（いつ起きるか・何が起きるか・選択肢）。中身（文章・選択肢・効果）は CLAUDE.md の
// 「イベントの中身の作り方」で入れるので、ここには仕組みだけを置く（ゲームに出るイベントはまだ登録しない）。
//
// イベントはデータで書く：
//   いつ起きるか … きっかけ（パネルの色・定期イベントの ID）＋ 条件（月・学年・ポジション・印など）＋ 重み
//   誰に起きるか … 対象の選手（条件に合う選手から1人。なければチーム全体のイベント）
//   何が起きるか … 文章（{name} は対象の選手の名前、{number} は背番号に置き換える）
//   選択肢       … それぞれに効果（決まった種類の組み合わせ）。選択肢がなければ、すぐに効果をかける

import { addAbilityExp, gradeOf, TRAIN_KEYS } from '../sim/player';
import type { Rng } from '../sim/rng';
import { gainTrait } from '../sim/traits';
import type { Player, Role, TrainKey } from '../sim/types';
import type { PanelKind } from './board';
import { EFFICIENCY, ENERGY } from './constants';
import { addEfficiency } from './practice';

/** 条件 */
export type Cond =
  | { kind: 'month'; in: number[] }
  | { kind: 'grade'; in: number[] }          // 対象の選手の学年
  | { kind: 'role'; in: Role[] }             // 対象の選手のポジション（一番適性の高い位置）
  | { kind: 'flag'; name: string; is: boolean }
  | { kind: 'energyBelow'; value: number }   // 対象の選手の育成用の体力
  | { kind: 'moneyAtLeast'; value: number };

/**
 * 効果。target を省くと、対象の選手（いなければチーム全体）。
 * 'group' はイベントで選んだ何人か（EventDef.group）、{ random: [最小, 最大] } はその場でランダムに選ぶ何人か
 */
export type Effect = (
  | { kind: 'ability'; key: TrainKey; delta: number }       // 能力を直接上下
  | { kind: 'exp'; key: TrainKey; amount: number }          // 能力の経験（端数がたまると上がる）
  | { kind: 'condition'; delta: number }                    // 調子（-2〜+2）
  | { kind: 'trust'; delta: number }                        // 信頼度
  | { kind: 'energy'; delta: number }                       // 育成用の体力
  // 怪我：chance の確率で起き、能力・体力・調子が少し下がる（練習できなくなる状態はない）。体力が低いほど起きやすい
  | { kind: 'injury'; chance: number; abilities?: Partial<Record<TrainKey, number>>; energy?: number; condition?: number }
  | { kind: 'traitProgress'; id: string; delta: number }    // 特能のきっかけ
  | { kind: 'gainTrait'; id: string }                       // 特能を覚える
  | { kind: 'money'; delta: number }                        // お金（稼ぎ方は「練習」の段階で相談。今は種類として持つだけ）
  | { kind: 'flag'; name: string; value: boolean }          // 印（後のイベントの条件に使う）
  | { kind: 'efficiency'; dir: 'up' | 'down'; size: 'small' | 'normal' | 'big'; uses: 1 | 2 } // 練習効率（倍率は決まった値）
  | { kind: 'energyFull' }                                  // 体力が回復する（満タンまで）
  | { kind: 'focusExp'; amount: number }                    // 練習指示の能力に経験（おまかせなら6能力に等分）
  | { kind: 'abilityDown'; amount: number }                 // ランダムな能力1つが少し下がる
) & { target?: 'subject' | 'team' | 'group' | { random: [number, number] } };

/** 白パネルなどの結果（場面は同じで、結果が分かれる）。文章と効果 */
export interface EventResult {
  text: string;
  effects: Effect[];
  weight?: number;
}

export interface Choice {
  label: string;
  effects: Effect[];
  /** 続けて起きるイベント */
  next?: string;
}

export interface EventDef {
  id: string;
  /** きっかけ：止まったパネルの色、または定期イベントの ID */
  trigger: { panel?: PanelKind[]; fixed?: string };
  /** 起きる条件（すべて満たす時だけ） */
  when?: Cond[];
  /** 対象の選手を選ぶ条件（省くと、チーム全体のイベント） */
  subject?: Cond[];
  /** 同じきっかけの中での選ばれやすさ */
  weight?: number;
  /** 話し手（マネージャーの台詞など。省くと地の文） */
  speaker?: 'manager';
  /** 何人かを選ぶイベント（「〇〇たちが」）：ランダムに [最小, 最大] 人。対象の選手は最初の1人、{name2} は2人目 */
  group?: [number, number];
  /** 対象の選手の選び方：lowEnergy は体力が低い選手ほど選ばれやすい */
  subjectBy?: 'lowEnergy';
  /** 結果が分かれるイベント（白パネル）。重みで1つ選び、その文章も出す */
  results?: EventResult[];
  /** 仕組みの側で中身を作るイベント（特訓：3人から1人を選ぶ） */
  /** training：特訓（選手を選ぶ）、trainingTrait：特訓の2段目（その選手が挑戦する特能を選ぶ） */
  special?: 'training' | 'trainingTrait';
  text: string;
  choices?: Choice[];
  effects?: Effect[];
}

/** イベントを起こす時に見る、育成の状態 */
export interface EventWorld {
  year: number;
  month: number;
  players: Player[];
  flags: Record<string, boolean>;
  money: number;
}

/** 起きているイベント（選択肢を待っている） */
export interface PendingEvent {
  def: EventDef;
  subjectId?: string;
  /** 何人かを選ぶイベントの選手 */
  groupIds?: string[];
  text: string;
  /** 結果が分かれるイベントで、選ばれた結果の文章（効果をかけた後に入る） */
  resultText?: string;
  /** 特訓の2段目：挑戦する特能の候補（特能の ID） */
  traitIds?: string[];
}

const bestRole = (p: Player): Role => (Object.entries(p.aptitude) as [Role, number][]).sort((a, b) => b[1] - a[1])[0][0];

function checkCond(c: Cond, w: EventWorld, p?: Player): boolean {
  switch (c.kind) {
    case 'month': return c.in.includes(w.month);
    case 'flag': return !!w.flags[c.name] === c.is;
    case 'moneyAtLeast': return w.money >= c.value;
    case 'grade': return !!p && c.in.includes(gradeOf(p, w.year));
    case 'role': return !!p && c.in.includes(bestRole(p));
    case 'energyBelow': return !!p && p.energy < c.value;
  }
}

/** きっかけに合うイベントを1つ選ぶ（条件を満たすものから重みで）。対象の選手もここで決める */
export function pickEvent(defs: EventDef[], trigger: { panel?: PanelKind; fixed?: string }, w: EventWorld, rng: Rng): PendingEvent | null {
  const cands: { def: EventDef; subject?: Player }[] = [];
  for (const def of defs) {
    const hit = trigger.fixed ? def.trigger.fixed === trigger.fixed : !!trigger.panel && !!def.trigger.panel?.includes(trigger.panel);
    if (!hit) continue;
    if (!(def.when ?? []).every(c => checkCond(c, w))) continue;
    if (def.group && w.players.length < def.group[0]) continue;
    if (def.subject) {
      const ok = w.players.filter(p => def.subject!.every(c => checkCond(c, w, p)));
      if (!ok.length) continue;
      const subject = def.subjectBy === 'lowEnergy'
        ? rng.weighted(ok.map(p => ({ item: p, w: ENERGY.max + 10 - p.energy })))!
        : ok[Math.floor(rng.range(0, ok.length)) % ok.length];
      cands.push({ def, subject });
    } else cands.push({ def });
  }
  if (!cands.length) return null;
  const pick = rng.weighted(cands.map(c => ({ item: c, w: c.def.weight ?? 1 })))!;
  // 何人かを選ぶイベント：対象の選手は最初の1人
  let group: Player[] | undefined;
  if (pick.def.group) {
    group = pickSome(w.players, pick.def.group, rng);
    return start(pick.def, group[0], group);
  }
  return start(pick.def, pick.subject);
}

/** ランダムに [最小, 最大] 人を選ぶ（かぶらない） */
export function pickSome(players: Player[], [min, max]: [number, number], rng: Rng): Player[] {
  const pool = [...players];
  const n = Math.min(pool.length, min + Math.floor(rng.range(0, max - min + 1)));
  const out: Player[] = [];
  for (let k = 0; k < n; k++) out.push(...pool.splice(Math.floor(rng.range(0, pool.length)), 1));
  return out;
}

function start(def: EventDef, subject?: Player, group?: Player[]): PendingEvent {
  const text = def.text.replaceAll('{name}', subject?.name ?? '').replaceAll('{name2}', group?.[1]?.name ?? '')
    .replaceAll('{number}', subject ? String(subject.number) : '');
  return { def, subjectId: subject?.id, groupIds: group?.map(p => p.id), text };
}

/** 怪我の起きやすさ：体力が低いほど高い（体力0で ENERGY.injuryLowMul 倍） */
export function injuryChance(base: number, energy: number): number {
  const low = Math.max(0, ENERGY.lowFrom - energy) / ENERGY.lowFrom;
  return Math.min(1, base * (1 + (ENERGY.injuryLowMul - 1) * low));
}

/** 効果をかける。怪我のように確率で起きる効果には rng を使う */
export function applyEffects(effects: Effect[], w: EventWorld, subjectId: string | undefined, rng: Rng, groupIds?: string[]) {
  const subject = w.players.find(p => p.id === subjectId);
  for (const e of effects) {
    const t = e.target;
    const targets = t === 'team' ? w.players
      : t === 'group' ? w.players.filter(p => groupIds?.includes(p.id))
      : typeof t === 'object' ? pickSome(w.players, t.random, rng)
      : subject ? [subject] : w.players;
    switch (e.kind) {
      case 'money': w.money += e.delta; continue;
      case 'flag': w.flags[e.name] = e.value; continue;
    }
    for (const p of targets) {
      switch (e.kind) {
        case 'ability': p[e.key] = Math.max(1, Math.min(100, p[e.key] + e.delta)); break;
        case 'exp': addAbilityExp(p, e.key, e.amount); break;
        case 'condition': p.condition = Math.max(-2, Math.min(2, p.condition + e.delta)); break;
        case 'trust': p.trust = Math.max(0, Math.min(100, p.trust + e.delta)); break;
        case 'energy': p.energy = Math.max(0, Math.min(ENERGY.max, p.energy + e.delta)); break;
        case 'injury': {
          if (!rng.chance(injuryChance(e.chance, p.energy))) break;
          for (const [k, v] of Object.entries(e.abilities ?? {})) p[k as TrainKey] = Math.max(1, Math.min(100, p[k as TrainKey] + v!));
          if (e.energy) p.energy = Math.max(0, Math.min(ENERGY.max, p.energy + e.energy));
          if (e.condition) p.condition = Math.max(-2, Math.min(2, p.condition + e.condition));
          break;
        }
        case 'traitProgress': p.traitProgress[e.id] = (p.traitProgress[e.id] ?? 0) + e.delta; break;
        case 'gainTrait': gainTrait(p, e.id); break;
        case 'efficiency': addEfficiency(p, EFFICIENCY[e.dir][e.size], e.uses); break;
        case 'energyFull': p.energy = ENERGY.max; break;
        case 'focusExp': {
          const f = p.practice.focus;
          if (f === 'auto') for (const k of TRAIN_KEYS) addAbilityExp(p, k, e.amount / TRAIN_KEYS.length);
          else addAbilityExp(p, f, e.amount);
          break;
        }
        case 'abilityDown': {
          const k = rng.pick(TRAIN_KEYS);
          p[k] = Math.max(1, p[k] - e.amount);
          break;
        }
      }
    }
  }
}

/**
 * 選択肢を選ぶ（選択肢のないイベントは index を省く）。効果をかけ、続けて起きるイベントがあれば返す
 */
export function resolveEvent(ev: PendingEvent, w: EventWorld, defs: EventDef[], rng: Rng, index?: number): PendingEvent | null {
  const choice = ev.def.choices && index !== undefined ? ev.def.choices[index] : undefined;
  if (ev.def.choices?.length && !choice) throw new Error('選択肢を選んでください');
  applyEffects(choice ? choice.effects : ev.def.effects ?? [], w, ev.subjectId, rng, ev.groupIds);
  // 結果が分かれるイベント：重みで1つ選んで、その効果もかける
  if (ev.def.results?.length) {
    const res = rng.weighted(ev.def.results.map(x => ({ item: x, w: x.weight ?? 1 })))!;
    applyEffects(res.effects, w, ev.subjectId, rng, ev.groupIds);
    ev.resultText = res.text.replaceAll('{name}', w.players.find(p => p.id === ev.subjectId)?.name ?? '');
  }
  const nextId = choice?.next;
  if (!nextId) return null;
  const next = defs.find(d => d.id === nextId);
  if (!next) throw new Error(`続きのイベントがありません: ${nextId}`);
  return start(next, w.players.find(p => p.id === ev.subjectId));
}

/** ゲームに出るイベント（中身は「イベントの中身の作り方」で入れる。docs/events/ の骨組みから） */
export { PANEL_EVENTS as EVENTS } from './panelEvents';
