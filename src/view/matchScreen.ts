// 試合の画面（3セットマッチ・5セットマッチ）。試合の計算（Match / SetGame）で1ラリーずつ進め、記録を3Dで再生する。
// ゲーム本体（index.html）の中の画面として使い（playEmbedded）、試合だけを確かめるページ（match.html）でも使う（startStandalone）。
// 画面の部品（#view・#hud・#controls・#stop）は、読み込む側のページに置く。
// 試合の前とセットの間に止まり、先発メンバーと並び・方針を変える仮の画面を出す。
// セットの中で止まる場面では、仮の停止画面（タイムアウト・選手交代・試合に戻る）を出す。
// 画面の見た目は第4段階（デザイン）で作り込む。

import { playerFace } from './faceIcon';
import { FATIGUE, MATCH } from '../sim/constants';
import { Match, type BestOf, type MatchOptions } from '../sim/game';
import { aceOf, MANAGER_MAX, MANAGER_SKILL_IDS, MANAGER_SKILLS } from '../sim/manager';
import { OWN, SetGame, type StopInfo } from '../sim/match';
import { makeBench, makeTeam } from '../sim/sample';
import { TRAITS } from '../sim/traits';
import type { AttackTactic, BlockTactic, Gender, Player, RallyRecord, ReceiveTactic, Role, Tactics, TeamId, TeamState } from '../sim/types';
import { HIGHLIGHT, PLAYBACK_RATE, TEAM_COLOR, rowsThatFit, SHOW_MODES, SHOW_NAME, SPEEDS, TACTIC_NAME, TACTIC_OPTS, toShowMode, type ShowMode } from './common';
import { isHighlight } from './highlight';
import type { VenueKind } from './venue';
import { Playback, pointText } from './playback';
import { bindRows, playerRowHtml, ROLE_SHORT, rowHeadHtml, showPlayerDetail, type RowContext } from './parts/player';
import { Render3D } from './render3d';
import type { MatchOutcome } from '../grow/matchplay';

const TEAM_NAME: Record<TeamId, string> = { A: '赤', B: '青' };
/** 見せ方の段階：フル（全ラリーを再生）／結果のみ（止まる場面まで一気に進む）。ハイライトは次の段階で */
/** 試作用：自チームの監督が持っている監督特能（試合前の画面で3つまで選ぶ。獲得・失効は育成の段階で） */
let managerSkills = ['geki', 'tatenaoshi', 'shoubukan'];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** 3D の描画（画面を初めて使う時に作る） */
let r3!: Render3D;
const params = new URLSearchParams(location.search);
/** 選手の詳細を重ねる入れ物（試合の画面の一番外） */
const root = () => (document.querySelector('.ms') as HTMLElement) ?? $('app');

let gender: Gender = params.get('gender') === 'female' ? 'female' : 'male';
let mode: ShowMode = toShowMode(params.get('mode'));
let bestOf: BestOf = params.get('sets') === '5' ? 5 : 3;
let speedIdx = 0;
/** ポーズの紙を開いている間は止める */
let playing = true;
/** ハイライトで、見せ場でないラリーを流している：この時刻まで待って次へ */
let quickUntil: number | null = null;
let matchSeed = Number(params.get('seed') || 1);
let match!: Match;
/** 今のセット（試合の前・セットの間は null） */
let game: SetGame | null = null;
let pb: Playback | null = null;
let t = 0;
let shownScore: Record<TeamId, number> = { A: 0, B: 0 };
/** 画面に見せているサーブ権（得点を見せる時に次のサーブ権へ） */
let shownServing: TeamId | null = null;
/** 画面に見せているコートの向き。最終セットの8点のコートチェンジは、そのラリーの再生が終わってから反映する */
let viewSwapped = false;
let stopAfter: StopInfo | null = null;
/**
 * 育成から開いた時：育成の試合前の画面で決めた設定（MatchOptions）で試合をし、終わったら結果を返す。
 * 試合の形・男女・監督特能は育成の設定のまま（変えられない）
 */
let embed = false;
let embedOptions: MatchOptions | null = null;
let onEmbedDone: ((o: MatchOutcome) => void) | null = null;
/** 第1セットの始まりのコート上の選手とリベロ（試合の経験の「スタメン」） */
let starters: string[] = [];
let stopped = false;
let counted = false;

function newMatch() {
  quickUntil = null;
  match = embedOptions ? new Match({ ...embedOptions, managerSkills }) : new Match({
    gender, bestOf, seed: matchSeed++, managerSkills,
    teams: { A: makeTeam(1, 'A', gender, 55), B: makeTeam(2, 'B', gender, 55) },
    bench: { A: makeBench(1, 'A', gender, 55), B: makeBench(2, 'B', gender, 55) },
  });
  r3.setGender(gender);
  const all: [Player, TeamId, boolean][] = (['A', 'B'] as TeamId[]).flatMap(t => [
    ...match.lineups[t].rotation.map(s => [s.player, t, false] as [Player, TeamId, boolean]),
    ...(match.lineups[t].libero ? [[match.lineups[t].libero!, t, true] as [Player, TeamId, boolean]] : []),
    ...match.bench[t].map(p => [p, t, false] as [Player, TeamId, boolean])]);
  r3.setLooks(all.map(([p]) => p));
  // 頭の上の札：名前（試合だけの確認では「赤4」など）と背番号、チームの色
  r3.setTagPlayers(all.map(([p, t, lib]) => ({ id: p.id, name: embed ? p.name : `${TEAM_NAME[t]}${p.number}`, number: p.number, color: TEAM_COLOR[t][lib ? 'libero' : 'main'] })));
  game = null;
  pb = null;
  r3.reset();
  shownScore = { A: 0, B: 0 };
  viewSwapped = match.swapped;
  $('msg').classList.remove('show');
  updateHud();
  openLineup();
}

