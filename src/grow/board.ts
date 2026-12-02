// 双六の盤面（1マス＝1日）。1年分の日付にパネルを並べる。決まった日の行事は日付に固定し、ほかは色のパネルを重みで並べる。
// ルート分岐：分かれ道のパネルの次の数日は2つの道に分かれ、どちらを通るかを選ぶ（終わるとまた1本に戻る）。

import { Rng } from '../sim/rng';
import { BRANCH, CAMP, MANAGER_GAIN, DAYS_IN_YEAR, FIRST_WEEKDAY, FIXED_EVENTS, PANEL_WEIGHTS, YEAR_START } from './constants';

export type PanelKind = 'blue' | 'red' | 'white' | 'green' | 'yellow' | 'training' | 'seminar' | 'ob' | 'branch' | 'fixed';

export interface Panel {
  kind: PanelKind;
  /** 定期イベントのパネル：行事の ID */
  fixedId?: string;
}

/** 1日分のマス。分かれている日は lanes が2つ */
export interface BoardDay {
  /** 年の中の日（0＝4月1日） */
  index: number;
  month: number;
  day: number;
  lanes: Panel[];
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** 年の中の日（0＝4月1日）→ 月日 */
export function dateOf(index: number): { month: number; day: number } {
  let m = YEAR_START.month;
  let d = YEAR_START.day + index;
  while (d > MONTH_DAYS[m - 1]) {
    d -= MONTH_DAYS[m - 1];
    m = m === 12 ? 1 : m + 1;
  }
  return { month: m, day: d };
}

/** 月日 → 年の中の日 */
export function indexOf(month: number, day: number): number {
  for (let i = 0; i < DAYS_IN_YEAR; i++) {
    const d = dateOf(i);
    if (d.month === month && d.day === day) return i;
  }
  throw new Error(`日付がありません: ${month}/${day}`);
}

/** 曜日（0＝日曜 … 6＝土曜）。year 年目の、年の中の日 index */
export function weekdayOf(year: number, index: number): number {
  return (FIRST_WEEKDAY + (year - 1) * DAYS_IN_YEAR + index) % 7;
}

/** 合宿の日（夏・冬の合宿の間）。kind を返す */
export function campOf(index: number): 'summer' | 'winter' | null {
  for (const k of ['summer', 'winter'] as const) {
    const start = indexOf(CAMP[k].start.month, CAMP[k].start.day);
    if (index >= start && index < start + CAMP.days) return k;
  }
  return null;
}

/** 色のパネル。合宿の日には緑パネルを置かない */
function colorPanel(rng: Rng, noGreen = false, ob = false): Panel {
  // 研修会パネルはいつも、OBパネルは卒業生がいる年だけ
  const w: Partial<Record<PanelKind, number>> = { ...PANEL_WEIGHTS.default, seminar: MANAGER_GAIN.panel.seminar, ...(ob ? { ob: MANAGER_GAIN.panel.ob } : {}) };
  const kind = rng.weighted(Object.entries(w).filter(([k]) => !(noGreen && k === 'green')).map(([k, v]) => ({ item: k as PanelKind, w: v! })))!;
  return { kind };
}

/** 1年分の盤面（1本の道）。ob：OBパネルを置く（卒業生がいる年）。
 * 分岐パネルは、ちょうど止まった時だけその先が分かれる（分かれた道は止まった時に作る：branchRoads） */
export function makeBoard(seed: number, opts: { ob?: boolean } = {}): BoardDay[] {
  const ob = !!opts.ob;
  const rng = new Rng(seed * 97 + 5);
  const fixed = new Map(FIXED_EVENTS.map(f => [indexOf(f.month, f.day), f.id]));
  const days: BoardDay[] = [];
  for (let i = 0; i < DAYS_IN_YEAR; i++) {
    const { month, day } = dateOf(i);
    const f = fixed.get(i);
    if (f) {
      days.push({ index: i, month, day, lanes: [{ kind: 'fixed', fixedId: f }] });
      continue;
    }
    // 分岐パネル（年の終わりの近くでは置かない）
    if (i < DAYS_IN_YEAR - BRANCH.maxDays - 1 && rng.chance(BRANCH.chance)) {
      days.push({ index: i, month, day, lanes: [{ kind: 'branch' }] });
      continue;
    }
    days.push({ index: i, month, day, lanes: [colorPanel(rng, !!campOf(i), ob)] });
  }
  return days;
}

/**
 * 分岐パネルにちょうど止まった時：その先の数日を、パネルの並びが違う道（BRANCH.roads 本）にする。
 * 行事の日はどの道にも同じ行事を置く。道ごとのパネルの並び（roads[道][日]）を返す
 */
export function branchRoads(board: BoardDay[], from: number, rng: Rng, ob: boolean): { start: number; roads: Panel[][] } {
  const n = BRANCH.minDays + Math.floor(rng.range(0, BRANCH.maxDays - BRANCH.minDays + 1));
  const start = from + 1;
  const days = board.slice(start, Math.min(board.length, start + n));
  const roads = Array.from({ length: BRANCH.roads }, () => days.map(d =>
    d.lanes[0].kind === 'fixed' ? { ...d.lanes[0] } : colorPanel(rng, !!campOf(d.index), ob)));
  return { start, roads };
}
