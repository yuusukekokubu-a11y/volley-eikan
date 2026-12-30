import { describe, expect, it } from 'vitest';
import { countWin, emptyLibrary } from '../src/grow/books';
import { BOOKS, FEATS, GOLD_FEATS } from '../src/grow/constants';
import { featOk, learnFromMatch, learnGold, type Lines } from '../src/grow/feats';
import { canLearn, canUseBook, GOLDS, LEARNABLE, learnPool, PERSONALITIES } from '../src/grow/learn';
import { deserialize, MIGRATIONS, SAVE_VERSION, serialize } from '../src/grow/save';
import { Career } from '../src/grow/career';
import { enroll } from '../src/grow/roster';
import { makeSchoolPlayers } from '../src/grow/school';
import { Rng } from '../src/sim/rng';
import { runMatch } from '../src/grow/matchplay';
import { makeBench, makePlayer, makeTeam } from '../src/sim/sample';
import { TRAITS } from '../src/sim/traits';
import type { Player, Role, Squad } from '../src/sim/types';

const player = (role: Role, traits: string[] = [], id = 'P'): Player => ({ ...makePlayer(new Rng(3), id, 1, role, 'male', 50), traits });
const line = (role: Role, feats: Lines[string]['feats']): Lines[string] => ({ sets: 2, roles: { [role]: 2 }, kills: 0, blockPoints: 0, aces: 0, feats });
const squad = (seed: number): Squad => { const sq: Squad = { players: [], captainId: null }; const r = new Rng(seed); enroll(sq, -1, 'male', r); enroll(sq, 0, 'male', r); return sq; };

describe('特能を覚える候補', () => {
  it('◎は◯を、金特は元の青を持つ選手だけ。エースの風格は元の青が要らない', () => {
    expect(canLearn(player('OH'), 'jumpFloatPro')).toBe(false);
    expect(canLearn(player('OH', ['jumpFloat']), 'jumpFloatPro')).toBe(true);
    expect(canLearn(player('S'), 'jumpSetPro')).toBe(false);
    expect(canLearn(player('S', ['jumpSetOk']), 'jumpSetPro')).toBe(true);
    expect(canLearn(player('OH'), 'ironWall')).toBe(false);
    expect(canLearn(player('OH', ['killBlock']), 'ironWall')).toBe(true);
    expect(canLearn(player('MB'), 'aceAura')).toBe(true);
    expect(canUseBook(player('MB'), 'aceAura')).toBe(false);
    expect(canUseBook(player('OP'), 'aceAura')).toBe(true);
  });
  it('リベロにサーブの特能は出ない。解禁型は位置に合うものだけ、合宿では決めた能力の練習で出る', () => {
    const l = learnPool(player('L'), ['technique', 'power']).map(t => t.id);
    for (const id of ['jumpFloat', 'spikeServe', 'weakSnipe', 'backAttack', 'dump']) expect(l).not.toContain(id);
    expect(learnPool(player('OH'), ['jump']).filter(t => t.kind === 'unlock').map(t => t.id)).toEqual(['backAttack']);
    expect(learnPool(player('MB'), ['speed']).map(t => t.id)).toContain('broad');
  });
  it('後から覚えられる特能（青・解禁型）には、すべて試合の活躍の条件がある。金特も同じ', () => {
    expect(Object.keys(FEATS).sort()).toEqual(LEARNABLE.map(t => t.id).sort());
    expect(Object.keys(GOLD_FEATS).sort()).toEqual(GOLDS.map(t => t.id).sort());
  });
  it('個性の組は、緑の全部と、技巧派・力任せ・全力・サボり屋。どれも2つずつ', () => {
    expect(PERSONALITIES.every(x => x.length === 2)).toBe(true);
    const all = Object.values(TRAITS).filter(t => t.kind === 'style' || (t.kind === 'stat' && t.color === 'other')).map(t => t.id);
    expect(PERSONALITIES.flat().sort()).toEqual(all.sort());
  });
});

