// 描画で共通に使うもの。

import type { Tactics, TeamId } from '../sim/types';

export const TEAM_COLOR: Record<TeamId, { main: string; libero: string }> = {
  A: { main: '#d23b3b', libero: '#f2a33a' },
  B: { main: '#2f63c9', libero: '#2bb3a3' },
};

/**
 * 再生の基準の速さ（現実の何倍で見せるか）。「1倍」はこの速さで、2倍・4倍もこれが基準。
 * 試合の計算と記録の時刻は変えず、描画の時間の進め方だけを変える。スマホで見て調整する
 */
export const PLAYBACK_RATE = 0.8;

/** 能力の段階の区切り（この値以上でその段階）。見せ方は「B 72」のように段階と数値を並べる */
export const ABILITY_RANKS: { at: number; rank: string }[] = [
  { at: 90, rank: 'S' }, { at: 80, rank: 'A' }, { at: 70, rank: 'B' }, { at: 60, rank: 'C' },
  { at: 50, rank: 'D' }, { at: 40, rank: 'E' }, { at: 20, rank: 'F' }, { at: -Infinity, rank: 'G' },
];

export function abilityRank(v: number): string {
  return ABILITY_RANKS.find(r => v >= r.at)!.rank;
}

/** ポジション適性の記号（0〜3の段階） */
export const APT_MARK = ['－', '△', '○', '◎'];

/** 方針（作戦3項目）の選択肢と呼び名 */
export const TACTIC_OPTS: { key: keyof Tactics; label: string; items: [string, string][] }[] = [
  { key: 'attack', label: '攻撃', items: [['ace', 'エース中心'], ['balance', 'バランス'], ['quick', '速攻中心']] },
  { key: 'block', label: 'ブロック', items: [['bunch', 'バンチ'], ['spread', 'スプレッド'], ['dedicate', 'デディケート']] },
  { key: 'receive', label: 'レシーブ', items: [['front', '前寄り'], ['back', '後ろ寄り']] },
];
export const TACTIC_NAME: Record<string, string> = Object.fromEntries(TACTIC_OPTS.flatMap(o => o.items));

/**
 * 育成のメインの動きの長さ（ミリ秒。ふつうの速さの時）。画面を押している間と、連打している間だけ fast 倍に速くなる
 */
export const MOTION = {
  /** 今いる日のマグネットが1日分滑る */
  dayMs: 190,
  /** 使ったカードが外れる・新しいカードが貼られる */
  cardMs: 340,
  /** 予定表が詰まり、先の予定が書き足される */
  writeMs: 420,
  /** お金・体力などの数字が変わる */
  numberMs: 600,
  /** 押している間・連打している間の速さの倍率 */
  fast: 4,
  /** 指を離してから、この間に次に押せば連打として速いまま */
  tapKeepMs: 350,
};

/** 一覧の1行と見出しの行の高さ（parts.css と同じ値）。入る行の数を数えるのに使う */
export const ROW_H = 36;
export const ROW_HEAD_H = 22;

/** 入れ物の高さに入る行の数（見出しの行を除く） */
export function rowsThatFit(el: HTMLElement, reserve = 0): number {
  return Math.max(1, Math.floor((el.clientHeight - ROW_HEAD_H - reserve) / ROW_H));
}

/** 「次へ」（右下）。1ページに収まる時は出さない。最後まで行ったら最初に戻る */
export function nextHtml(page: number, pages: number, attr = 'data-next'): string {
  return pages > 1 ? `<button class="pill ghost nextBtn" ${attr}>次へ（${page + 1}/${pages}）</button>` : '';
}

/** 見せ方：フル（全ラリーを再生）／ハイライト（見せ場だけ再生し、ほかは得点と一言を流す） */
export type ShowMode = 'full' | 'highlight';
export const SHOW_MODES: ShowMode[] = ['full', 'highlight'];
export const SHOW_NAME: Record<ShowMode, string> = { full: 'フル', highlight: 'ハイライト' };
/** 前の版で残した見せ方（「結果のみ」はなくした）を、今の見せ方に直す */
export function toShowMode(v: string | null | undefined): ShowMode {
  return v === 'full' ? 'full' : v ? 'highlight' : 'full';
}
/** 再生の速さ（倍） */
export const SPEEDS = [1, 2, 4];

/** ハイライト：見せ場の決め方と、見せ場でないラリーの流し方 */
export const HIGHLIGHT = {
  /** 見せ場でないラリーは、得点と一言だけをこの間（ミリ秒）で流す（速さの倍率で短くなる） */
  pointMs: 700,
  /** セットの終盤：どちらかがこの点数以降（最終セットは finalFrom）で、点差が endgameGap 以内 */
  endgameFrom: 20,
  finalEndgameFrom: 10,
  endgameGap: 3,
  /** 長いラリー：ボールがネットを越えた回数がこれ以上 */
  longRallyCrossings: 6,
};