/** 次のセットを始める */
function beginSet() {
  if (match.results.length === 0) {
    const a = match.lineups.A;
    starters = [...a.rotation.map(s => s.player.id), ...(a.libero ? [a.libero.id] : [])];
  }
  game = match.startSet();
  shownServing = game.serving;
  closePanel();
  shownScore = { A: 0, B: 0 };
  viewSwapped = match.swapped;
  pb = null;
  r3.reset();
  $('msg').classList.remove('show');
  updateHud();
  // セットの始まりの停止は、直前の「試合前・セット間」の画面と同じ役目なので出さない
  game.takePendingStop();
}

/** セットが終わった：試合の終わりか、セットの間へ */
function endSet() {
  match.finishSet();
  game = null;
  viewSwapped = match.swapped;
  updateHud();
  if (match.phase === 'over') openMatchOver();
  else openLineup();
}

/** 次のラリーへ。結果のみの時は、止まる場面かセットの終わりまで一気に進める */
function advance() {
  if (!game) return;
  if (game.over) { endSet(); return; }
  viewSwapped = match.swapped;
  const before = { ...game.score };
  shownServing = game.serving;
  const finalSet = game.target === 15;
  const { rec, stop } = game.next();
  // ハイライト：見せ場でないラリーは再生せず、得点と一言だけを流す
  if (mode === 'highlight' && !isHighlight(rec, before, finalSet, !!stop)) {
    shownScore = { ...game.score };
    shownServing = game.serving;
    viewSwapped = match.swapped;
    pb = null;
    collectNotices();
    showMessage(pointMessage(rec));
    updateHud();
    quickUntil = performance.now() + HIGHLIGHT.pointMs / SPEEDS[speedIdx];
    return;
  }
  shownScore = before;
  // 得点の後の動きの大きさ：セットを取った・試合が決まった時は大きめ
  const big = !game.over ? 0 : match.setsWon[game.winner!] + 1 >= match.setsToWin ? 2 : 1;
  pb = new Playback(rec, r3.rollBounds(), big);
  r3.setRally(rec);
  r3.reset();
  t = 0;
  counted = false;
  stopAfter = stop;
  collectNotices();
  $('msg').classList.remove('show');
  updateHud();
}

/** 直前のラリーの後に起きた出来事の一言（相手の交代・ピンチサーバー、ピンチサーバーが戻った） */
let lastNotices: string[] = [];
function collectNotices() {
  lastNotices = (game?.notices ?? []).map(n => `${teamName(n.team)}：${n.text}`);
}
function pointMessage(rec: RallyRecord): string {
  return [pointText(rec, x => teamName(x)), ...lastNotices].join('　／　');
}

function showMessage(text: string) {
  $('msg').textContent = text;
  $('msg').classList.add('show');
}

/** チームの呼び名：育成から開いた時は学校の名前、試合だけの確認では赤・青 */
function teamName(t: TeamId): string {
  return embed ? match.lineups[t].name : TEAM_NAME[t];
}

/** 作戦ボードの選手のマグネット（背番号の丸いマグネットと、手書きの名前・ポジション） */
function magnetHtml(p: Player | undefined, role: string, o: { attrs?: string; cls?: string; tired?: boolean; tag?: 'button' | 'div' } = {}): string {
  const tag = o.tag ?? 'div';
  const face = p ? playerFace(p, gender, OWN, role === 'L' ? 'L' : undefined) : '';
  return `<${tag} class="bm ${o.cls ?? ''} ${p ? '' : 'empty'} ${face ? 'hasFace' : ''}" ${o.attrs ?? ''}><span class="dot">${face ? `<img src="${face}" alt="">` : ''}<b class="num">${p ? p.number : '－'}</b></span>
    <span class="nm">${p ? (embed ? p.name : `${p.number}番`) : ''}</span><span class="rl">${role}${o.tired ? '<b class="tired">疲</b>' : ''}</span></${tag}>`;
}

/** 作戦ボードのコート（上がネット。前衛はゾーン4・3・2、後衛はゾーン5・6・1） */
function courtHtml(cell: (i: number) => string): string {
  return `<div class="bcourt"><div class="netline"></div><div class="crow">${[3, 2, 1].map(cell).join('')}</div><div class="atk"></div><div class="crow">${[4, 5, 0].map(cell).join('')}</div></div>`;
}

/** ボードの見出し：得点・止まった理由・セット */
function headHtml(main: string, sub: string, side = ''): string {
  return `<span class="hs">${main}</span><span class="hr">${sub}</span><span class="grow1"></span><span class="hside">${side}</span>`;
}

/** セットの数（見出し） */
function setScoreHtml(): string {
  return `${teamName('A')} <small>セット</small> <b>${match.setsWon.A}-${match.setsWon.B}</b> ${teamName('B')}`;
}

function scoreHtml(a: number, b: number): string {
  return `${teamName('A')} <b>${a}</b> - <b>${b}</b> ${teamName('B')}`;
}

