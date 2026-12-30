// ゲーム本体（index.html）：タイトル → 育成（双六）。見た目は部室のホワイトボード風（board.css）。
// 手札から進行カードを選んで進む（1回目で選ぶと止まるマスが光り、2回目で進む）。止まったマスのパネル・イベントの結果を出す。
// 部員の一覧は「部員」で全画面に切り替える。買い物・方針・大会・卒業生・セーブ・最初からは「メニュー」に。

import { faceIconUrl, playerFace } from './faceIcon';
import { FIXED_EVENTS, MONEY, TOURNAMENTS } from '../grow/constants';
import { EQUIPMENT } from '../grow/practice';
import { abilityRank, MOTION, nextHtml, rowsThatFit, TEAM_COLOR, toShowMode } from './common';
import { bindRows, playerRowHtml, rowHeadHtml, showPlayerDetail, type RowContext } from './parts/player';
import { REPUTATION } from '../grow/constants';
import { POLICY, PRACTICE, type TeamPolicy } from '../grow/cards';
import { Career } from '../grow/career';
import { clearSave, exportSave, importSave, loadFrom, saveTo, type Store } from '../grow/save';
import { enroll } from '../grow/roster';
import { leadManager, type LandingPreview, type MatchOpponent, type StepResult } from '../grow/season';
import { openPregame } from './pregame';
import { enterFullscreen, registerServiceWorker } from './app';
import { playEmbedded } from './matchScreen';
import { bracketSvg, BLOCK_NAMES, ownBlock, type BracketTab } from './bracket';
import type { Tournament } from '../grow/tournament';
import { rankName, rankOf } from '../grow/reputation';
import { bookName, bookPrice } from '../grow/books';
import { bestRole } from '../grow/role';
import { PREFECTURES, prefectureById } from '../grow/prefectures';
import { MANAGER_SKILLS } from '../sim/manager';
import { fill, TEXTS, type Message } from '../grow/texts';
import { Rng } from '../sim/rng';
import { gradeOf } from '../sim/player';
import type { BoardDay, Panel } from '../grow/board';
import type { Card } from '../grow/cards';
import type { Player, Role, Squad, TrainKey } from '../sim/types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed') || 1);

const ROLE_NAME: Record<Role, string> = { S: 'セッター', OH: 'アウトサイド', MB: 'ミドル', OP: 'オポジット', L: 'リベロ' };
const PANEL_NAME: Record<Panel['kind'], string> = {
  blue: '青', red: '赤', white: '白', green: '緑', yellow: '黄', training: '特訓', seminar: '研修会', ob: 'OB', branch: '分岐', fixed: '行事',
};
const ABILITY_NAME: Record<string, string> = { jump: '跳躍', power: 'パワー', speed: 'スピード', technique: 'テクニック', block: 'ブロック', stamina: 'スタミナ' };

/** 最初の部員：新入生の仕組みで2・3年生を作る（評判は弱小から始まるので、弱小の新入生の決まりで） */
function newSquad(): Squad {
  const sq: Squad = { players: [], captainId: null };
  const rng = new Rng(seed * 3 + 1);
  enroll(sq, -1, 'male', rng, REPUTATION.newcomers[0]);
  enroll(sq, 0, 'male', rng, REPUTATION.newcomers[0]);
  return sq;
}

// ---------------- セーブ（枠は1つ。行動のたびに自動で保存） ----------------

/** ブラウザの保存領域。使えない環境（プライベートモードなど）では保存しないで続ける */
const store: Store | null = (() => {
  try { localStorage.setItem('volley-eikan-test', '1'); localStorage.removeItem('volley-eikan-test'); return localStorage; } catch { return null; }
})();
let saved: Career | null = null;
try { saved = store ? loadFrom(store) : null; } catch { saved = null; }

let career = saved ?? new Career({ seed, squad: newSquad() });
let season = career.season;

/** 自動で保存する（描画のたびに呼ぶ。試合を見ている途中は試合前の状態のまま） */
function autosave() {
  if (!store) return;
  try { saveTo(store, career); } catch (e) { console.error('セーブできませんでした', e); }
}
const log: string[] = [];


/** マグネットの文字（色だけで分かるものは空） */
const MARK: Partial<Record<Panel['kind'], string>> = { training: '特', seminar: '研', ob: 'OB', branch: '分' };
const FIXED_MARK: Record<string, string> = {
  entrance: '入', physical: '測', interhighPrelim: '大', interhigh: '大', harukouPrelim: '大', harukou: '大', campSummer: '合', campWinter: '合', retire: '引', graduation: '卒',
};

/** マスの名前（予定表の下の文字） */
function panelLabel(panel: Panel): string {
  return panel.kind === 'fixed' ? FIXED_EVENTS.find(f => f.id === panel.fixedId)?.name ?? '行事' : PANEL_NAME[panel.kind];
}

/** マグネット1つ */
function magnet(panel: Panel, cls: string, mark?: string): string {
  const m = mark ?? (panel.kind === 'fixed' ? FIXED_MARK[panel.fixedId ?? ''] ?? '行' : MARK[panel.kind] ?? '');
  return `<div class="mg ${panel.kind} ${cls}">${m}</div>`;
}

/** 手札で選んでいるカード（1回目で選び、止まるマスを光らせる。2回目で進む） */
let selectedCard: number | null = null;
const WD = '日月火水木金土';

/** 予定表の1日分。選んでいるカードがあれば、通るマスを薄く、止まるマスを光らせ、月初めの一時停止に点線の輪 */
function dayCol(d: BoardDay, here: boolean, pv: LandingPreview | null): string {
  const wd = season.weekday(d.index);
  const match = season.scheduledMatch?.day === d.index || season.tournamentDay === d.index;
  const isLand = !!pv && d.index === pv.land;
  const parts = d.lanes.map((p, i) => {
    const isHere = here && i === Math.min(season.lane, d.lanes.length - 1);
    let cls = '';
    if (isHere) cls = 'here';
    else if (pv && isLand && (d.lanes.length === 1 || pv.lanes.includes(i))) cls = 'on';
    else if (pv?.pauses.includes(d.index)) cls = 'pass pause';
    else if (pv?.pass.includes(d.index)) cls = 'pass';
    const mark = isHere ? '今' : match ? '試' : undefined;
    const kind = isHere ? { ...p, kind: 'here' as Panel['kind'] } : match ? { ...p, kind: 'match' as Panel['kind'] } : p;
    return magnet(kind as Panel, cls, mark);
  });
  const label = here ? 'いま' : match ? (season.tournamentDay === d.index ? '大会' : '練習試合')
    : pv?.pauses.includes(d.index) ? '一時停止' : d.lanes.length > 1 ? '分かれ道' : panelLabel(d.lanes[0]);
  return `<div class="day ${isLand ? 'land' : ''}"><span class="dt ${wd === 6 ? 'sat' : wd === 0 ? 'sun' : ''}">${d.month}/${d.day}</span>
    ${d.lanes.length > 1 ? `<div class="lanes">${parts.join('')}</div>` : parts[0]}<span class="lb ${isLand ? 'on' : ''}">${label}</span></div>`;
}

