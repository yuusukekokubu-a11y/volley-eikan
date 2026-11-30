import { describe, expect, it } from 'vitest';
import { Career } from '../src/grow/career';
import { PREFECTURES, prefectureById } from '../src/grow/prefectures';
import { enroll } from '../src/grow/roster';
import { deserialize, serialize } from '../src/grow/save';
import { makeNationals, makePrefecture } from '../src/grow/school';
import { finishStep, leadManager, useQuickBouts, type Season } from '../src/grow/season';
import { Rng } from '../src/sim/rng';
import type { Squad } from '../src/sim/types';
useQuickBouts();

function squad(seed: number): Squad {
  const sq: Squad = { players: [], captainId: null };
  const rng = new Rng(seed);
  enroll(sq, -1, 'male', rng);
  enroll(sq, 0, 'male', rng);
  return sq;
}
function playYear(s: Season) {
  for (let g = 0; g < 1500 && !s.over; g++) {
    if (s.pendingMatch) { s.playMatch(); continue; }
    if (s.skillOffer) { s.answerSkill(null); continue; }
    while (s.pending) s.choose(0);
    if (s.matchChoices) { s.chooseMatch(0); continue; }
    if (s.matchInvite) { s.answerInvite(false); continue; }
    finishStep(s, s.useCard(s.firstUsable()));
  }
}

describe('県と学校の名前', () => {
  it('47都道府県があり、県内の31校の名前はその県の地名から作る（かぶらない）', () => {
    expect(PREFECTURES).toHaveLength(47);
    expect(new Set(PREFECTURES.map(p => p.id)).size).toBe(47);
    for (const p of PREFECTURES) {
      const schools = makePrefecture(3, p.id);
      expect(schools).toHaveLength(31);
      expect(new Set(schools.map(x => x.name)).size).toBe(31);
      for (const sc of schools) expect(p.places.some(pl => sc.name.startsWith(pl))).toBe(true);
    }
  });

  it('本戦の相手は、ほかの県の地名と県の名前', () => {
    const nat = makeNationals(new Rng(2), 31, new Set(), 'osaka');
    expect(nat).toHaveLength(31);
    expect(nat.some(x => x.name.includes('（大阪）'))).toBe(false);
    expect(new Set(nat.map(x => x.name)).size).toBe(31);
  });

  it('学校の名前は最初に付け、後で変えられる。大会の山にもその名前が出る。県の地名で相手校ができる', () => {
    const c = new Career({ seed: 5, squad: squad(5), events: [], school: { name: '桜坂高校', prefectureId: 'kochi' } });
    const kochi = prefectureById('kochi').places;
    expect(c.schools.every(sc => kochi.some(pl => sc.name.startsWith(pl)))).toBe(true);
    c.rename('  新・桜坂高校 ');
    expect(c.school.name).toBe('新・桜坂高校');
    expect(() => c.rename('   ')).toThrow();
    const s = c.season;
    for (let g = 0; g < 400 && !s.tournaments.interhighPrelim; g++) {
      if (s.pendingMatch) { s.playMatch(); continue; }
      while (s.pending) s.choose(0);
      if (s.skillOffer) s.answerSkill(null);
      if (s.matchChoices) s.chooseMatch(0);
      if (s.matchInvite) s.answerInvite(false);
      if (!s.tournaments.interhighPrelim) finishStep(s, s.useCard(s.firstUsable()));
    }
    expect(s.tournaments.interhighPrelim!.entries.find(e => e.own)!.name).toBe('新・桜坂高校');
  });
});

describe('マネージャー', () => {
  it('最初は2・3年に1人ずつ（入学式で1年生が入って各学年に1人）。毎年入学式で1人入り、3年の卒業式で抜ける（最大3人）。台詞は一番上の学年', () => {
    const c = new Career({ seed: 7, squad: squad(7), events: [] });
    // 最初は2・3年に1人ずつ。1年生は最初の入学式で入る
    expect(c.staff.managers.map(m => m.enrollYear).sort()).toEqual([-1, 0]);
    expect(leadManager(c.staff)!.enrollYear).toBe(-1);
    playYear(c.season);
    // 卒業式で3年が抜け、入学式で1人入っている
    expect(c.staff.managers.map(m => m.enrollYear).sort()).toEqual([0, 1]);
    c.nextYear();
    playYear(c.season);
    expect(c.staff.managers.map(m => m.enrollYear).sort()).toEqual([1, 2]);
    expect(c.staff.managers.length).toBeLessThanOrEqual(3);
    expect(leadManager(c.staff)!.enrollYear).toBe(1);
  });
});

describe('セーブ（学校・マネージャー）', () => {
  it('学校の名前・県・マネージャーを保存する。版1のセーブは「自校」・東京都で読める', () => {
    const c = new Career({ seed: 9, squad: squad(9), events: [], school: { name: '青空高校', prefectureId: 'okinawa' } });
    const back = deserialize(serialize(c), { events: [] });
    expect(back.school).toEqual({ name: '青空高校', prefectureId: 'okinawa' });
    expect(back.staff).toEqual(c.staff);
    expect(back.season.school).toBe(back.school);
    const f = JSON.parse(serialize(c));
    delete f.career.school; delete f.career.staff; f.version = 1;
    const old = deserialize(JSON.stringify(f), { events: [] });
    expect(old.school).toEqual({ name: '自校', prefectureId: 'tokyo' });
    expect(old.staff.managers).toHaveLength(1);
  });
});