/** 試合中の表示：得点・チーム名・サーブ権、下の段に第何セット・セットの数・タイムアウトの残り（両チーム） */
function updateHud() {
  $('sa').textContent = String(shownScore.A);
  $('sb').textContent = String(shownScore.B);
  $('nameA').textContent = teamName('A');
  $('nameB').textContent = teamName('B');
  $('svA').classList.toggle('on', !!game && shownServing === 'A');
  $('svB').classList.toggle('on', !!game && shownServing === 'B');
  const setPart = game ? `第${game.setNumber}セット` : match.phase === 'over' ? '試合終了' : '';
  $('setInfo').textContent = `${setPart}　セット ${match.setsWon.A}-${match.setsWon.B}`;
  const dots = (n: number) => '●'.repeat(n) + '○'.repeat(Math.max(0, MATCH.timeouts - n));
  // タイムアウトの残り（両チーム。チームの色の丸）
  // 体育館の得点板（左に見えているチームを左に）
  const L: TeamId = viewSwapped ? 'B' : 'A', R: TeamId = viewSwapped ? 'A' : 'B';
  r3.setScore(shownScore[L], shownScore[R], match.setsWon[L], match.setsWon[R]);
  $('toInfo').innerHTML = game ? `タイムアウト <span class="toA">${dots(game.timeoutsLeft.A)}</span> <span class="toB">${dots(game.timeoutsLeft.B)}</span>` : '';
}

// ---------------- 共通 ----------------

const ROLE_NAME: Record<Role, string> = { S: 'セッター', OH: 'アウトサイド', MB: 'ミドル', OP: 'オポジット', L: 'リベロ' };

function openPanel() {
  stopped = true;
  $('stop').classList.remove('hidden');
}

function closePanel() {
  stopped = false;
  $('stop').classList.add('hidden');
}

function bestRole(p: Player): Role {
  return (Object.entries(p.aptitude) as [Role, number][]).sort((a, b) => b[1] - a[1])[0][0];
}

function tiredHtml(p: Player, fatigue: Record<string, number>): string {
  const f = fatigue[p.id] ?? 0;
  return f >= FATIGUE.tiredNote ? '<span class="tired">足が止まってきた</span>' : '';
}

/** 右側の一覧のタブ（セット間・試合前は「選手／作戦」）とページ（0はコートの6人とリベロ、1から控え） */
let rTab: 'players' | 'tactics' = 'players';
let rPage = 0;

/**
 * 自チームの一覧（共通部品の行）。スクロールしないように、1ページ目はコートの6人とリベロ、「次へ」で控えを入る数ずつ。
 * 行を押すと詳細を真ん中に出す
 */
function rosterParts(team: TeamState, bench: Player[], fatigue: Record<string, number>, mode: 'pregame' | 'stop', selBench = false): { html: string; find: (id: string) => [Player, RowContext] | undefined; pages: number } {
  const per = rowsThatFit($('stopRight'));
  const sorted = [...bench].sort((a, b) => a.number - b.number);
  const pages = 1 + Math.ceil(sorted.length / per);
  rPage %= pages;
  const items: [Player, RowContext][] = rPage === 0 ? [
    ...team.rotation.map(sl => [sl.player, { mode, role: sl.role, where: 'コート', face: playerFace(sl.player, gender, OWN) }] as [Player, RowContext]),
    ...(team.libero ? [[team.libero, { mode, role: 'L' as Role, where: 'リベロ', face: playerFace(team.libero, gender, OWN, 'L') }] as [Player, RowContext]] : []),
  ] : sorted.slice((rPage - 1) * per, rPage * per).map(p => [p, { mode, where: '控え', selected: selBench, face: playerFace(p, gender, OWN) }] as [Player, RowContext]);
  for (const [p, ctx] of items) if ((fatigue[p.id] ?? 0) >= FATIGUE.tiredNote) ctx.tired = '足が止まってきた';
  return {
    html: `<div class="plist">${rowHeadHtml(mode)}${items.map(([p, ctx]) => playerRowHtml(p, ctx)).join('')}</div>`,
    find: id => items.find(([p]) => p.id === id),
    pages,
  };
}

/** 一覧を入れて、行を押すと詳細を出すようにする */
function mountRoster(el: HTMLElement, r: ReturnType<typeof rosterParts>, extra = '') {
  el.insertAdjacentHTML('beforeend', r.html + extra);
  bindRows(el, id => { const it = r.find(id); if (it) showPlayerDetail(root(), it[0], it[1]); });
}

/** 「次へ」のボタン（一覧が2ページ以上の時） */
function nextButton(pages: number, redraw: () => void): HTMLButtonElement[] {
  if (pages <= 1) return [];
  return [btn(`次へ（${rPage + 1}/${pages}）`, () => { rPage = (rPage + 1) % pages; redraw(); }, false, 'sub next')];
}

/** 見出しの右のタブ */
function tabsHtml(list: [string, string][], cur: string): string {
  return `<span class="btabs">${list.map(([k, n]) => `<button class="btab ${k === cur ? 'on' : ''}" data-rtab="${k}">${n}</button>`).join('')}</span>`;
}

function btn(label: string, on: () => void, disabled = false, cls = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.textContent = label;
  b.disabled = disabled;
  if (cls) b.className = cls;
  b.onclick = on;
  return b;
}

function setButtons(list: [string, () => void][]) {
  const box = $('stopButtons');
  box.innerHTML = '';
  for (const [label, on] of list) box.appendChild(btn(label, on));
}

function modeButton(redraw: () => void): HTMLButtonElement {
  return btn(`見せ方：${SHOW_NAME[mode]}`, () => { toggleMode(); savePrefs(); redraw(); }, false, 'sub');
}

/** 各セットの得点 */
function resultsHtml(): string {
  if (!match.results.length) return '';
  return match.results.map((r, i) =>
    `<div class="setline">第${i + 1}セット　<b>${r.A} - ${r.B}</b>　<small>${teamName(r.winner)}</small></div>`).join('');
}