/** 手札の紙を留めるマグネットの色と、紙の傾き */
const CLIP = ['#d63a30', '#2f6fd6', '#2f9a55', '#f4c430', '#ec7a26'];
const TILT = [-2.5, 1.4, 1.8, -1.2, 2.6];

/** 練習効率（アップ・ダウンとあと何回）を、同じものごとにまとめる。全員なら「全員」 */
function efficiencyNotes(): string[] {
  const act = season.squad.players.filter(p => !p.retired);
  const groups = new Map<string, string[]>();
  for (const p of act) {
    if (!p.efficiency) continue;
    const key = `練習効率${p.efficiency.mul > 1 ? 'アップ' : 'ダウン'} あと${p.efficiency.left}回`;
    groups.set(key, [...(groups.get(key) ?? []), p.name]);
  }
  return [...groups].map(([key, names]) => `${names.length === act.length ? '全員' : names.join('・')}：${key}`);
}

// ---------------- 動き（進む・カードの貼り替え・数字） ----------------

/** 新しく貼られたカード（次の描画で貼られる動きをつける） */
const newCards = new Set<Card>();
/** 動きの速さ：ふつうは1。画面を押している間と、連打している間だけ MOTION.fast */
let pressing = false;
let fastUntil = 0;
const speed = () => (pressing || performance.now() < fastUntil ? MOTION.fast : 1);
/** 画面の CSS の動き（カードの貼り替え・書き足し）にも同じ速さをかける */
function syncCssSpeed() {
  const k = speed();
  for (const a of document.getAnimations()) if (a.playbackRate !== k) a.playbackRate = k;
}
/** ms（ふつうの速さでの長さ）だけ待つ。押している間は速く進む */
const wait = (ms: number) => new Promise<void>(res => {
  let done = 0;
  let last = performance.now();
  const step = (now: number) => {
    done += (now - last) * speed();
    last = now;
    syncCssSpeed();
    if (done >= ms) res();
    else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
});
// CSS の動きの長さも定数から
document.documentElement.style.setProperty('--mo-card', `${MOTION.cardMs}ms`);
document.documentElement.style.setProperty('--mo-write', `${MOTION.writeMs}ms`);
const layer = $('skipLayer');
layer.addEventListener('pointerdown', () => { pressing = true; syncCssSpeed(); });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
  layer.addEventListener(ev, () => { if (pressing) fastUntil = performance.now() + MOTION.tapKeepMs; pressing = false; });
}

