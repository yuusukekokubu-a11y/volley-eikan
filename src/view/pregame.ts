// 試合前の画面：部室の壁のホワイトボード。左は作戦ボード（コートにマグネットで選手を並べる）、右はタブ（スタメン・作戦・相手）、下は見せ方と試合開始。
// スタメン・並び・作戦は前の試合の設定を引き継ぐ（Season.matchPlan）。大会の登録は1試合目の後、その大会の間は変えられない。
// 入れ替えは2回押し：マグネットを押して選び、もう1つのマグネットか控えの行を押す。

import { playerFace } from './faceIcon';
import { SQUAD_LIMIT } from '../grow/constants';
import { buildLineup, planOf, replaceLibero, replaceStarter, rotateLineup, swapSlots, type Lineup } from '../grow/lineup';
import { schoolRankName } from '../grow/reputation';
import { checkRegistration, isLibero } from '../grow/school';
import type { Season } from '../grow/season';
import { aceOf } from '../sim/manager';
import { TRAITS } from '../sim/traits';
import type { Player, Tactics } from '../sim/types';
import { abilityRank, nextHtml, SHOW_NAME, type ShowMode, ROW_H, ROW_HEAD_H, TACTIC_NAME, TACTIC_OPTS } from './common';
import { bestRole, bindRows, playerRowHtml, rowHeadHtml, ROLE_SHORT, showPlayerDetail, type RowContext } from './parts/player';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

type Tab = 'squad' | 'reg' | 'tactics' | 'opp' | 'scout';
type Pick = { kind: 'slot'; i: number } | { kind: 'libero' } | null;


export interface PregameHooks {
  season: Season;
  schoolName: string;
  /** 試合開始（登録した選手の ID と見せ方） */
  start: (registered: string[]) => void;
}

/** 作戦ボードのコートの位置：上の段（ネット側）はゾーン4・3・2、下の段はゾーン5・6・1（並びの添え字） */
const FRONT = [3, 2, 1];
const BACK = [4, 5, 0];