/** 方針（作戦3項目）のボタン。押すと on(key, value) */
function tacticsHtml(cur: Tactics): string {
  return TACTIC_OPTS.map(o =>
    `<div class="trow"><span class="label">${o.label}</span><span class="picklist">${o.items.map(([v, n]) =>
      `<button class="pick ${cur[o.key] === v ? 'on' : ''}" data-k="${o.key}" data-v="${v}">${n}</button>`).join('')}</span></div>`).join('');
}

function bindTactics(root: HTMLElement, on: (k: keyof Tactics, v: string) => void) {
  for (const b of Array.from(root.querySelectorAll<HTMLButtonElement>('button[data-k]'))) {
    b.onclick = () => on(b.getAttribute('data-k') as keyof Tactics, b.getAttribute('data-v')!);
  }
}

function toTactics(cur: Tactics): Tactics {
  return { attack: cur.attack as AttackTactic, block: cur.block as BlockTactic, receive: cur.receive as ReceiveTactic };
}

// ---------------- 試合の前・セットの間（先発と並び・方針） ----------------

/** 選んでいるもの：並びの位置（0〜5＝ゾーン1〜6）、リベロ、控えの選手 */
type Pick = { kind: 'slot'; i: number } | { kind: 'libero' } | { kind: 'bench'; id: string } | null;
let pick: Pick = null;

function openLineup() {
  pick = null;
  rPage = 0;
  rTab = 'players';
  openPanel();
  renderLineup();
}


/** データ分析（監督特能）：相手の方針・エース・主な選手の緑（行動の傾向）を見せる */
function scoutingHtml(): string {
  if (!managerSkills.includes('dataBunseki')) return '';
  const opp = match.lineups.B;
  const ace = aceOf(opp);
  const players = [...opp.rotation.map(s => s.player), ...(opp.libero ? [opp.libero] : [])];
  const styles = players.flatMap(p => {
    const names = p.traits.map(id => TRAITS[id]).filter(d => d?.kind === 'style').map(d => d!.name);
    return names.length ? [`${p.number}番 ${names.join('・')}`] : [];
  });
  const t = opp.tactics;
  return `<div class="card scout"><b>相手の傾向（データ分析）</b><br>
    方針：攻撃 ${TACTIC_NAME[t.attack]}・ブロック ${TACTIC_NAME[t.block]}・レシーブ ${TACTIC_NAME[t.receive]}<br>
    エース：${ace ? `${ace.number}番` : '－'}<br>
    選手の傾向：${styles.join('／') || '目立った傾向なし'}</div>`;
}

function renderLineup() {
  const team = match.lineups[OWN];
  const pre = match.phase === 'pregame';
  const r = team.rotation;
  const sel = (p: Pick) => JSON.stringify(p) === JSON.stringify(pick) ? 'on' : '';
  const zone = (i: number) => magnetHtml(r[i].player, ROLE_SHORT[r[i].role], { tag: 'button', attrs: `data-slot="${i}"`, cls: sel({ kind: 'slot', i }), tired: !!tiredHtml(r[i].player, match.fatigue) });
  const lib = team.libero;
  const next = match.results.length + 1;
  const tabs = tabsHtml([['players', '選手'], ['tactics', '作戦']], rTab);
  $('stopHead').innerHTML = pre
    ? headHtml('試合前', `${bestOf}セットマッチ`, tabs)
    : headHtml(setScoreHtml(), `次は第${next}セット${match.nextIsFinal ? '（最終セット）' : ''}`, tabs);
  const pickBest = pre && !embed
    ? `<span class="picklist">${([3, 5] as BestOf[]).map(n => `<button class="pick ${bestOf === n ? 'on' : ''}" data-best="${n}">${n}セット</button>`).join('')}</span>`
    : '';
  $('stopLeft').innerHTML = `${courtHtml(zone)}
    <div class="librow">${magnetHtml(lib, 'L', { tag: 'button', attrs: 'data-lib="1"', cls: `lib ${sel({ kind: 'libero' })}` })}<span class="grow1"></span>
      <button class="pick" data-rot="1">並びを回す</button></div>
    ${pre ? '' : `<div class="results">${match.results.map((x, i) => `第${i + 1}セット <b>${x.A}-${x.B}</b>`).join('　')}</div>`}${pickBest}`;
  let pages = 1;
  if (rTab === 'tactics') {
    const skillRow = pre && !embed
      ? `<div class="brow"><span class="label">監督特能</span><span class="picklist">${MANAGER_SKILL_IDS.map(id =>
        `<button class="pick ${managerSkills.includes(id) ? 'on' : ''}" data-ms="${id}">${MANAGER_SKILLS[id].name}</button>`).join('')}</span></div>`
      : '';
    $('stopRight').innerHTML = `${tacticsHtml(team.tactics)}${skillRow}${scoutingHtml()}`;
  } else {
    // 選手：マグネットを選んでいる時は、控えの行が光り、押すと入れ替え。選んでいない時は詳細
    $('stopRight').innerHTML = '';
    const parts = rosterParts(team, match.bench[OWN], match.fatigue, 'pregame', !!pick);
    pages = parts.pages;
    const benchIds = new Set(match.bench[OWN].map(p => p.id));
    $('stopRight').insertAdjacentHTML('beforeend', parts.html);
    bindRows($('stopRight'), id => {
      if (pick && benchIds.has(id)) { tapLineup({ kind: 'bench', id }); return; }
      const it = parts.find(id);
      if (it) showPlayerDetail(root(), it[0], it[1]);
    });
  }
  for (const b of Array.from($('stopHead').querySelectorAll<HTMLButtonElement>('button[data-rtab]'))) {
    b.onclick = () => { rTab = b.getAttribute('data-rtab') as typeof rTab; rPage = 0; renderLineup(); };
  }

  // 試合の形（試合前だけ）。並びを保ったまま作り直す
  for (const b of Array.from($('stopLeft').querySelectorAll<HTMLButtonElement>('button[data-best]'))) {
    b.onclick = () => {
      bestOf = Number(b.getAttribute('data-best')) as BestOf;
      match = new Match({
        gender, bestOf, seed: matchSeed++, managerSkills,
        teams: { ...match.lineups }, bench: { ...match.bench },
      });
      updateHud();
      renderLineup();
    };
  }
  for (const b of Array.from($('stopLeft').querySelectorAll<HTMLButtonElement>('button[data-slot]'))) {
    b.onclick = () => tapLineup({ kind: 'slot', i: Number(b.getAttribute('data-slot')) });
  }
  ($('stopLeft').querySelector('button[data-lib]') as HTMLButtonElement).onclick = () => tapLineup({ kind: 'libero' });
  ($('stopLeft').querySelector('button[data-rot]') as HTMLButtonElement).onclick = () => {
    match.rotateLineup();
    pick = null;
    renderLineup();
  };
  bindTactics($('stopRight'), (k, v) => {
    match.setTactics(toTactics({ ...match.lineups[OWN].tactics, [k]: v }));
    renderLineup();
  });
  // 監督特能（試作用）：押すと持つ／外す。3つまで
  for (const b of Array.from($('stopRight').querySelectorAll<HTMLButtonElement>('button[data-ms]'))) {
    b.onclick = () => {
      const id = b.getAttribute('data-ms')!;
      if (managerSkills.includes(id)) managerSkills = managerSkills.filter(x => x !== id);
      else if (managerSkills.length < MANAGER_MAX) managerSkills = [...managerSkills, id];
      match.setManagerSkills(managerSkills);
      renderLineup();
    };
  }

  const box = $('stopButtons');
  box.innerHTML = '';
  box.append(
    modeButton(renderLineup),
    ...nextButton(pages, renderLineup),
    btn(pre ? '試合開始' : `第${next}セットへ`, beginSet, false, 'go'),
  );
}

