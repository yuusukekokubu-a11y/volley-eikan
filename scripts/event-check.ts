// 出来事の数の確認用：試合の中で、いろいろな出来事が100ラリーあたり何回起きているかを数える（男女別）。
//   npx tsx scripts/event-check.ts [セット数（既定 300）]
// 現実の試合の出来事の一覧と見比べて、計算に足りないものを探すために使う。
import { SetGame } from '../src/sim/match';
import { makeBench, makeTeam } from '../src/sim/sample';
import type { RallyEvent, RallyRecord } from '../src/sim/types';

type Act = Extract<RallyEvent, { type: 'action' }>;
const SETS = Number(process.argv[2] || 300);

for (const g of ['male', 'female'] as const) {
  const c: Record<string, number> = {};
  const inc = (k: string, n = 1) => { c[k] = (c[k] ?? 0) + n; };
  const one = (rec: RallyRecord) => {
    inc('rally');
    const team = (id: string) => rec.placements.find(p => p.playerId === id)!.team;
    // ブロックは触った数に入らないので、つながりを見る時は除く
    const acts = rec.events.filter((e): e is Act => e.type === 'action' && e.action !== 'toss');
    const touch = acts.filter(e => e.action !== 'block');
    const lastSeg = rec.ball[rec.ball.length - 1];
    if (rec.reason === 'serveFault') inc(lastSeg?.kind === 'drop' ? 'serveNet' : 'serveOut');
    if (rec.reason === 'attackError') inc(lastSeg?.kind === 'drop' ? 'atkNet' : 'atkOut');
    inc(`reason_${rec.reason}`);
    if (rec.reason === 'netTouch' || rec.reason === 'ballHandling') {
      // 反則した選手の最後のプレーで、どの場面かを分ける
      const last = rec.events.filter((e): e is Act => e.type === 'action' && e.playerId === rec.keyPlayerId).pop();
      const k = rec.reason === 'ballHandling' ? `handling_${last?.info?.handling}`
        : last?.action === 'block' ? 'net_block' : last?.action === 'set' ? 'net_set' : last?.action === 'dig' || last?.action === 'receive' ? 'net_dig' : 'net_attack';
      inc(k);
    }
    touch.forEach((e, i) => {
      const next = touch[i + 1];
      const same = next && team(next.playerId) === team(e.playerId);
      if (e.action === 'serve') inc('serve');
      if ((e.action === 'receive' || e.action === 'dig') && e.info?.offset !== 99 && !e.info?.chase && next && !same) inc('overpass');
      if (e.action === 'spike' || e.action === 'tip') {
        inc(e.action);
        if (e.info?.direct) {
          inc('direct');
          if (i === touch.length - 1 && rec.winner === team(e.playerId) && ['kill', 'tipKill', 'blockOut'].includes(rec.reason)) inc('directKill');
        }
        if (e.info?.overBlock) inc('overBlock');
        const nb = e.info?.blockers?.length ?? 0;
        inc(`blk${Math.min(nb, 3)}`);
        // ブロックに当たって自分のコートに戻った（リバウンド・ワンタッチで戻る・止められてフォロー）
        if (nb && next && same) inc(next.action === 'cover' ? 'coverAfterBlock' : 'backToOwn');
      }
      if (e.action === 'dump') {
        inc('dump');
        if (i === touch.length - 1 && rec.reason === 'tipKill' && rec.winner === team(e.playerId)) inc('dumpKill');
        if (rec.reason === 'blockKill' && i === touch.length - 1) inc('dumpBlocked');
      }
      if (e.action === 'freeball') {
        inc('freeball');
        // チャンスボールを受けた側が、次に攻撃まで組み立てたか
        const rest = touch.slice(i + 1);
        const firstAtk = rest.find(x => x.action === 'spike' || x.action === 'tip' || x.action === 'dump');
        const firstBack = rest.find(x => team(x.playerId) === team(e.playerId));
        if (firstAtk && team(firstAtk.playerId) !== team(e.playerId) && (!firstBack || firstAtk.t < firstBack.t)) inc('chanceAttack');
      }
      if (e.info?.chase) inc('chase');
      if (e.info?.netIn) {
        inc(e.action === 'serve' ? 'serveNetIn' : 'spikeNetIn');
        if (e.action === 'serve' && rec.reason === 'ace') inc('serveNetInAce');
        if (e.action !== 'serve' && rec.reason === 'kill' && rec.keyPlayerId === e.playerId && i === touch.length - 1) inc('spikeNetInKill');
      }
      if (e.info?.suck) inc('suck');
    });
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
  const per = (k: string) => (100 * (c[k] ?? 0) / R).toFixed(1).padStart(5);
  console.log(`== ${g === 'male' ? '男子' : '女子'}（${SETS}セット・${R}ラリー。数は100ラリーあたり）`);
  const rows: [string, string][] = [
    ['【足した出来事】タッチネット（合計）', 'reason_netTouch'], ['　ブロックの着地', 'net_block'], ['　ネット際で打った', 'net_attack'],
    ['　ネット際で崩れて拾った', 'net_dig'], ['　ネット際のトス', 'net_set'],
    ['サーブのネットイン', 'serveNetIn'], ['　そのままエース', 'serveNetInAce'], ['スパイクのネットイン', 'spikeNetIn'], ['　そのまま決まった', 'spikeNetInKill'],
    ['吸い込み', 'suck'], ['ダブルコンタクト', 'handling_double'], ['キャッチ', 'handling_catch'],
    ['【これまでの出来事】', '_'],
    ['サーブミス（ネット）', 'serveNet'], ['サーブミス（アウト）', 'serveOut'], ['サービスエース', 'reason_ace'],
    ['スパイクミス（ネット）', 'atkNet'], ['スパイクミス（アウト）', 'atkOut'],
    ['オーバーパス（1本目が相手コートへ）', 'overpass'], ['ダイレクト', 'direct'], ['ダイレクトで決まった', 'directKill'],
    ['ブロックの上を越えた', 'overBlock'], ['ブロックに当たって自分のコートへ戻った', 'backToOwn'],
    ['止められたボールをフォロー', 'coverAfterBlock'], ['ブロック得点', 'reason_blockKill'], ['ブロックアウト', 'reason_blockOut'],
    ['フェイント・軟打', 'tip'], ['フェイントで決まった（ツーを含む）', 'reason_tipKill'],
    ['ツーアタック', 'dump'], ['ツーで決まった', 'dumpKill'], ['ツーをブロックされた', 'dumpBlocked'],
    ['打てずにつなぎで返した（チャンスボール）', 'freeball'], ['チャンスボールから攻撃した', 'chanceAttack'],
    ['外へ飛んだボールを追いかけて触った', 'chase'], ['つなぎのミス', 'reason_receiveError'], ['返球が落ちた', 'reason_freeballDrop'],
  ];
  for (const [label, k] of rows) console.log(`${per(k)}  ${label}`);
  const sp = (c.spike ?? 0) + (c.tip ?? 0);
  console.log(`ブロック0枚 ${(100 * (c.blk0 ?? 0) / sp).toFixed(1)}%（スパイク・フェイント ${sp}本のうち）`);
}