export function openPregame(h: PregameHooks) {
  const s = h.season;
  const pm = s.pendingMatch!;
  const all = s.squad.players.filter(p => !p.retired);
  const locked = s.registrationLocked;
  let reg = s.defaultRegistration();
  let tactics: Tactics = { ...s.matchPlan.tactics };
  let lineup: Lineup | null = null;
  let show: ShowMode = s.matchPlan.show ?? 'full';
  let tab: Tab = 'squad';
  /** 選手タブのページ：0はコートの6人とリベロ、1から控え */
  let page = 0;
  let pick: Pick = null;
  const hasScout = s.managerSkills.some(x => x.id === 'dataBunseki');
  const opp = s.opponentLineup();

  /** 登録が変わったら並びを作り直す（今の並びの選手がそろっていればそのまま） */
  const rebuild = () => {
    const ps = all.filter(p => reg.includes(p.id));
    try {
      lineup = buildLineup(ps, lineup ? planOf(lineup.team) : s.matchPlan.lineup, h.schoolName, tactics);
    } catch {
      lineup = null;
    }
  };
  rebuild();

  const regErr = () => (pm.limit ? checkRegistration(all, reg) : null);

  // マグネット：顔のアイコン（チームの色の輪）と、右下に背番号
  const magnet = (p: Player | undefined, role: string, sel: boolean, data: string, zone?: number) => {
    const face = p ? playerFace(p, s.gender, 'A', role === 'L' ? 'L' : undefined) : '';
    return `<button class="pgm ${sel ? 'on' : ''} ${p ? '' : 'empty'} ${face ? 'hasFace' : ''}" ${data}>
      ${zone !== undefined ? `<i class="z">${zone}</i>` : ''}
      <span class="dot">${face ? `<img src="${face}" alt="">` : ''}<b class="num">${p ? p.number : '－'}</b></span><span class="nm">${p ? p.name : ''}</span><span class="rl">${role}</span></button>`;
  };

  const drawCourt = () => {
    const t = lineup?.team;
    const slot = (i: number) => magnet(t?.rotation[i].player, t ? ROLE_SHORT[t.rotation[i].role] : '', pick?.kind === 'slot' && pick.i === i, `data-slot="${i}"`, i + 1);
    $('pgCourt').innerHTML = `
      <div class="court">
        <div class="netline"></div>
        <div class="crow">${FRONT.map(slot).join('')}</div>
        <div class="atk"></div>
        <div class="crow">${BACK.map(slot).join('')}</div>
      </div>
      <div class="pgLib">
        ${magnet(t?.libero, 'L', pick?.kind === 'libero', 'data-lib="1"')}
        <span class="grow1"></span>
        <button class="pill ghost" id="pgRot" ${t ? '' : 'disabled'}>並びを回す</button>
      </div>`;
    for (const b of Array.from($('pgCourt').querySelectorAll<HTMLButtonElement>('button[data-slot]'))) {
      b.onclick = () => tapSlot({ kind: 'slot', i: Number(b.getAttribute('data-slot')) });
    }
    ($('pgCourt').querySelector('button[data-lib]') as HTMLButtonElement).onclick = () => tapSlot({ kind: 'libero' });
    ($('pgRot') as HTMLButtonElement).onclick = () => {
      if (!lineup) return;
      lineup = rotateLineup(lineup);
      pick = null;
      draw();
    };
  };

  /** マグネットを押した：1回目で選び、2回目（別のマグネット）で入れ替え。同じものをもう一度押すと選ぶのをやめる */
  const tapSlot = (p: Exclude<Pick, null>) => {
    if (!lineup) return;
    const a = pick;
    if (!a || JSON.stringify(a) === JSON.stringify(p)) {
      pick = a ? null : p;
      // 選んだら、入れられる控えのページを開く
      if (pick && lineup.bench.length) { tab = 'squad'; if (page === 0) page = 1; }
    } else if (a.kind === 'slot' && p.kind === 'slot') {
      lineup = swapSlots(lineup, a.i, p.i);
      pick = null;
    } else pick = p; // コートとリベロは入れ替えられないので選び直し
    draw();
  };

  /** 控えの行を押した：マグネットを選んでいれば入れ替え、選んでいなければ詳細 */
  const tapBench = (id: string): boolean => {
    if (!lineup || !pick || !lineup.bench.some(p => p.id === id)) return false;
    lineup = pick.kind === 'slot' ? replaceStarter(lineup, pick.i, id) : replaceLibero(lineup, id);
    pick = null;
    draw();
    return true;
  };

  const ownCtx = (p: Player): RowContext => {
    const t = lineup?.team;
    const i = t ? t.rotation.findIndex(x => x.player.id === p.id) : -1;
    const isLib = t?.libero?.id === p.id;
    const inReg = reg.includes(p.id);
    const benchCand = !!pick && !!lineup?.bench.some(b => b.id === p.id);
    const where = i >= 0 ? `コート${i + 1}` : isLib ? 'リベロ' : inReg ? '控え' : '登録外';
    return { mode: 'pregame', where, role: i >= 0 ? t!.rotation[i].role : isLib ? 'L' : undefined, year: s.year, selected: benchCand, dim: !inReg, face: playerFace(p, s.gender, 'A', isLib ? 'L' : undefined) };
  };

  /** 選手タブ：1ページ目はコートの6人とリベロ、「次へ」で控え（入る行の数ずつ） */
  const benchPer = () => Math.max(1, Math.floor(($('pgPane').clientHeight - ROW_HEAD_H) / ROW_H));
  const squadPages = () => 1 + Math.ceil((lineup?.bench.length ?? 0) / benchPer());
  const squadPane = () => {
    const t = lineup?.team;
    let ps: Player[];
    if (page === 0 || !lineup) ps = t ? [...t.rotation.map(x => x.player), ...(t.libero ? [t.libero] : [])] : [];
    else {
      const per = benchPer();
      ps = [...lineup.bench].sort((a, b) => a.number - b.number).slice((page - 1) * per, page * per);
    }
    return `<div class="plist">${rowHeadHtml('pregame')}${ps.map(p => playerRowHtml(p, ownCtx(p))).join('')}</div>`;
  };

  /** 登録タブ（大会の1試合目の前だけ）：部員全員の札。押すと登録に出し入れ */
  const regPane = () => {
    const libs = all.filter(p => reg.includes(p.id) && isLibero(p)).length;
    const over = (bad: boolean, txt: string) => (bad ? `<b class="bad">${txt}</b>` : txt);
    const ps = [...all].sort((a, b) => a.number - b.number);
    return `<div class="pgSum">登録 ${over(reg.length > SQUAD_LIMIT.size || reg.length < 6, `${reg.length}/${SQUAD_LIMIT.size}人`)}（リベロ ${over(libs > SQUAD_LIMIT.libero, `${libs}/${SQUAD_LIMIT.libero}人`)}）</div>
      <div class="regGrid">${ps.map(p => `<button class="regc ${reg.includes(p.id) ? 'on' : ''}" data-reg="${p.id}"><b>${p.number}</b> ${p.name}<small>${ROLE_SHORT[bestRole(p)]}</small></button>`).join('')}</div>`;
  };

  const tacticsPane = () => TACTIC_OPTS.map(o =>
    `<div class="trow"><span class="tl">${o.label}</span>${o.items.map(([v, n]) =>
      `<button class="pill ${tactics[o.key] === v ? 'on' : 'ghost'}" data-k="${o.key}" data-v="${v}">${n}</button>`).join('')}</div>`).join('');

  const oppPane = (which: 'opp' | 'scout') => {
    const ot = opp.team;
    const main = [...ot.rotation.map(x => x.player), ...(ot.libero ? [ot.libero] : [])];
    const ctx = (p: Player): RowContext => {
      const i = ot.rotation.findIndex(x => x.player.id === p.id);
      return { mode: 'opponent', role: i >= 0 ? ot.rotation[i].role : 'L', face: playerFace(p, s.gender, 'B', i >= 0 ? undefined : 'L') };
    };
    // 監督特能「データ分析」：相手の方針・エース・選手の傾向（緑の特能）
    let scout = '';
    if (hasScout) {
      const ace = aceOf(ot);
      const styles = main.flatMap(p => {
        const names = p.traits.map(id => TRAITS[id]).filter(d => d?.kind === 'style').map(d => d!.name);
        return names.length ? [`${p.number}番 ${names.join('・')}`] : [];
      });
      scout = `<div class="scoutBox"><div class="srow"><span class="sl">方針</span>攻撃 ${TACTIC_NAME[ot.tactics.attack]}・ブロック ${TACTIC_NAME[ot.tactics.block]}・レシーブ ${TACTIC_NAME[ot.tactics.receive]}</div>
        <div class="srow"><span class="sl">エース</span>${ace ? `${ace.number}番 ${ace.name}` : '－'}</div>
        <div class="srow"><span class="sl">選手の傾向</span><span>${styles.join('<br>') || '目立った傾向なし'}</span></div></div>`;
    }
    if (which === 'scout') return scout;
    return `<div class="plist">${rowHeadHtml('opponent')}${main.map(p => playerRowHtml(p, ctx(p))).join('')}</div>`;
  };

  const draw = () => {
    $('pgTitle').textContent = pm.title;
    $('pgVs').innerHTML = `${h.schoolName}　対　${pm.opponent.name} <small>${schoolRankName(pm.opponent.strength)}・${abilityRank(pm.opponent.strength)} ${Math.round(pm.opponent.strength)}</small>`;
    $('pgBest').textContent = `${pm.bestOf}セットマッチ`;
    drawCourt();
    const tabs: [Tab, string][] = [['squad', '選手'], ...(pm.limit && !locked ? [['reg', '登録'] as [Tab, string]] : []), ['tactics', '作戦'], ['opp', '相手'], ...(hasScout ? [['scout', '傾向'] as [Tab, string]] : [])];
    $('pgTabs').innerHTML = tabs.map(([k, n]) => `<button class="tab ${tab === k ? 'on' : ''}" data-tab="${k}">${n}</button>`).join('');
    for (const b of Array.from($('pgTabs').querySelectorAll<HTMLButtonElement>('button[data-tab]'))) {
      b.onclick = () => { tab = b.getAttribute('data-tab') as Tab; page = 0; draw(); };
    }
    const pane = $('pgPane');
    if (tab === 'squad') page %= squadPages();
    pane.innerHTML = tab === 'squad' ? squadPane() : tab === 'reg' ? regPane() : tab === 'tactics' ? tacticsPane() : oppPane(tab === 'scout' ? 'scout' : 'opp');
    $('pgNext').innerHTML = tab === 'squad' ? nextHtml(page, squadPages()) : '';
    const nb = $('pgNext').querySelector<HTMLButtonElement>('button[data-next]');
    if (nb) nb.onclick = () => { page = (page + 1) % squadPages(); draw(); };
    if (tab === 'reg') {
      for (const b of Array.from(pane.querySelectorAll<HTMLButtonElement>('button[data-reg]'))) {
        b.onclick = () => {
          const id = b.getAttribute('data-reg')!;
          reg = reg.includes(id) ? reg.filter(x => x !== id) : [...reg, id];
          rebuild();
          draw();
        };
      }
    }
    if (tab === 'squad') {
      bindRows(pane, id => {
        if (tapBench(id)) return;
        // コートの選手の行は、マグネットを押したのと同じ
        const i = lineup?.team.rotation.findIndex(x => x.player.id === id) ?? -1;
        if (pick && i >= 0) { tapSlot({ kind: 'slot', i }); return; }
        const p = all.find(x => x.id === id);
        if (p) showPlayerDetail($('app'), p, ownCtx(p));
      });
    }
    if (tab === 'tactics') {
      for (const b of Array.from(pane.querySelectorAll<HTMLButtonElement>('button[data-k]'))) {
        b.onclick = () => {
          tactics = { ...tactics, [b.getAttribute('data-k')!]: b.getAttribute('data-v') } as Tactics;
          if (lineup) lineup = { ...lineup, team: { ...lineup.team, tactics } };
          draw();
        };
      }
    }
    if (tab === 'opp') {
      bindRows(pane, id => {
        const p = [...opp.team.rotation.map(x => x.player), ...(opp.team.libero ? [opp.team.libero] : []), ...opp.bench].find(x => x.id === id);
        if (p) showPlayerDetail($('app'), p, { mode: 'opponent', face: playerFace(p, s.gender, 'B', opp.team.libero?.id === p.id ? 'L' : undefined) });
      });
    }
    // 下の段：見せ方と試合開始
    // 見せ方（フル／ハイライト／結果のみ）。前の試合の選び方を引き継ぐ
    $('pgShow').innerHTML = (['full', 'highlight', 'result'] as ShowMode[]).map(k =>
      `<button class="pill ${show === k ? 'on' : 'ghost'}" data-show="${k}">${SHOW_NAME[k]}</button>`).join('');
    for (const b of Array.from($('pgShow').querySelectorAll<HTMLButtonElement>('button[data-show]'))) {
      b.onclick = () => { show = b.getAttribute('data-show') as ShowMode; draw(); };
    }
    const ok = !regErr() && !!lineup;
    ($('pgStart') as HTMLButtonElement).disabled = !ok;
    ($('pgStart') as HTMLButtonElement).onclick = () => {
      if (!ok || !lineup) return;
      s.setMatchPlan({ ...s.matchPlan, lineup: planOf(lineup.team), tactics, show });
      $('pregame').classList.add('hidden');
      h.start(reg);
    };
  };

  // 先に出してから描く（控えのページに入る行の数を、画面の高さから数えるため）
  $('pregame').classList.remove('hidden');
  draw();
}