/** 並びの編集：1つ目を選び、2つ目で入れ替える */
function tapLineup(p: Exclude<Pick, null>) {
  const a = pick;
  if (!a || JSON.stringify(a) === JSON.stringify(p)) {
    pick = a ? null : p;
    // コートのマグネットかリベロを選んだら、入れられる控えのページを開く
    if (pick && pick.kind !== 'bench' && match.bench[OWN].length) { rTab = 'players'; if (rPage === 0) rPage = 1; }
    renderLineup();
    return;
  }
  const benchOf = a.kind === 'bench' ? a : p.kind === 'bench' ? p : null;
  const other = benchOf === a ? p : a;
  if (a.kind === 'slot' && p.kind === 'slot') match.swapSlots(a.i, p.i);
  else if (benchOf && other.kind === 'slot') match.replaceStarter(other.i, benchOf.id);
  else if (benchOf && other.kind === 'libero') match.replaceLibero(benchOf.id);
  else { pick = p; renderLineup(); return; } // 組み合わせにならない時は選び直し
  pick = null;
  renderLineup();
}

function openMatchOver() {
  openPanel();
  const w = match.winner!;
  $('stopHead').innerHTML = headHtml(setScoreHtml(), `試合終了　${teamName(w)}の勝ち`);
  $('stopLeft').innerHTML = `<div class="results big">${resultsHtml()}</div>`;
  $('stopRight').innerHTML = '';
  const box = $('stopButtons');
  box.innerHTML = '';
  if (embed) {
    // 育成へ戻る：結果を親へ返す
    box.append(btn('育成に戻る', () => {
      const done = onEmbedDone;
      onEmbedDone = null;
      closePanel();
      game = null;
      pb = null;
      done?.({ win: match.winner === 'A', sets: match.results.map(r => ({ own: r.A, opp: r.B })), lines: match.lines, starters });
    }, false, 'go'), modeButton(openMatchOver));
    return;
  }
  box.append(btn('新しい試合', newMatch, false, 'go'), modeButton(openMatchOver));
}

// ---------------- セットの中の停止画面（仮） ----------------

let currentStop: StopInfo | null = null;

function openStop(stop: StopInfo) {
  currentStop = stop;
  rPage = 0;
  openPanel();
  renderStopMain();
}

function closeStop() {
  currentStop = null;
  closePanel();
  advance();
}

function renderStopMain() {
  const g = game!;
  const s = currentStop!;
  $('stopHead').innerHTML = headHtml(scoreHtml(g.score.A, g.score.B), s.label, tabsHtml([['players', '選手']], 'players'));
  const t = g.teams[OWN];
  const dots = (n: number) => '<i class="on"></i>'.repeat(n) + '<i></i>'.repeat(Math.max(0, MATCH.timeouts - n));
  $('stopLeft').innerHTML = `
    ${courtHtml(i => magnetHtml(t.rotation[i].player, ROLE_SHORT[t.rotation[i].role], { tired: (g.fatigue[t.rotation[i].player.id] ?? 0) >= FATIGUE.tiredNote }))}
    <div class="binfo"><span>第${g.setNumber}セット　セット ${match.setsWon.A}-${match.setsWon.B}</span></div>
    <div class="binfo"><span>タイムアウト <span class="tod">${dots(g.timeoutsLeft.A)}</span></span><span>交代 ${g.subsUsed.A}/6</span>
      ${t.libero ? `<span>リベロ ${t.libero.number}</span>` : ''}</div>
    ${buffsHtml(g)}${lastNotices.length ? `<div class="hint">${lastNotices.join('<br>')}</div>` : ''}`;
  const team = g.teams[OWN];
  $('stopRight').innerHTML = '';
  const parts = rosterParts(team, g.bench[OWN], g.fatigue, 'stop');
  mountRoster($('stopRight'), parts);
  const box = $('stopButtons');
  box.innerHTML = '';
  box.append(
    btn(`タイムアウト（残り${g.timeoutsLeft[OWN]}）`, chooseSkill, !g.canTimeout()),
    btn('選手交代', chooseOut, g.validSubs().length === 0),
    ...(g.canInstinct() ? [btn('勝負勘', chooseInstinct)] : []),
    modeButton(renderStopMain),
    ...nextButton(parts.pages, renderStopMain),
    btn('試合に戻る', closeStop, false, 'go'),
  );
}