describe('試合の活躍', () => {
  it('条件：本数・なし・位置・チームのブロック・割合・勝ち', () => {
    const own: Lines = { P: line('MB', { block: 3, netTouch: 1, assist: 20, assistFree: 15, pts: 15 }) };
    expect(featOk(FEATS.netSense, 'P', own, true)).toBe(false);
    expect(featOk(GOLD_FEATS.ironWall, 'P', own, true)).toBe(true);
    expect(featOk(FEATS.courseRead, 'P', own, true)).toBe(false);
    expect(featOk(FEATS.setEye, 'P', own, true)).toBe(false);
    expect(featOk(FEATS.command, 'P', own, true)).toBe(false);
    expect(featOk(FEATS.command, 'P', { P: { ...own.P, blockPoints: 20 } }, true)).toBe(true);
    expect(featOk(GOLD_FEATS.aceAura, 'P', own, false)).toBe(false);
    expect(featOk(GOLD_FEATS.aceAura, 'P', own, true)).toBe(true);
  });
  it('1試合で覚えるのは多くて1つ。金特は元の青を持つ選手だけが、まれに覚える', () => {
    let blue = 0, gold = 0;
    const feats = { block: 5, tip: 3, direct: 2, quick: 8, chase: 2, digHard: 12 };
    for (let s = 1; s <= 400; s++) {
      const a = player('MB', ['killBlock'], 'a'), b = player('MB', [], 'b');
      const own: Lines = { a: line('MB', feats), b: line('MB', feats) };
      const got = learnFromMatch(new Rng(s), [a, b], own, true);
      expect(got.length).toBeLessThanOrEqual(1);
      blue += got.length;
      const g = learnGold(new Rng(s + 1000), [a, b], own, true);
      for (const x of g) { gold++; expect(x.player.traits).toContain(x.traitId); expect(x.traitId === 'ironWall' ? x.player.id : 'a').toBe('a'); }
    }
    expect(blue).toBeGreaterThan(80);
    expect(gold).toBeGreaterThan(4);
    expect(gold).toBeLessThan(60);
  });
  it('試合の記録の活躍の数は、通算成績の数と合う', () => {
    const m = runMatch({ gender: 'male', bestOf: 3, seed: 5, teams: { A: makeTeam(1, 'A', 'male', 55), B: makeTeam(2, 'B', 'male', 55) }, bench: { A: makeBench(1, 'A', 'male', 55), B: makeBench(2, 'B', 'male', 55) } });
    for (const l of Object.values(m.lines)) {
      expect(l.feats?.kills ?? 0).toBe(l.kills);
      expect(l.feats?.block ?? 0).toBe(l.blockPoints);
      expect(l.feats?.ace ?? 0).toBe(l.aces);
      expect(l.feats?.pts ?? 0).toBe(l.kills + l.blockPoints + l.aces);
    }
  });
});

describe('特能の本', () => {
  it('5勝するごとに3冊が入れ替わり、まれに金特の本が1冊足される', () => {
    let gold = 0;
    for (let s = 1; s <= 300; s++) {
      const lib = emptyLibrary(), rng = new Rng(s);
      for (let i = 0; i < 4; i++) countWin(lib, rng);
      expect(lib.shelf).toEqual([]);
      countWin(lib, rng);
      const g = lib.shelf.filter(id => GOLDS.some(t => t.id === id)).length;
      expect(new Set(lib.shelf).size).toBe(BOOKS.shelf + g);
      gold += g;
    }
    expect(gold).toBeGreaterThan(4);
    expect(gold).toBeLessThan(35);
  });
  it('買うとお金が減って持っている本に入り、使うと選んだ選手が必ず覚える。使えない選手には使えない', () => {
    const c = new Career({ seed: 3, squad: squad(3), events: [] });
    const s = c.season;
    s.library.shelf = ['tenacity', 'aceAura'];
    s.money = 100000;
    s.buyBook('tenacity');
    expect(s.money).toBe(80000);
    expect(s.library).toMatchObject({ owned: ['tenacity'], shelf: ['aceAura'] });
    expect(() => s.buyBook('aceAura')).toThrow('お金');
    const p = s.bookTargets('tenacity')[0];
    // 次の年度・セーブにも引き継ぐ
    const back = deserialize(serialize(c), { events: [] });
    expect(back.season.library).toBe(back.library);
    expect(back.library.owned).toEqual(['tenacity']);
    expect(s.useBook('tenacity', p.id).text).toContain('ねばり');
    expect(p.traits).toContain('tenacity');
    expect(s.library.owned).toEqual([]);
    s.library.owned.push('tenacity');
    expect(() => s.useBook('tenacity', p.id)).toThrow();
  });
  it('前の版のセーブは、本のない形で読める', () => {
    const c = new Career({ seed: 4, squad: squad(4), events: [] });
    const f = JSON.parse(serialize(c));
    f.version = 4; delete f.career.library;
    expect(SAVE_VERSION).toBe(5);
    expect(MIGRATIONS[4]).toBeDefined();
    expect(deserialize(JSON.stringify(f), { events: [] }).season.library).toEqual(emptyLibrary());
  });
});

describe('相手校の特能', () => {
  it('強い学校ほど解禁型を持ちやすく、金特は名門からだけ。◎は◯の代わりになる', () => {
    const at = (strength: number) => Array.from({ length: 40 }, (_, i) => makeSchoolPlayers({ id: 'x', strength }, 'male', i + 1, 1)).flat();
    const share = (ps: Player[], ids: string[]) => ps.filter(p => p.traits.some(t => ids.includes(t))).length / ps.length;
    const gold = GOLDS.map(t => t.id);
    const low = at(38), mid = at(56), top = at(72);
    expect(share(low, ['jumpFloat'])).toBeLessThan(share(top, ['jumpFloat', 'jumpFloatPro', 'magicBall']));
    expect(share(low, ['backAttack'])).toBeLessThan(share(top, ['backAttack']));
    expect(share(low, gold)).toBe(0);
    expect(share(mid, gold)).toBe(0);
    expect(share(top, gold)).toBeGreaterThan(0.02);
    for (const p of top) expect(p.traits.includes('jumpFloat') && p.traits.includes('jumpFloatPro')).toBe(false);
  });
});