/** 数字が少しだけ動いて変わる（前に出していた数から今の数へ） */
function tweenNumber(el: HTMLElement, to: number, fmt: (v: number) => string) {
  const from = el.dataset.v !== undefined ? Number(el.dataset.v) : to;
  el.dataset.v = String(to);
  const token = String(Math.random());
  el.dataset.tw = token;
  if (from === to) { el.textContent = fmt(to); return; }
  let done = 0;
  let last = performance.now();
  const step = (now: number) => {
    if (el.dataset.tw !== token) return;
    done += (now - last) * speed();
    last = now;
    const k = Math.min(1, done / MOTION.numberMs);
    const e = 1 - (1 - k) ** 3;
    el.textContent = fmt(k >= 1 ? to : from + (to - from) * e);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/**
 * 行動して、結果が目で追えるように見せてから続ける。
 * 使ったカードが外れる → 今いる日のマグネットが1日ずつ滑って止まるマスへ（通り過ぎた日は消える）
 * → 予定表が詰まって先の予定が書き足され、新しいカードが貼られる → イベントの紙
 */
async function act(fn: () => StepResult, usedCard?: number) {
  const fromDay = season.day;
  const fromLane = season.lane;
  const fromYear = season.year;
  const oldHand = new Set(season.hand);
  const r = fn();
  for (const c of season.hand) if (!oldHand.has(c)) newCards.add(c);
  $('skipLayer').classList.remove('hidden');
  // 使ったカードが外れる
  if (usedCard !== undefined) {
    const el = $('hand').children[usedCard] as HTMLElement | undefined;
    if (el) { el.classList.remove('sel'); el.classList.add('leave'); }
  }
  const n = season.year === fromYear ? season.day - fromDay : 0;
  let start = fromDay;
  if (n > 0) {
    for (let k = 1; k <= n; k++) {
      // マグネットが先へ行きすぎたら、予定表を先へ送る
      start = fromDay + Math.max(0, k - 8);
      drawMoving(start, fromDay + k, k === n ? season.lane : fromLane);
      await wait(MOTION.dayMs);
    }
  } else if (usedCard !== undefined) await wait(MOTION.cardMs);
  // 予定表が詰まって、先の予定が書き足される
  const shift = season.day - start;
  if (shift > 0 || newCards.size) {
    render();
    if (shift > 0) slideRoad(shift);
    // 書き足しと貼り替えが終わってから、イベントの紙を出す
    await wait(MOTION.writeMs + 120);
  }
  $('skipLayer').classList.add('hidden');
  after(r);
}

/** 進んでいる途中の予定表：start の日から12日分。今いる日より前は消えかけ */
function drawMoving(start: number, here: number, lane: number) {
  const cols: string[] = [];
  for (let d = start; d < start + 12 && d < season.board.length; d++) {
    const day = season.board[d];
    if (d === here) {
      const keep = season.lane;
      season.lane = lane;
      cols.push(dayCol(day, true, null));
      season.lane = keep;
    } else cols.push(dayCol(day, false, null).replace('class="day ', `class="day ${d < here ? 'gone ' : ''}`));
  }
  $('road').innerHTML = cols.join('');
}

/** 詰まる動き：通り過ぎた日の分だけ右からずらして戻し、右端の新しい日を書き足す */
function slideRoad(shift: number) {
  const road = $('road');
  const cols = Array.from(road.children) as HTMLElement[];
  if (!cols.length) return;
  const w = cols[0].getBoundingClientRect().width;
  for (const c of cols) {
    c.style.transition = 'none';
    c.style.transform = `translateX(${shift * w}px)`;
  }
  cols.slice(-shift).forEach((c, i) => { c.classList.add('write'); c.style.animationDelay = `${MOTION.writeMs * 0.5 + i * 40}ms`; });
  void road.offsetWidth;
  for (const c of cols) {
    c.style.transition = `transform ${MOTION.writeMs}ms ease-out`;
    c.style.transform = '';
  }
}

/** 部員の一覧（全画面）が開いているか。開いている学年のタブ（0は引退）とページ */
let squadOpen = false;
let squadTab = 3;
let squadPage = 0;

function render() {
  autosave();
  const { month, day } = season.date;
  $('date').textContent = `${month}/${day}(${WD[season.weekday()]})`;
  $('yearNo').textContent = `${season.year}年目`;
  tweenNumber($('money'), season.money, v => (v >= 10000 ? `${(v / 10000).toFixed(1)}万` : `${Math.round(v).toLocaleString()}円`));
  $('rep').textContent = rankName(season.reputation.points);
  // 消し残しの「目標」は評判に合わせる（弱小〜中堅：県ベスト8、強豪：全国出場、名門・超名門：全国制覇）
  const rk = rankOf(season.reputation.points);
  $('goal').textContent = `目標 ${rk <= 2 ? '県ベスト8' : rk === 3 ? '全国出場' : '全国制覇'}!!`;
  $('schoolNm').textContent = career.school.name;
  $('gym').textContent = `Lv${season.gym}`;
  const act = season.squad.players.filter(p => !p.retired);
  const energy = Math.round(act.reduce((a, p) => a + p.energy, 0) / Math.max(1, act.length));
  tweenNumber($('energy'), energy, v => String(Math.round(v)));
  $('energy').style.color = energy >= 50 ? 'var(--wb-green)' : energy >= 25 ? 'var(--wb-orange)' : 'var(--wb-red)';
  // 待っているもの（イベント・分かれ道・試合など）がある間は、カードを使えない
  const busy = season.needBranch || !!season.pending || season.over || !!season.matchChoices || !!season.matchInvite || season.paused || !!season.pendingMatch || !!season.skillOffer;
  if (busy || (selectedCard !== null && !season.hand[selectedCard])) selectedCard = null;
  const pv = selectedCard !== null ? season.preview(selectedCard) : null;
  // 今週の予定：今いるマスと、この先11日分
  $('road').innerHTML = dayCol(season.board[season.day], true, pv) + season.ahead(11).map(d => dayCol(d, false, pv)).join('');
  // 予定表の見出しの一言：選んでいるカードで止まる日、年度の終わり、一時停止、練習指示を変えられる日、練習試合の予定
  const note: string[] = [];
  if (season.over) note.push('1年が終わりました');
  else if (season.paused) note.push('月初め：練習指示を見直す日');
  else if (selectedCard !== null) {
    const c = season.hand[selectedCard];
    const nm = c.special === 'rest' ? '休養' : c.special === 'instruction' ? '練習指示カード' : c.special === 'matchOffer' ? '練習試合申し込み' : PRACTICE[c.practiceId].name;
    if (pv) {
      const ld = season.board[pv.land];
      note.push(`「${nm} ${c.days}」→ <em>${ld.month}/${ld.day}</em> に止まる`);
    } else note.push(`「${nm}」`);
  } else if (season.practiceOpen) note.push('練習指示を見直す日');
  if (!season.over && selectedCard === null) note.push(...efficiencyNotes());
  const m = season.scheduledMatch;
  if (m && !season.over) note.push(`練習試合 ${season.board[m.day].month}/${season.board[m.day].day}（${WD[season.weekday(m.day)]}）`);
  $('planNote').innerHTML = note.join('　');
  // 手札：マグネットで留めた練習メニューの紙
  $('hand').innerHTML = '';
  season.hand.forEach((c, i) => {
    const pr = PRACTICE[c.practiceId];
    const b = document.createElement('button');
    b.className = `card${c.special === 'rest' ? ' rest' : ''}${i === selectedCard ? ' sel' : ''}${newCards.has(c) ? ' enter' : ''}`;
    b.style.transform = `rotate(${TILT[i % TILT.length]}deg)`;
    const [n, nm, ab] = c.special === 'instruction' ? ['指示', '練習指示', '']
      : c.special === 'matchOffer' ? ['試合', '練習試合申し込み', '']
      : c.special === 'rest' ? [String(c.days), '休養', '体力回復']
      : [String(c.days), pr.name, pr.abilities.length >= 6 ? '全体' : pr.abilities.map(a => ABILITY_NAME[a]).join('・')];
    b.innerHTML = `<span class="clip" style="background:${CLIP[i % CLIP.length]}"></span><span class="n">${n}</span><span class="nm">${nm}</span><span class="abl">${ab}</span>`;
    b.disabled = busy || !season.canUse(c);
    // 1回目で選ぶ（止まるマスが光る）、同じカードの2回目で進む
    b.onclick = () => {
      if (selectedCard === i) { useSelected(); return; }
      selectedCard = i;
      render();
    };
    $('hand').appendChild(b);
  });
  newCards.clear();
  $('go').classList.toggle('hidden', busy || selectedCard === null);
  $('resume').classList.toggle('hidden', !season.paused);
  $('nextYear').classList.toggle('hidden', !season.over);
  $('squadBtn').classList.toggle('red', season.practiceOpen && !season.over);
  // 選手の一覧（共通部品の行）：押すと詳細。練習指示のボタンは月初めなどだけ押せる
  const ctxOf = (p: Player): RowContext => ({
    mode: 'grow', year: season.year, isNew: season.newcomers.includes(p), face: playerFace(p, season.gender), practiceButton: season.practiceOpen && !p.retired,
    practice: `${p.practice.focus === 'auto' ? 'おまかせ' : ABILITY_NAME[p.practice.focus]}・${ROLE_NAME[p.practice.position].slice(0, 3)}`,
  });
  // 部員名簿：学年ごとのタブ（引退した3年生がいる時だけ「引退」）。背番号の順。入りきらない時は「次へ」
  $('squadSheet').classList.toggle('hidden', !squadOpen);
  if (squadOpen) {
    const ofTab = (g: number) => season.squad.players.filter(p => (g === 0 ? p.retired : !p.retired && gradeOf(p, season.year) === g));
    const tabs = [3, 2, 1, 0].filter(g => g !== 0 || ofTab(0).length);
    if (!tabs.includes(squadTab)) squadTab = 3;
    $('squadTabs').innerHTML = tabs.map(g => `<button class="tab ${g === squadTab ? 'on' : ''}" data-g="${g}">${g === 0 ? '引退' : `${g}年`}</button>`).join('');
    for (const b of Array.from($('squadTabs').querySelectorAll<HTMLButtonElement>('button[data-g]'))) {
      b.onclick = () => { squadTab = Number(b.getAttribute('data-g')); squadPage = 0; render(); };
    }
    const ps = [...ofTab(squadTab)].sort((a, b) => a.number - b.number);
    const per = rowsThatFit($('squadBody'));
    const pages = Math.max(1, Math.ceil(ps.length / per));
    squadPage %= pages;
    $('squad').innerHTML = rowHeadHtml('grow') + ps.slice(squadPage * per, (squadPage + 1) * per).map(p => playerRowHtml(p, ctxOf(p))).join('');
    $('squadNext').innerHTML = nextHtml(squadPage, pages);
    const nb = $('squadNext').querySelector<HTMLButtonElement>('button[data-next]');
    if (nb) nb.onclick = () => { squadPage = (squadPage + 1) % pages; render(); };
    const act2 = season.squad.players.filter(p => !p.retired);
    $('squadSum').textContent = `${act2.length}人`;
    for (const b of Array.from($('squad').querySelectorAll<HTMLButtonElement>('button[data-pr]'))) {
      b.onclick = () => openPractice(b.getAttribute('data-pr')!);
    }
    bindRows($('squad'), id => {
      const p = season.squad.players.find(x => x.id === id);
      if (p) showPlayerDetail($('app'), p, ctxOf(p));
    });
    $('squadNote').textContent = season.practiceOpen ? '練習指示を見直す日' : '';
  }
  // 記録：直近の2つだけ
  $('log').innerHTML = log.slice(-2).reverse().map(l => `<span>${l}</span>`).join('');
}

function after(r: StepResult) {
  const { month, day } = season.date;
  const where = r.panel ? `（${PANEL_NAME[r.panel.kind]}）` : '';
  log.push(`${month}/${day}${where} ${r.notes.join('・')}`);
  // 相手選び・申し込みの文章は、その画面の中で出す
  // 3つで手一杯の文章は、手放す・見送るの画面の中で出す
  const skip = new Set([TEXTS.matchAsk, season.matchInvite ? fill(TEXTS.matchInvite, { school: season.matchInvite.name }) : '',
    season.skillOffer ? fill(TEXTS.skillFull, { skill: MANAGER_SKILLS[season.skillOffer.id].name }) : '']);
  showMessages((r.messages ?? []).filter(m => !skip.has(m.text)), () => {
    if (r.needBranch) openBranch();
    else if (season.matchChoices) openMatchChoices();
    else if (season.matchInvite) openInvite();
    else nextModal();
    render();
  });
  render();
}

/** 文章（マネージャーの台詞など）を1つずつ出す。全部見たら then */
function showMessages(list: Message[], then: () => void) {
  if (!list.length) { then(); return; }
  const [m, ...rest] = list;
  $('modalBox').innerHTML = `${m.speaker === 'manager' ? `<div class="who">${m.name ?? leadManager(season.staff)?.name ?? 'マネージャー'}</div>` : ''}<div class="text">${m.text}</div>
    <div class="choices"><button id="ok">OK</button></div>`;
  $('modal').classList.remove('hidden');
  ($('ok') as HTMLButtonElement).onclick = () => { $('modal').classList.add('hidden'); showMessages(rest, then); };
}

/** 分かれ道：どちらの道を通るか（それぞれの道の先のマスを見せる） */
function openBranch() {
  const o = season.branchOffer!;
  const NAMES = ['上の道', '真ん中の道', '下の道'];
  const days = o.roads[0].map((_, k) => season.board[o.start + k]);
  // 日付は上に一度だけ。道ごとに1行（マグネットとマスの名前）
  const cell = 'display:flex;flex-direction:column;align-items:center;width:52px';
  const head = `<div style="display:flex;gap:4px;align-items:center"><b style="width:84px"></b>${days.map(d => `<small style="${cell}">${d.month}/${d.day}</small>`).join('')}</div>`;
  const road = (i: number) => `<div style="display:flex;gap:4px;align-items:center"><b style="width:84px;font-size:13px">${NAMES[i] ?? `${i + 1}本目`}</b>${o.roads[i].map(p =>
    `<div style="${cell}">${magnet(p, '')}<small style="font-size:10px">${panelLabel(p)}</small></div>`).join('')}</div>`;
  $('modalBox').innerHTML = `<div class="who">分かれ道</div><div class="text">どの道を通りますか</div>
    ${head}${o.roads.map((_, i) => road(i)).join('')}
    <div class="choices">${o.roads.map((_, i) => `<button data-lane="${i}">${NAMES[i] ?? `${i + 1}本目`}</button>`).join('')}</div>`;
  $('modal').classList.remove('hidden');
  for (const b of Array.from($('modalBox').querySelectorAll<HTMLButtonElement>('button[data-lane]'))) {
    b.onclick = () => { $('modal').classList.add('hidden'); log.push(`分かれ道：${b.textContent}`); after(season.chooseBranch(Number(b.dataset.lane))); };
  }
}

const LEVEL_NAME: Record<MatchOpponent['level'], string> = { above: '格上', equal: '同格', below: '格下' };

/** 練習試合申し込みカード：3校から相手を選ぶ（次の土曜日に試合） */
function openMatchChoices() {
  const list = season.matchChoices!;
  $('modalBox').innerHTML = `<div class="text">${TEXTS.matchAsk}</div><div class="choices" id="choices"></div>`;
  list.forEach((o, i) => {
    const b = document.createElement('button');
    b.textContent = `${o.name}（${LEVEL_NAME[o.level]}）`;
    b.onclick = () => { const m = season.chooseMatch(i); log.push(`練習試合の相手：${o.name}`); $('modal').classList.add('hidden'); showMessages([m], closeModal); };
    $('choices').appendChild(b);
  });
  $('modal').classList.remove('hidden');
}

/** 白パネル：他校から練習試合の申し込み */
function openInvite() {
  const o = season.matchInvite!;
  $('modalBox').innerHTML = `<div class="who">${leadManager(season.staff)?.name ?? 'マネージャー'}</div><div class="text">${fill(TEXTS.matchInvite, { school: o.name })}</div><div class="text" style="font-size:13px">${o.name}：${LEVEL_NAME[o.level]}</div>
    <div class="choices"><button id="yes">受ける</button><button id="no">断る</button></div>`;
  $('modal').classList.remove('hidden');
  ($('yes') as HTMLButtonElement).onclick = () => { const m = season.answerInvite(true); log.push(`練習試合を受けた：${o.name}`); $('modal').classList.add('hidden'); showMessages(m ? [m] : [], closeModal); };
  ($('no') as HTMLButtonElement).onclick = () => { season.answerInvite(false); log.push('練習試合を断った'); closeModal(); };
}

function closeModal() {
  $('modal').classList.add('hidden');
  nextModal();
  render();
}

/** 待っているもの（イベント・試合）があれば、その画面を出す */
function nextModal() {
  if (season.needBranch) openBranch();
  else if (season.pending) openEvent();
  else if (season.matchChoices) openMatchChoices();
  else if (season.matchInvite) openInvite();
  else if (season.skillOffer) openSkillOffer();
  else if (season.pendingMatch) openMatch();
}

/** 監督特能を3つ持っている時に新しく覚えられる：手放すか見送るか */
function openSkillOffer() {
  const o = season.skillOffer!;
  $('modalBox').innerHTML = `<div class="text">${fill(TEXTS.skillFull, { skill: MANAGER_SKILLS[o.id].name })}</div>
    <div class="choices">${season.managerSkills.map(x => `<button data-sk="${x.id}">${fill(TEXTS.skillRelease, { skill: MANAGER_SKILLS[x.id].name })}<br><small>${x.until}年目まで</small></button>`).join('')}<button id="skip">${TEXTS.skillSkip}</button></div>`;
  $('modal').classList.remove('hidden');
  const done = (id: string | null) => {
    const m = season.answerSkill(id);
    log.push(m.text);
    $('modal').classList.add('hidden');
    showMessages([m], closeModal);
  };
  for (const b of Array.from($('modalBox').querySelectorAll<HTMLButtonElement>('button[data-sk]'))) b.onclick = () => done(b.getAttribute('data-sk'));
  ($('skip') as HTMLButtonElement).onclick = () => done(null);
}

/** イベント：文章と選択肢 */
function openEvent() {
  const ev = season.pending!;
  const choices = ev.def.choices ?? [];
  // 特訓の2段目は、選んだ選手の名前を出して、挑戦する特能を選ぶ
  const who = ev.def.special === 'trainingTrait' ? `<div class="who">${season.squad.players.find(p => p.id === ev.groupIds?.[0])?.name ?? ''}</div>`
    : ev.def.speaker === 'manager' ? `<div class="who">${leadManager(season.staff)?.name ?? 'マネージャー'}</div>` : '';
  $('modalBox').innerHTML = `${who}<div class="text">${ev.text}</div><div class="choices" id="choices"></div>`;
  choices.forEach((c, i) => {
    const b = document.createElement('button');
    b.textContent = c.label;
    b.onclick = () => {
      $('modal').classList.add('hidden');
      log.push(c.label);
      season.choose(i);
      // 特訓の1段目：続けて2段目（挑戦する特能）を出す
      if (season.pending?.def.special === 'trainingTrait') { openEvent(); return; }
      // 選んだ後の文章（特訓の結果など）を出してから次へ
      showMessages(season.takeMessages(), () => { nextModal(); render(); });
      render();
    };
    $('choices').appendChild(b);
  });
  $('modal').classList.remove('hidden');
}

/** 練習指示：伸ばす能力と、練習するポジション */
function openPractice(id: string) {
  const p = season.squad.players.find(x => x.id === id)!;
  const draw = () => {
    const focus: (TrainKey | 'auto')[] = ['auto', 'jump', 'power', 'speed', 'technique', 'block', 'stamina'];
    $('modalBox').innerHTML = `<div class="text">${p.number}番の練習指示</div>
      <div class="choices">${focus.map(f => `<button class="${p.practice.focus === f ? 'on' : 'off'}" data-f="${f}">${f === 'auto' ? 'おまかせ' : ABILITY_NAME[f]}</button>`).join('')}</div>
      <div class="text">練習するポジション</div>
      <div class="choices">${(Object.keys(ROLE_NAME) as Role[]).map(r => `<button class="${p.practice.position === r ? 'on' : 'off'}" data-r="${r}">${ROLE_NAME[r]}</button>`).join('')}</div>
      <div class="choices"><button id="close">閉じる</button></div>`;
    for (const b of Array.from($('modalBox').querySelectorAll<HTMLButtonElement>('button[data-f]'))) {
      b.onclick = () => { season.setPractice(p.id, { focus: b.getAttribute('data-f') as TrainKey | 'auto' }); draw(); };
    }
    for (const b of Array.from($('modalBox').querySelectorAll<HTMLButtonElement>('button[data-r]'))) {
      b.onclick = () => { season.setPractice(p.id, { position: b.getAttribute('data-r') as Role }); draw(); };
    }
    ($('close') as HTMLButtonElement).onclick = () => { $('modal').classList.add('hidden'); render(); };
  };
  draw();
  $('modal').classList.remove('hidden');
}

const shopTabs = (on: 'gear' | 'books') => `<button class="tab ${on === 'gear' ? 'on' : ''}" data-st="gear">機材</button><button class="tab ${on === 'books' ? 'on' : ''}" data-st="books">本</button>`;
function bindShopTabs() {
  for (const b of Array.from($('pageTabs').querySelectorAll<HTMLButtonElement>('button[data-st]'))) b.onclick = () => (b.getAttribute('data-st') === 'gear' ? openShop() : openBooks());
}

/** 買い物の「本」：並んでいる本を買う。持っている本は、選手を選んで使う */
function openBooks(page = 0) {
  const lib = season.library;
  const PER = 6;
  const own = [...new Set(lib.owned)];
  const pages = Math.max(1, Math.ceil(own.length / PER));
  const pg = Math.min(page, pages - 1);
  const shelf = lib.shelf.map(id => `<div class="it"><span>${bookName(id)}</span><span class="pr">${bookPrice(id).toLocaleString()}円</span><button data-book="${id}" ${season.money < bookPrice(id) ? 'disabled' : ''}>買う</button></div>`).join('');
  const mine = own.slice(pg * PER, (pg + 1) * PER).map(id => {
    const n = lib.owned.filter(x => x === id).length;
    return `<div class="it"><span>${bookName(id)}</span><span class="pr">${n > 1 ? `${n}冊` : ''}</span><button data-use="${id}" ${season.bookTargets(id).length ? '' : 'disabled'}>使う</button></div>`;
  }).join('');
  showPage('買い物', `お金 ${season.money.toLocaleString()}円`, shopTabs('books'),
    `<div class="shop books"><div><span class="hd">並んでいる本</span>${shelf || '<div class="it">なし</div>'}</div><div><span class="hd">持っている本</span>${mine || '<div class="it">なし</div>'}</div></div>`,
    pages > 1 ? `<button class="pill ghost" id="bPrev" ${pg > 0 ? '' : 'disabled'}>前へ</button><button class="pill ghost" id="bNext" ${pg < pages - 1 ? '' : 'disabled'}>次へ</button>` : '');
  bindShopTabs();
  if (pages > 1) {
    ($('bPrev') as HTMLButtonElement).onclick = () => openBooks(pg - 1);
    ($('bNext') as HTMLButtonElement).onclick = () => openBooks(pg + 1);
  }
  for (const b of Array.from($('pageBody').querySelectorAll<HTMLButtonElement>('button[data-book]'))) {
    b.onclick = () => { const id = b.getAttribute('data-book')!; season.buyBook(id); log.push(`本を買った：${bookName(id)}`); openBooks(pg); };
  }
  for (const b of Array.from($('pageBody').querySelectorAll<HTMLButtonElement>('button[data-use]'))) b.onclick = () => openBookTarget(b.getAttribute('data-use')!);
}

/** 本を使う選手を選ぶ */
function openBookTarget(id: string, page = 0) {
  const PER = 12;
  const list = season.bookTargets(id);
  const pages = Math.max(1, Math.ceil(list.length / PER));
  $('modalBox').innerHTML = `<div class="who">${bookName(id)}</div>
    <div class="choices bookTo">${list.slice(page * PER, (page + 1) * PER).map(p => `<button data-to="${p.id}">${p.number} ${p.name}<br><small>${gradeOf(p, season.year)}年・${ROLE_NAME[bestRole(p)]}</small></button>`).join('')}</div>
    <div class="choices">${pages > 1 ? `<button id="toPrev" class="off" ${page > 0 ? '' : 'disabled'}>前へ</button><button id="toNext" class="off" ${page < pages - 1 ? '' : 'disabled'}>次へ</button>` : ''}<button id="close" class="off">やめる</button></div>`;
  $('modal').classList.remove('hidden');
  for (const b of Array.from($('modalBox').querySelectorAll<HTMLButtonElement>('button[data-to]'))) {
    b.onclick = () => { const m = season.useBook(id, b.getAttribute('data-to')!); log.push(m.text); render(); showMessages([m], () => openBooks()); };
  }
  if (pages > 1) {
    ($('toPrev') as HTMLButtonElement).onclick = () => openBookTarget(id, page - 1);
    ($('toNext') as HTMLButtonElement).onclick = () => openBookTarget(id, page + 1);
  }
  ($('close') as HTMLButtonElement).onclick = () => $('modal').classList.add('hidden');
}

/** 買い物の「機材」：機材を買う（持つと、その練習のカードが出る。体育館レベルが上がる） */
function openShop() {
  const draw = () => {
    // 能力ごとに1行 × 下位・上位の2列
    const keys: TrainKey[] = ['jump', 'power', 'speed', 'technique', 'block', 'stamina'];
    const cell = (k: TrainKey, eq: 'basic' | 'advanced') => {
      const e = EQUIPMENT.find(x => x.equipment === eq && x.abilities.length === 1 && x.abilities[0] === k);
      if (!e) return '<div></div>';
      const owned = season.equipment.includes(e.id);
      const price = MONEY.price[eq];
      return `<div class="it"><span>${e.name}</span><span class="pr">${price.toLocaleString()}円</span>${owned ? '<span class="own">持っている</span>'
        : `<button data-buy="${e.id}" ${season.money < price ? 'disabled' : ''}>買う</button>`}</div>`;
    };
    showPage('買い物', `お金 ${season.money.toLocaleString()}円・体育館 Lv${season.gym}`, shopTabs('gear'),
      `<div class="shop"><span></span><span class="hd">下位の機材</span><span class="hd">上位の機材</span>${keys.map(k => `<span class="ab">${ABILITY_NAME[k]}</span>${cell(k, 'basic')}${cell(k, 'advanced')}`).join('')}</div>`, '');
    bindShopTabs();
    for (const b of Array.from($('pageBody').querySelectorAll<HTMLButtonElement>('button[data-buy]'))) {
      b.onclick = () => { season.buy(b.getAttribute('data-buy')!); log.push(`機材を買った：${PRACTICE[b.getAttribute('data-buy')!].name}`); draw(); };
    }
  };
  $('modal').classList.add('hidden');
  draw();
}

/** 全画面の紙を出す（題・ひとこと・タブ・中身・下の段）。閉じると育成のメインへ */
function showPage(title: string, sum: string, tabs: string, body: string, foot: string, sub = '') {
  $('pageTitle').textContent = title;
  $('pageSum').innerHTML = sum;
  $('pageTabs').innerHTML = tabs;
  $('pageSub').innerHTML = sub;
  $('pageBody').innerHTML = body;
  $('pageFoot').innerHTML = foot ? `<span class="grow1"></span>${foot}` : '';
  $('page').classList.remove('hidden');
}
($('pageClose') as HTMLButtonElement).onclick = () => { $('page').classList.add('hidden'); render(); };

// ---------------- 試合（大会・練習試合） ----------------

/** 試合前：部室の壁のホワイトボード（スタメン・作戦・相手、見せ方と試合開始） */
function openMatch() {
  openPregame({
    season, schoolName: career.school.name,
    start: reg => watchMatch(reg),
  });
}

/** 試合の会場と横断幕の文字：自校の体育館（練習試合）、予選の会場、本戦の会場 */
function venueOf(): { kind: 'school' | 'arena'; banners: string[] } {
  const pm = season.pendingMatch;
  if (pm?.kind === 'practice') return { kind: 'school', banners: [`${career.school.name}バレー部`, '一球入魂', '全員バレー'] };
  const prelim = pm?.tournamentId ? TOURNAMENTS[pm.tournamentId].kind === 'prelim' : true;
  return { kind: 'arena', banners: [prelim ? `${prefectureById(career.school.prefectureId).name}大会` : '全国大会', 'がんばれ', '一致団結'] };
}

/** 試合を見る：試合の画面を重ねて開き、終わったら結果を受け取る。見せ方と速さは次の試合にも引き継ぐ */
function watchMatch(reg: string[]) {
  const setup = season.matchSetup(reg);
  $('matchScreen').classList.remove('hidden');
  const plan = season.matchPlan;
  const venue = venueOf();
  playEmbedded(setup.options, { mode: toShowMode(plan.show), speed: plan.speed ?? 1 },
    p => season.setMatchPlan({ ...season.matchPlan, show: p.mode, speed: p.speed }),
    outcome => {
      $('matchScreen').classList.add('hidden');
      afterMatch(season.finishMatch(outcome, setup.registered));
    },
    // 練習試合は自校の体育館、大会は大きな会場
    venue.kind, venue.banners);
}

/** 試合の後：結果を見せ、続けて試合があれば（本戦）次の試合前へ */
function afterMatch(r: StepResult) {
  log.push(r.notes.join('・'));
  const full = season.skillOffer ? fill(TEXTS.skillFull, { skill: MANAGER_SKILLS[season.skillOffer.id].name }) : '';
  showMessages([{ text: r.notes.join('<br>') }, ...(r.messages ?? []).filter(m => m.text !== full)], () => { nextModal(); render(); });
  render();
}

/** 大会：この年度のトーナメント表 */
function openCups(id?: string, tab?: BracketTab) {
  const list = Object.values(season.tournaments).filter(Boolean) as Tournament[];
  if (!list.length) {
    $('modal').classList.add('hidden');
    showMessages([{ text: 'この年度の大会はまだありません' }], render);
    return;
  }
  const t = list.find(x => x.def.id === id) ?? list[list.length - 1];
  const cur: BracketTab = tab ?? ownBlock(t);
  const tabs: [BracketTab, string][] = [[0, BLOCK_NAMES[0]], [1, BLOCK_NAMES[1]], [2, BLOCK_NAMES[2]], [3, BLOCK_NAMES[3]], ['final', '決勝']];
  $('modal').classList.add('hidden');
  showPage(t.def.name, '',
    tabs.map(([k, n]) => `<button class="tab ${k === cur ? 'on' : ''}" data-bt="${k}">${n}</button>`).join(''),
    bracketSvg(t, cur), '',
    `${list.length > 1 ? list.map(x => `<button class="pill ${x === t ? '' : 'ghost'}" data-cup="${x.def.id}">${x.def.name}</button>`).join('') : ''}
     <span class="cupRes">${career.school.name}：${t.ownResult().text}${t.champion ? `　優勝 ${t.champion.name}` : ''}</span>`);
  for (const b of Array.from($('pageSub').querySelectorAll<HTMLButtonElement>('button[data-cup]'))) b.onclick = () => openCups(b.getAttribute('data-cup')!);
  for (const b of Array.from($('pageTabs').querySelectorAll<HTMLButtonElement>('button[data-bt]'))) {
    b.onclick = () => { const v = b.getAttribute('data-bt')!; openCups(t.def.id, v === 'final' ? 'final' : (Number(v) as BracketTab)); };
  }
}

/** 卒業生の名簿 */
function openGraduates(year?: number) {
  const KEYS: TrainKey[] = ['jump', 'power', 'speed', 'technique', 'block', 'stamina'];
  const all = career.graduates.concat(season.graduates);
  $('modal').classList.add('hidden');
  if (!all.length) { showPage('卒業生', '', '', '<div class="text">まだいません</div>', ''); return; }
  // 卒業した年ごとの1画面。「前の年／次の年」で切り替える
  const years = [...new Set(all.map(g => g.gradYear))].sort((a, b) => a - b);
  const y = year !== undefined && years.includes(year) ? year : years[years.length - 1];
  const i = years.indexOf(y);
  const rows = all.filter(g => g.gradYear === y).sort((a, b) => a.number - b.number).map(g =>
    `<tr><td>${g.look ? `<img class="gface" src="${faceIconUrl(g.look, season.gender, TEAM_COLOR.A.main)}" alt="">` : ''}</td><td>${g.number}</td><td>${g.name}</td><td>${ROLE_NAME[g.role].slice(0, 3)}</td><td>${g.height}</td>${KEYS.map(k => `<td>${abilityRank(g.abilities[k])} ${g.abilities[k]}</td>`).join('')}</tr>`).join('');
  showPage('卒業生', `${y}年目の卒業`, '',
    `<table class="grads"><tr><th></th><th>番</th><th>名前</th><th>位置</th><th>身長</th>${KEYS.map(k => `<th>${ABILITY_NAME[k]}</th>`).join('')}</tr>${rows}</table>`,
    `<button class="pill ghost" id="gPrev" ${i > 0 ? '' : 'disabled'}>前の年</button><button class="pill ghost" id="gNext" ${i < years.length - 1 ? '' : 'disabled'}>次の年</button>`);
  ($('gPrev') as HTMLButtonElement).onclick = () => openGraduates(years[i - 1]);
  ($('gNext') as HTMLButtonElement).onclick = () => openGraduates(years[i + 1]);
}

/** メニュー：買い物・方針・大会・卒業生・セーブ・最初から */
function openMenu() {
  $('modalBox').innerHTML = `<div class="who">メニュー</div>
    <div class="choices" style="justify-content:flex-start">
      <button id="mShop">買い物</button><button id="mPolicy">チーム方針（${POLICY[season.policy].name}）</button><button id="mCups">大会</button>
      <button id="mGrads">卒業生</button><button id="mRename">学校の名前</button><button id="mSave">セーブ</button><button id="mNew" class="off">最初から</button>
    </div>
    <div class="text" style="font-size:13px">${career.school.name}（${prefectureById(career.school.prefectureId).name}）　マネージャー：${[...season.staff.managers].sort((a, b) => a.enrollYear - b.enrollYear).map(m => `${m.name}（${season.year - m.enrollYear + 1}年）`).join('・') || 'なし'}</div>
    <div class="text" style="font-size:13px">監督特能：${season.managerSkills.map(x => `${MANAGER_SKILLS[x.id].name}（${x.until}年目まで）`).join('・') || 'なし'}</div>
    <div class="choices"><button id="close" class="off">閉じる</button></div>`;
  $('modal').classList.remove('hidden');
  ($('mShop') as HTMLButtonElement).onclick = openShop;
  ($('mPolicy') as HTMLButtonElement).onclick = openPolicy;
  ($('mCups') as HTMLButtonElement).onclick = () => openCups();
  ($('mGrads') as HTMLButtonElement).onclick = () => openGraduates();
  ($('mSave') as HTMLButtonElement).onclick = () => openSaveMenu();
  ($('mRename') as HTMLButtonElement).onclick = openRename;
  ($('mNew') as HTMLButtonElement).onclick = startOver;
  ($('close') as HTMLButtonElement).onclick = () => { $('modal').classList.add('hidden'); render(); };
}

/** チーム方針（出やすいカードが変わる） */
function openPolicy() {
  $('modalBox').innerHTML = `<div class="who">チーム方針</div>
    <div class="choices" style="justify-content:flex-start">${(Object.keys(POLICY) as TeamPolicy[]).map(k => `<button class="${season.policy === k ? 'on' : 'off'}" data-policy="${k}">${POLICY[k].name}</button>`).join('')}</div>
    <div class="choices"><button id="close">閉じる</button></div>`;
  for (const b of Array.from($('modalBox').querySelectorAll<HTMLButtonElement>('button[data-policy]'))) {
    b.onclick = () => { season.policy = b.getAttribute('data-policy') as TeamPolicy; openPolicy(); };
  }
  ($('close') as HTMLButtonElement).onclick = () => { $('modal').classList.add('hidden'); render(); };
  $('modal').classList.remove('hidden');
}

($('menuBtn') as HTMLButtonElement).onclick = openMenu;
($('squadBtn') as HTMLButtonElement).onclick = () => { squadOpen = true; render(); };
($('squadClose') as HTMLButtonElement).onclick = () => { squadOpen = false; render(); };
($('nextYear') as HTMLButtonElement).onclick = () => {
  const money = season.money;
  season = career.nextYear();
  log.push(`${season.year}年目　評判 ${rankName(season.reputation.points)}・部費 ${(season.money - money).toLocaleString()}円`);
  if (career.expired.length) log.push(`監督特能が失効しました：${career.expired.map(id => MANAGER_SKILLS[id].name).join('・')}`);
  showMessages(career.expiredMessages, render);
  render();
};
/** 選んでいるカードで進む */
function useSelected() {
  if (selectedCard === null) return;
  const i = selectedCard;
  selectedCard = null;
  void act(() => season.useCard(i), i);
}
($('go') as HTMLButtonElement).onclick = useSelected;
($('resume') as HTMLButtonElement).onclick = () => void act(() => season.resume());
/** 最初から：今のセーブを消してよいかを確かめる */
function startOver() {
  $('modalBox').innerHTML = `<div class="text">最初から始めます。今のセーブは消えます。よいですか？</div>
    <div class="choices"><button id="yes">最初から始める</button><button id="no">やめる</button></div>`;
  $('modal').classList.remove('hidden');
  ($('yes') as HTMLButtonElement).onclick = () => openNewGame();
  ($('no') as HTMLButtonElement).onclick = () => { $('modal').classList.add('hidden'); render(); };
}

/** 最初から：学校の名前と県を決めて始める（名前は後で変えられる） */
function openNewGame() {
  $('modalBox').innerHTML = `<div class="who">新しく始める</div>
    <div class="text">学校の名前</div>
    <input id="schoolName" class="field" maxlength="16" value="" placeholder="例：桜坂高校" />
    <div class="text">県</div>
    <select id="pref" class="field">${PREFECTURES.map(p => `<option value="${p.id}" ${p.id === 'tokyo' ? 'selected' : ''}>${p.name}</option>`).join('')}</select>
    <div id="nameMsg" class="text" style="font-size:13px;color:var(--wb-red)"></div>
    <div class="choices"><button id="startGo" class="on">この名前で始める</button><button id="startBack" class="off">やめる</button></div>`;
  $('modal').classList.remove('hidden');
  ($('startGo') as HTMLButtonElement).onclick = () => {
    const name = ($('schoolName') as HTMLInputElement).value.trim();
    if (!name) { $('nameMsg').textContent = '学校の名前を入れてください'; return; }
    if (store) clearSave(store);
    seed = Math.floor(Math.random() * 1000000) + 1;
    career = new Career({ seed, squad: newSquad(), school: { name, prefectureId: ($('pref') as HTMLSelectElement).value } });
    season = career.season;
    log.length = 0;
    $('modal').classList.add('hidden');
    $('title').classList.add('hidden');
    saved = null;
    render();
  };
  ($('startBack') as HTMLButtonElement).onclick = () => { $('modal').classList.add('hidden'); render(); };
}

/** 学校の名前を変える */
function openRename() {
  $('modalBox').innerHTML = `<div class="who">学校の名前を変える</div>
    <input id="schoolName" class="field" maxlength="16" value="${career.school.name.replace(/"/g, '&quot;')}" />
    <div id="nameMsg" class="text" style="font-size:13px;color:var(--wb-red)"></div>
    <div class="choices"><button id="renameGo" class="on">変える</button><button id="close" class="off">やめる</button></div>`;
  $('modal').classList.remove('hidden');
  ($('renameGo') as HTMLButtonElement).onclick = () => {
    try { career.rename(($('schoolName') as HTMLInputElement).value); $('modal').classList.add('hidden'); render(); } catch (e) { $('nameMsg').textContent = (e as Error).message; }
  };
  ($('close') as HTMLButtonElement).onclick = () => { $('modal').classList.add('hidden'); render(); };
}

/** セーブの書き出し・読み込み（PCとスマホの間で移すため） */
function openSaveMenu(tab: 'out' | 'in' = 'out') {
  const tabs = `<div class="choices" style="justify-content:flex-start"><button class="${tab === 'out' ? 'on' : 'off'}" id="tOut">書き出し</button><button class="${tab === 'in' ? 'on' : 'off'}" id="tIn">読み込み</button></div>`;
  $('modalBox').innerHTML = tab === 'out'
    ? `${tabs}<textarea id="exportText" readonly style="height:120px;font-size:10px">${exportSave(career)}</textarea>
      <div id="saveMsg" class="text" style="font-size:13px"></div>
      <div class="choices"><button id="copy">コピー</button><button id="close">閉じる</button></div>`
    : `${tabs}<textarea id="importText" style="height:120px;font-size:10px"></textarea>
      <div id="saveMsg" class="text" style="font-size:13px"></div>
      <div class="choices"><button id="doImport">読み込む（今のセーブに上書き）</button><button id="close">閉じる</button></div>`;
  $('modal').classList.remove('hidden');
  ($('tOut') as HTMLButtonElement).onclick = () => openSaveMenu('out');
  ($('tIn') as HTMLButtonElement).onclick = () => openSaveMenu('in');
  if (tab === 'out') {
    ($('copy') as HTMLButtonElement).onclick = async () => {
      const t = ($('exportText') as HTMLTextAreaElement);
      try { await navigator.clipboard.writeText(t.value); $('saveMsg').textContent = 'コピーしました'; } catch { t.select(); $('saveMsg').textContent = 'コピーできませんでした'; }
    };
  } else {
    ($('doImport') as HTMLButtonElement).onclick = () => {
      try {
        career = importSave(($('importText') as HTMLTextAreaElement).value);
        season = career.season;
        log.length = 0;
        log.push('セーブを読み込みました');
        $('modal').classList.add('hidden');
        render();
      } catch (e) {
        $('saveMsg').textContent = `読み込めませんでした：${(e as Error).message}`;
      }
    };
  }
  ($('close') as HTMLButtonElement).onclick = () => { $('modal').classList.add('hidden'); render(); };
}

// ---------------- タイトル：続きから／最初から（男女の選択は第5段階） ----------------
function openTitle() {
  const t = $('title');
  t.innerHTML = `<div class="board"><div class="smudge" aria-hidden="true"><i class="erase e1"></i><i class="streak s1"></i><i class="dust"></i></div>
    <h1>高校バレー監督ゲーム</h1>
    ${saved ? `<div class="subt">セーブ：${season.year}年目 ${season.date.month}月${season.date.day}日</div>` : ''}
    <div class="btns">${saved ? '<button id="tCont" class="pill red">続きから</button>' : ''}<button id="tNew" class="pill${saved ? ' ghost' : ' red'}">最初から</button></div></div>`;
  t.classList.remove('hidden');
  if (saved) ($('tCont') as HTMLButtonElement).onclick = () => { enterFullscreen(); t.classList.add('hidden'); log.push(`続きから（${season.year}年目 ${season.date.month}月${season.date.day}日）`); render(); nextModal(); };
  ($('tNew') as HTMLButtonElement).onclick = () => {
    enterFullscreen();
    if (saved) { startOver(); return; }
    openNewGame();
  };
}
openTitle();
registerServiceWorker();