/** いま効いている監督特能（タイムアウトの効果は残りラリー数、エース対策は相手） */
function buffsHtml(g: SetGame): string {
  if (!g.buffs.length) return '';
  const list = g.buffs.map(b => {
    // かかっている側：自分たちへの上乗せは使った側、相手へのものは使われた側
    const user = MANAGER_SKILLS[Object.keys(MANAGER_SKILLS).find(id => MANAGER_SKILLS[id].name === b.name) ?? '']?.opp ? (b.team === 'A' ? 'B' : 'A') : b.team;
    const target = b.targetId ? `→${teamName(b.team)}${[...g.teams[b.team].rotation.map(s => s.player)].find(p => p.id === b.targetId)?.number ?? ''}番` : '';
    return `${teamName(user as TeamId)}の${b.name}${target}`;
  });
  return `<div class="hint">効いている：${list.join('・')}</div>`;
}

/** 勝負勘：次の1ラリーだけ方針を変える（1試合1回。タイムアウトの回数は使わない） */
function chooseInstinct() {
  const cur: Tactics = { ...game!.teams[OWN].tactics };
  const draw = () => {
    $('stopRight').innerHTML = '<div class="hint">勝負勘</div>' + tacticsHtml(cur);
    bindTactics($('stopRight'), (k, v) => {
      (cur as unknown as Record<string, string>)[k] = v;
      draw();
    });
  };
  draw();
  setButtons([
    ['決定', () => { game!.instinct(toTactics(cur)); renderStopMain(); }],
    ['やめる', renderStopMain],
  ]);
}

/** タイムアウト：監督特能を1つ選ぶ → 方針を変える */
function chooseSkill() {
  $('stopRight').innerHTML = `<div class="hint">監督特能</div><div class="picklist" id="skills"></div>`;
  for (const s of game!.timeoutChoices()) {
    const b = document.createElement('button');
    b.className = 'pick';
    const ace = s.oppAceOnly ? aceOf(game!.teams.B) : undefined;
    b.innerHTML = `${s.name}${ace ? `<br><small>青${ace.number}番</small>` : ''}`;
    b.onclick = () => chooseTactics(s.id);
    $('skills').appendChild(b);
  }
  setButtons([['やめる', renderStopMain]]);
}

function chooseTactics(skillId: string) {
  const cur: Tactics = { ...game!.teams[OWN].tactics };
  const draw = () => {
    $('stopRight').innerHTML = '<div class="hint">方針</div>' + tacticsHtml(cur);
    bindTactics($('stopRight'), (k, v) => {
      (cur as unknown as Record<string, string>)[k] = v;
      draw();
    });
  };
  draw();
  setButtons([
    ['決定', () => {
      game!.timeout(skillId, toTactics(cur));
      updateHud();
      renderStopMain();
    }],
    ['やめる', renderStopMain],
  ]);
}

/** 選手交代：下がる選手 → 入る選手（できない組み合わせは出さない） */
function chooseOut() {
  const g = game!;
  const outs = [...new Set(g.validSubs().map(s => s.outId))];
  const team = g.teams[OWN];
  $('stopRight').innerHTML = '<div class="hint">下がる選手</div><div class="picklist" id="outs"></div>';
  for (const id of outs) {
    const sl = team.rotation.find(s => s.player.id === id)!;
    const b = document.createElement('button');
    b.className = 'pick';
    b.textContent = `${sl.player.number} ${ROLE_NAME[sl.role]}`;
    b.onclick = () => chooseIn(id);
    $('outs').appendChild(b);
  }
  setButtons([['やめる', renderStopMain]]);
}

function chooseIn(outId: string) {
  const g = game!;
  const ins = g.validSubs().filter(s => s.outId === outId).map(s => s.inId);
  const pinch = new Set(g.validPinch().filter(s => s.outId === outId).map(s => s.inId));
  $('stopRight').innerHTML = `<div class="hint">入る選手</div><div class="picklist" id="ins"></div>
    ${pinch.size ? '<div class="hint">ピンチサーバー</div><div class="picklist" id="pins"></div>' : ''}`;
  for (const id of ins) {
    const p = g.bench[OWN].find(x => x.id === id)!;
    const b = document.createElement('button');
    b.className = 'pick';
    b.textContent = `${p.number} ${ROLE_NAME[bestRole(p)]}`;
    b.onclick = () => { g.substitute(outId, id); renderStopMain(); };
    $('ins').appendChild(b);
    if (pinch.has(id)) {
      const pb2 = document.createElement('button');
      pb2.className = 'pick';
      pb2.textContent = `${p.number}（サーブの間だけ）`;
      pb2.onclick = () => { g.pinchServe(outId, id); renderStopMain(); };
      $('pins').appendChild(pb2);
    }
  }
  setButtons([['戻る', chooseOut], ['やめる', renderStopMain]]);
}

