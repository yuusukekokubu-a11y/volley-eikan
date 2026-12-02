// 試合前に決めるもの（スタメン・並び・作戦）。前の試合の設定を引き継ぐ。
// 並びは選手の ID で持ち、試合のたびに登録した選手から作り直す。並びの選手が登録にいない時は自動で決め直す。

import type { Player, Role, TeamState, Tactics } from '../sim/types';
import { autoLineup } from './school';

/** 並び：[0]=ゾーン1（サーブ位置）… [5]=ゾーン6。役割は位置について動く */
export interface LineupPlan {
  slots: { id: string; role: Exclude<Role, 'L'> }[];
  libero: string | null;
}

export interface MatchPlan {
  lineup: LineupPlan | null;
  tactics: Tactics;
  /** 試合の見せ方と再生の速さ（次の試合にも引き継ぐ） */
  /** 前の版のセーブには 'result'（結果のみ）が残っていることがある。読む側（view/common.ts の toShowMode）でハイライトに直す */
  show?: 'full' | 'highlight' | 'result';
  speed?: number;
}

export const DEFAULT_TACTICS: Tactics = { attack: 'balance', block: 'spread', receive: 'back' };

export interface Lineup {
  team: TeamState;
  bench: Player[];
}

/** 登録した選手と並びから、試合のチームを作る（並びが使えなければ自動で決める） */
export function buildLineup(players: Player[], plan: LineupPlan | null, name: string, tactics: Tactics): Lineup {
  const byId = new Map(players.map(p => [p.id, p]));
  const usable = plan && plan.slots.length === 6 && plan.slots.every(s => byId.has(s.id)) && (!plan.libero || byId.has(plan.libero))
    && new Set([...plan.slots.map(s => s.id), ...(plan.libero ? [plan.libero] : [])]).size === plan.slots.length + (plan.libero ? 1 : 0);
  if (!usable) return autoLineup(players, name, tactics);
  const rotation = plan.slots.map(s => ({ role: s.role, player: byId.get(s.id)! }));
  const libero = plan.libero ? byId.get(plan.libero) : undefined;
  const used = new Set([...plan.slots.map(s => s.id), ...(plan.libero ? [plan.libero] : [])]);
  return { team: { name, rotation, libero, tactics }, bench: players.filter(p => !used.has(p.id)) };
}

export function planOf(team: TeamState): LineupPlan {
  return { slots: team.rotation.map(s => ({ id: s.player.id, role: s.role })), libero: team.libero?.id ?? null };
}

/** 並びの2か所を入れ替える（選手と役割がいっしょに動く） */
export function swapSlots(l: Lineup, i: number, j: number): Lineup {
  const r = [...l.team.rotation];
  [r[i], r[j]] = [r[j], r[i]];
  return { team: { ...l.team, rotation: r }, bench: l.bench };
}

/** 並び全体を1つ回す */
export function rotateLineup(l: Lineup): Lineup {
  const r = l.team.rotation;
  return { team: { ...l.team, rotation: [...r.slice(1), r[0]] }, bench: l.bench };
}

/** 先発の1人を控えと入れ替える（入る選手はその位置の役割を引き継ぐ） */
export function replaceStarter(l: Lineup, slot: number, benchId: string): Lineup {
  const incoming = l.bench.find(p => p.id === benchId);
  if (!incoming) throw new Error('控えにいない選手です');
  const out = l.team.rotation[slot].player;
  return {
    team: { ...l.team, rotation: l.team.rotation.map((s, i) => (i === slot ? { ...s, player: incoming } : s)) },
    bench: [...l.bench.filter(p => p.id !== benchId), out],
  };
}

/** リベロを控えと入れ替える（控えからリベロへ。benchId が null ならリベロなし） */
export function replaceLibero(l: Lineup, benchId: string | null): Lineup {
  const incoming = benchId ? l.bench.find(p => p.id === benchId) : undefined;
  if (benchId && !incoming) throw new Error('控えにいない選手です');
  const out = l.team.libero;
  return {
    team: { ...l.team, libero: incoming },
    bench: [...l.bench.filter(p => p.id !== benchId), ...(out ? [out] : [])],
  };
}
