// バランスの確認用：試合を通した数値をまとめて出す（男女別）。直す前と後を比べる時に使う。
//   npx tsx scripts/balance-check.ts [セット数（既定 300）]
// サイドアウト率・1ラリーの打数・攻撃の決定率（サーブレシーブから／切り返し／トスの種類ごと）・ブロック・
// 追いかけて追いついた割合・体勢（飛び込み・崩れたレシーブ）の回数など。実際に育てたチームで測る時は team-balance.ts
import { SetGame } from '../src/sim/match';
import { makeBench, makeTeam } from '../src/sim/sample';
import { balanceStats } from './balance-stats';

const SETS = Number(process.argv[2] || 300);
for (const g of ['male', 'female'] as const) {
  const st = balanceStats();
  for (let i = 1; i <= SETS; i++) {
    const set = new SetGame({
      gender: g, seed: i, serving: i % 2 ? 'A' : 'B',
      teams: { A: makeTeam(100 + i, 'A', g, 55), B: makeTeam(500 + i, 'B', g, 55) },
      bench: { A: makeBench(100 + i, 'A', g, 55), B: makeBench(500 + i, 'B', g, 55) },
    });
    while (!set.over) st.one(set.next().rec);
  }
  st.print(`${g === 'male' ? '男子' : '女子'}・${SETS}セット`);
}