// ---------------- 再生 ----------------

function layout() {
  r3.resize(window.innerWidth, window.innerHeight);
}

let last = performance.now();
/** 1秒あたりの描画の回数（確認用） */
let fpsNow = 0, fpsFrames = 0, fpsT0 = performance.now(), slowSeconds = 0;
/** これより少ない描画の回数（1秒あたり）が、この秒数続いたら軽い描き方にする */
const FPS_FLOOR = { fps: 40, seconds: 3 };
/** ラリーが終わってから次のラリーまでの間（秒。ボールが弾んで転がるのを見せる） */
const AFTER_RALLY_S = 1.5;
function tick(now: number) {
  fpsFrames++;
  if (now - fpsT0 >= 1000) {
    fpsNow = fpsFrames * 1000 / (now - fpsT0); fpsFrames = 0; fpsT0 = now;
    // ラリーを再生している間、1秒あたりの描画の回数が続けて落ちたら、軽い描き方に切り替える（スマホで重くならないように）
    slowSeconds = pb && playing && !stopped && fpsNow < FPS_FLOOR.fps ? slowSeconds + 1 : 0;
    // 確認用：?quality=high なら切り替えない（画面写真を撮る時など）
    if (slowSeconds >= FPS_FLOOR.seconds && params.get('quality') !== 'high') r3.setLowQuality();
  }
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  r3.setSwapped(viewSwapped);
  if (pb && game) {
    if (playing && !stopped) t += dt * SPEEDS[speedIdx] * PLAYBACK_RATE;
    // ラリーの後も、ボールが転がり、選手が喜ぶ・悔しがるのを見せる
    const fr = pb.frame(Math.min(t, pb.duration + AFTER_RALLY_S));
    if (fr.point && !counted) {
      counted = true;
      shownScore = { ...game.score };
      shownServing = game.serving;
      showMessage(pointMessage(pb.rec));
      updateHud();
    }
    r3.draw(fr);
    // ラリーの後、ボールが弾んで転がるのを少し見せてから次へ
    if (!stopped && t > pb.duration + AFTER_RALLY_S) {
      if (stopAfter) {
        const s = stopAfter;
        stopAfter = null;
        viewSwapped = match.swapped; // 最終セットの8点のコートチェンジは、ここで見せる
        openStop(s);
      } else advance();
    }
  } else if (!stopped && game) {
    // ハイライトで流している間は、決めた時間だけ待つ（ポーズ中は待ったまま）
    if (quickUntil === null) advance();
    else if (playing && now >= quickUntil) { quickUntil = null; advance(); }
    else if (!playing) quickUntil = Math.max(quickUntil, now + 50);
  }
  requestAnimationFrame(tick);
}

/** 画面の部品にボタンの動きをつけ、3D の描画を作る（1回だけ） */
let inited = false;
function init() {
  if (inited) return;
  inited = true;
  r3 = new Render3D($('view').querySelector('canvas')!, 'male');
  // 確認用（開発中だけ）：描画の回数と、1秒あたりの描画の回数を見る
  if (import.meta.env.DEV) (window as unknown as { __r3: unknown }).__r3 = { stats: () => r3.stats(), fps: () => fpsNow };
  $('btnPause').onclick = openPause;
  window.addEventListener('resize', layout);
  layout();
  requestAnimationFrame(tick);
}

/** 見せ方を次の段階へ（フル → ハイライト → 結果のみ） */
function toggleMode() {
  const order = SHOW_MODES;
  mode = order[(order.indexOf(mode) + 1) % order.length];
  updateHud();
}

/**
 * ポーズの紙：試合を止めて「試合に戻る」「速さ」「見せ方」を選ぶ。采配（交代・タイムアウト・方針）はここではできない。
 * 試合だけを確かめるページでは、男女の切り替えもここに置く
 */
function openPause() {
  if (stopped) return;
  playing = false;
  const draw = () => {
    const seg = (key: string, list: [string, string][], cur: string) =>
      `<div class="prow2"><span class="pl">${key === 'speed' ? '速さ' : key === 'mode' ? '見せ方' : key === 'venue' ? '会場' : '男女'}</span>${list.map(([v, n]) =>
        `<button class="pp ${v === cur ? 'on' : ''}" data-${key}="${v}">${n}</button>`).join('')}</div>`;
    $('pauseBox').innerHTML = `<div class="pcourt">${pauseCourtHtml()}</div><div class="pside"><div class="ph">ポーズ</div>
      ${seg('speed', SPEEDS.map((v, i) => [String(i), `${v}倍`] as [string, string]), String(speedIdx))}
      ${seg('mode', SHOW_MODES.map(m => [m, SHOW_NAME[m]] as [string, string]), mode)}
      ${embed ? '' : seg('gender', [['male', '男子'], ['female', '女子']], gender)}
      ${embed ? '' : seg('venue', [['school', '自校の体育館'], ['arena', '大会の会場']], venueKind)}
      <div class="pbtns"><button id="pauseBack" class="pp go">試合に戻る</button></div></div>`;
    // コートの図のマグネットを押すと、選手の詳細（采配はできない）
    for (const b of Array.from($('pauseBox').querySelectorAll<HTMLButtonElement>('button[data-pid]'))) {
      b.onclick = () => {
        const id = b.dataset.pid!;
        const t = b.dataset.team as TeamId;
        const p = [...curTeam(t).rotation.map(x => x.player), ...(curTeam(t).libero ? [curTeam(t).libero!] : [])].find(x => x.id === id);
        if (p) showPlayerDetail(root(), p, { mode: t === OWN ? 'stop' : 'opponent', face: playerFace(p, gender, t, curTeam(t).libero?.id === id ? 'L' : undefined) });
      };
    }
    for (const b of Array.from($('pauseBox').querySelectorAll<HTMLButtonElement>('button[data-speed]'))) b.onclick = () => { speedIdx = Number(b.dataset.speed); savePrefs(); draw(); };
    for (const b of Array.from($('pauseBox').querySelectorAll<HTMLButtonElement>('button[data-mode]'))) b.onclick = () => { mode = b.dataset.mode as ShowMode; savePrefs(); draw(); };
    for (const b of Array.from($('pauseBox').querySelectorAll<HTMLButtonElement>('button[data-venue]'))) {
      b.onclick = () => { venueKind = b.dataset.venue as VenueKind; r3.setVenue(venueKind); updateHud(); draw(); };
    }
    for (const b of Array.from($('pauseBox').querySelectorAll<HTMLButtonElement>('button[data-gender]'))) {
      b.onclick = () => {
        if (b.dataset.gender === gender) return;
        gender = b.dataset.gender as Gender;
        $('pause').classList.add('hidden');
        playing = true;
        newMatch();
      };
    }
    ($('pauseBack') as HTMLButtonElement).onclick = () => { $('pause').classList.add('hidden'); playing = true; };
  };
  draw();
  $('pause').classList.remove('hidden');
}

