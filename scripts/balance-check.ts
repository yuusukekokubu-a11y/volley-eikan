// バランスの確認用：試合を通した数値をまとめて出す（男女別）。直す前と後を比べる時に使う。
//   npx tsx scripts/balance-check.ts [セット数（既定 300）]
// サイドアウト率・1ラリーの打数・攻撃の決定率（サーブレシーブから／切り返し）・ブロック・トスの種類・
// 追いかけて追いついた割合・体勢（飛び込み・崩れたレシーブ）の回数など
import { JUMP_SET } from '../src/sim/constants';
import { SetGame } from '../src/sim/match';
import { makeBench, makeTeam } from '../src/sim/sample';
import type { RallyEvent, RallyRecord } from '../src/sim/types';

type Act = Extract<RallyEvent, { type: 'action' }>;
const ATK = new Set(['spike', 'tip', 'dump']);
const SETS = Number(process.argv[2] || 300);
const pct = (a: number, b: number) => `${(100 * a / Math.max(1, b)).toFixed(1)}%`;
const avg = (a: number, b: number) => (a / Math.max(1, b)).toFixed(2);

for (const g of ['male', 'female'] as const) {
  const c: Record<string, number> = {};
  const inc = (k: string, n = 1) => { c[k] = (c[k] ?? 0) + n; };
  const atk: Record<string, { n: number; kill: number; err: number; blk: number }> = {};
  const addAtk = (k: string, res: 'kill' | 'err' | 'blk' | null) => {
    const o = (atk[k] ??= { n: 0, kill: 0, err: 0, blk: 0 });
    o.n++;
    if (res) o[res]++;
  };
  const one = (rec: RallyRecord) => {
    inc('rally');
    const recv = rec.serving === 'A' ? 'B' : 'A';
    if (rec.winner === recv) inc('sideout');
    inc('touches', rec.touches);
    inc('sec', rec.duration);
    if (rec.reason === 'ace') inc('ace');
    if (rec.reason === 'serveFault') inc('serveFault');
    const team = (id: string) => rec.placements.find(p => p.playerId === id)!.team;
    const acts = rec.events.filter((e): e is Act => e.type === 'action');
    const atks = acts.filter(e => ATK.has(e.action));
    inc('attacks', atks.length);
    atks.forEach((e, k) => {
      const t = team(e.playerId);
      const before = acts.filter(x => x.t < e.t);
      const oppTouched = before.some(x => team(x.playerId) !== t && x.action !== 'serve' && x.action !== 'toss' && x.action !== 'block');
      const kind = t === recv && !oppTouched && k === atks.findIndex(x => team(x.playerId) === recv) ? 'サーブレシーブから' : '切り返し';
      const last = k === atks.length - 1;
      let res: 'kill' | 'err' | 'blk' | null = null;
      if (last && rec.winner === t && ['kill', 'tipKill', 'blockOut'].includes(rec.reason)) res = 'kill';
      else if (last && rec.reason === 'attackError' && rec.winner !== t) res = 'err';
      else if (last && rec.reason === 'blockKill' && rec.winner !== t) res = 'blk';
      addAtk('全体', res);
      addAtk(kind, res);
      {
        const ps = acts.filter(x => x.t < e.t && x.action === 'set').pop();
        const pass = ps && acts.filter(x => x.t < ps.t).pop();
        if (ps?.info?.jumpSet) addAtk('ジャンプトスから', res);
        else if (ps && !ps.info?.secondary && !ps.info?.underhand && pass && (pass.info?.offset ?? 99) <= JUMP_SET.maxOffset) addAtk('良い返球から・ジャンプトス以外', res);
      }
      if (e.action === 'spike' || e.action === 'tip') {
        const nb = e.info?.blockers?.length ?? 0;
        inc(`blockers${Math.min(nb, 3)}`);
        const prevSet = acts.filter(x => x.t < e.t && x.action === 'set').pop();
        if (prevSet?.info?.jumpSet) { inc(`jsBlockers${Math.min(nb, 3)}`); inc('jsSpikes'); }
        else if (prevSet && !prevSet.info?.secondary && !prevSet.info?.underhand) {
          // 比べる相手：ジャンプトスでない、良い返球（ずれ JUMP_SET.maxOffset 以下）からのセッターのトス
          const pass = acts.filter(x => x.t < prevSet.t).pop();
          if (pass && (pass.info?.offset ?? 99) <= JUMP_SET.maxOffset) { inc(`goodBlockers${Math.min(nb, 3)}`); inc('goodSpikes'); }
        }
        inc('spikes');
      }
    });
    for (const a of acts) {
      if (a.action === 'set') {
        inc('sets');
        if (a.info?.secondary) inc('secondary');
        if (a.info?.setType) inc(`type_${a.info.setType}`);
        if (a.info?.jumpSet) inc('jumpSet');
        if (!a.info?.secondary && !a.info?.underhand) inc('setterSets');
      }
      if (a.action === 'freeball') inc('freeball');
      if ((a.action === 'receive' || a.action === 'dig') && a.info?.offset === 99 && !a.info?.chase) inc('passFail');
      if (a.info?.chase) {
        inc('chase');
        // ブロックアウトを追いかけた（直前に触ったのがブロック）か、はじいたボールを追いかけたか
        const prev = acts.filter(x => x.t < a.t).pop();
        if (prev && !(prev.info?.offset === 99)) inc('chaseBlock');
      }
      if (a.action === 'dig') inc('digs');
    }
    if (rec.reason === 'blockOut') inc('blockOutPoint');
    for (const e of rec.events) if (e.type === 'posture') inc(`posture_${e.kind}`);
  };
  for (let i = 1; i <= SETS; i++) {
    const set = new SetGame({
      gender: g, seed: i, serving: i % 2 ? 'A' : 'B',
      teams: { A: makeTeam(100 + i, 'A', g, 55), B: makeTeam(500 + i, 'B', g, 55) },
      bench: { A: makeBench(100 + i, 'A', g, 55), B: makeBench(500 + i, 'B', g, 55) },
    });
    while (!set.over) one(set.next().rec);
  }
  const R = c.rally;
  console.log(`== ${g === 'male' ? '男子' : '女子'}（${SETS}セット・${R}ラリー）`);
  console.log(`サイドアウト率 ${pct(c.sideout, R)}　サービスエース ${pct(c.ace ?? 0, R)}　サーブミス ${pct(c.serveFault ?? 0, R)}`);
  console.log(`1ラリーの打数 ${avg(c.touches, R)}　攻撃の本数 ${avg(c.attacks, R)}　長さ ${avg(c.sec, R)}秒`);
  for (const [k, o] of Object.entries(atk)) {
    console.log(`攻撃（${k}）${o.n}本　決定率 ${pct(o.kill, o.n)}　ミス ${pct(o.err, o.n)}　被ブロック ${pct(o.blk, o.n)}　効果率 ${pct(o.kill - o.err - o.blk, o.n)}`);
  }
  console.log(`ブロックの枚数（スパイク・フェイント1本あたり）0枚 ${pct(c.blockers0 ?? 0, c.spikes)}　1枚 ${pct(c.blockers1 ?? 0, c.spikes)}　2枚 ${pct(c.blockers2 ?? 0, c.spikes)}　3枚 ${pct(c.blockers3 ?? 0, c.spikes)}`);
  const types = ['quick', 'timeDiff', 'fast', 'high', 'back', 'broad'].map(t => `${t} ${pct(c[`type_${t}`] ?? 0, c.sets)}`).join('　');
  console.log(`トス ${c.sets}本　二段トス ${pct(c.secondary ?? 0, c.sets)}　${types}`);
  if (c.jsSpikes) console.log(`ジャンプトス ${pct(c.jumpSet ?? 0, c.sets)}（セッターのトスの ${pct(c.jumpSet ?? 0, c.setterSets)}）　ジャンプトスからの攻撃のブロック 0枚 ${pct(c.jsBlockers0 ?? 0, c.jsSpikes)}　1枚 ${pct(c.jsBlockers1 ?? 0, c.jsSpikes)}　2枚 ${pct(c.jsBlockers2 ?? 0, c.jsSpikes)}　3枚 ${pct(c.jsBlockers3 ?? 0, c.jsSpikes)}`);
  if (c.goodSpikes) console.log(`（比べる相手：良い返球からの、ジャンプトスでないトスからの攻撃のブロック 0枚 ${pct(c.goodBlockers0 ?? 0, c.goodSpikes)}　1枚 ${pct(c.goodBlockers1 ?? 0, c.goodSpikes)}　2枚 ${pct(c.goodBlockers2 ?? 0, c.goodSpikes)}　3枚 ${pct(c.goodBlockers3 ?? 0, c.goodSpikes)}）`);
  console.log(`打てずに返した（つなぎ）${avg(c.freeball ?? 0, R)}本/ラリー　ディグ ${avg(c.digs ?? 0, R)}本/ラリー`);
  const chaseOpp = (c.passFail ?? 0) + (c.blockOutPoint ?? 0) + (c.chaseBlock ?? 0);
  console.log(`追いかけて追いついた ${pct(c.chase ?? 0, chaseOpp)}（${c.chase ?? 0}/${chaseOpp}。はじいたボール・ブロックアウト）`);
  console.log(`体勢：着地 ${avg(c.posture_land ?? 0, R)}回/ラリー　崩れたレシーブ ${avg(c.posture_lunge ?? 0, R)}　倒れた ${avg(c.posture_dive ?? 0, R)}`);
}