/** 試合だけを確かめるページで見る会場 */
let venueKind: VenueKind = 'school';

/** 今のチームの並び（セットの途中はコートの上の並び） */
function curTeam(t: TeamId): TeamState {
  return game ? game.teams[t] : match.lineups[t];
}

/**
 * ポーズの紙のコートの図：両チームの今コートにいる選手を、顔のマグネットで並べる（画面と同じ左右の向き）。
 * 前衛はネットの近く。左のチームは上がゾーン4、右のチームは上がゾーン2
 */
function pauseCourtHtml(): string {
  const left: TeamId = viewSwapped ? 'B' : 'A';
  const side = (t: TeamId, onLeft: boolean) => {
    const team = curTeam(t);
    const r = team.rotation;
    const mag = (p: Player | undefined, lib = false) => {
      if (!p) return '<span class="pm empty"></span>';
      const face = playerFace(p, gender, t, lib ? 'L' : undefined);
      const col = TEAM_COLOR[t][lib ? 'libero' : 'main'];
      return `<button class="pm" data-pid="${p.id}" data-team="${t}" style="--tc:${col}">${face ? `<img src="${face}" alt="">` : ''}<b>${p.number}</b></button>`;
    };
    // ゾーンの添え字：[0]=1 [1]=2 [2]=3 [3]=4 [4]=5 [5]=6
    const front = onLeft ? [3, 2, 1] : [1, 2, 3];
    const back = onLeft ? [4, 5, 0] : [0, 5, 4];
    const col = (idx: number[]) => `<div class="pcol">${idx.map(i => mag(r[i]?.player)).join('')}</div>`;
    return `<div class="phalf">${onLeft ? col(back) + col(front) : col(front) + col(back)}</div>`;
  };
  // リベロはコートの外（コートの図の下）に置く
  const lib = (t: TeamId) => { const l = curTeam(t).libero; return l ? `<span class="plbl">リベロ</span>${(() => { const face = playerFace(l, gender, t, 'L'); const col = TEAM_COLOR[t].libero; return `<button class="pm lib" data-pid="${l.id}" data-team="${t}" style="--tc:${col}">${face ? `<img src="${face}" alt="">` : ''}<b>${l.number}</b></button>`; })()}` : ''; };
  const right: TeamId = left === 'A' ? 'B' : 'A';
  return `<div class="pwrap"><div class="pfield"><div class="pside-l">${side(left, true)}</div><div class="pnet"></div><div class="pside-r">${side(right, false)}</div></div>
    <div class="plibs"><span>${lib(left)}</span><span>${lib(right)}</span></div></div>`;
}

/** 速さと見せ方（次の試合にも引き継ぐ） */
export interface ViewPrefs { mode: ShowMode; speed: number }
let onPrefs: ((p: ViewPrefs) => void) | null = null;
function savePrefs() {
  onPrefs?.({ mode, speed: SPEEDS[speedIdx] });
}

/** 試合だけを確かめるページ（match.html）：試合の形・男女・試作用の監督特能を選べる */
export function startStandalone() {
  init();
  newMatch();
}

/**
 * 育成の中で試合を見る：決めた設定で、すぐに第1セットから始める（試合前の設定は育成の試合前の画面で済ませている）。
 * 終わって「育成に戻る」を押すと onDone に結果を渡す
 */
export function playEmbedded(options: MatchOptions, prefs: ViewPrefs, onPrefsChange: (p: ViewPrefs) => void, onDone: (o: MatchOutcome) => void, venue: VenueKind = 'school', banners?: string[]) {
  embed = true;
  init();
  r3.setVenue(venue, banners);
  mode = toShowMode(prefs.mode);
  speedIdx = Math.max(0, SPEEDS.indexOf(prefs.speed));
  onPrefs = onPrefsChange;
  embedOptions = options;
  onEmbedDone = onDone;
  managerSkills = options.managerSkills ?? [];
  gender = options.gender;
  bestOf = options.bestOf;
  playing = true;
  quickUntil = null;
  $('pause').classList.add('hidden');
  layout();
  newMatch();
  beginSet();
}
