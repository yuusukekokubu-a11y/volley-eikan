import { describe, expect, it } from 'vitest';
import { LOOK_PARTS, makeLook, partOf } from '../src/sim/look';
import { enroll, graduate } from '../src/grow/roster';
import { makeSchoolPlayers } from '../src/grow/school';
import { MIGRATIONS } from '../src/grow/save';
import { Rng } from '../src/sim/rng';
import type { Squad } from '../src/sim/types';

describe('選手の見た目', () => {
  it('入学した時に、部品の名前で見た目が決まる', () => {
    const sq: Squad = { players: [], captainId: null };
    enroll(sq, 1, 'female', new Rng(3));
    for (const p of sq.players) {
      expect(p.look).toBeDefined();
      expect(LOOK_PARTS.hairFemale.map(x => x.id)).toContain(p.look!.hair);
      expect(LOOK_PARTS.shoes.map(x => x.id)).toContain(p.look!.shoes);
    }
  });

  it('部品を足しても：足す前の版で決めた見た目は変わらず、足した部品は新しい版からだけ出る。ほかの種類もずれない', () => {
    const before = Array.from({ length: 50 }, (_, i) => makeLook(`p${i}`, 'male', 1));
    LOOK_PARTS.shoes.push({ id: 'gold', name: '金', w: 1000, since: 2 });
    try {
      const v1 = Array.from({ length: 50 }, (_, i) => makeLook(`p${i}`, 'male', 1));
      expect(v1).toEqual(before);
      const v2 = Array.from({ length: 50 }, (_, i) => makeLook(`p${i}`, 'male', 2));
      expect(v2.filter(l => l.shoes === 'gold').length).toBeGreaterThan(40);
      // シューズ以外の種類は、版2でも同じ
      v2.forEach((l, i) => expect({ ...l, shoes: '' }).toEqual({ ...before[i], shoes: '' }));
    } finally {
      LOOK_PARTS.shoes.pop();
    }
  });

  it('相手校の選手：その年の版で決まり、年が変われば見た目も変わる', () => {
    const a = makeSchoolPlayers({ id: 's1', strength: 50 }, 'male', 9, 1, 1);
    const b = makeSchoolPlayers({ id: 's1', strength: 50 }, 'male', 9, 1, 1);
    const c = makeSchoolPlayers({ id: 's1', strength: 50 }, 'male', 9, 2, 1);
    expect(a.map(p => p.look)).toEqual(b.map(p => p.look));
    expect(a.map(p => p.look)).not.toEqual(c.map(p => p.look));
  });

  it('卒業生の記録にも見た目を残す（卒業生の名簿の顔）', () => {
    const sq: Squad = { players: [], captainId: null };
    enroll(sq, -2, 'male', new Rng(5));
    const looks = sq.players.map(p => p.look);
    const g = graduate(sq, 1);
    expect(g.length).toBe(looks.length);
    expect(g.map(x => x.look)).toEqual(looks);
  });

  it('知らない部品の名前・持っていない種類は、その種類の1つ目として描く', () => {
    expect(partOf({ shoes: 'unknown' }, 'shoes', 'male')).toBe(LOOK_PARTS.shoes[0].id);
    expect(partOf({}, 'knee', 'male')).toBe('none');
  });

  it('古いセーブ（版3）：読み込んだ時に一度だけ見た目を決めて残す', () => {
    const d = { version: 3, savedAt: '', career: { gender: 'male', season: { squad: { players: [{ id: 'x1' }, { id: 'x2', look: { hair: 'buzz' } }] } } } };
    const out = MIGRATIONS[3](d as never);
    const ps = (out.career as unknown as { season: { squad: { players: { look?: object }[] } } }).season.squad.players;
    expect(out.version).toBe(4);
    expect(ps[0].look).toEqual(makeLook('x1', 'male', 1));
    expect(ps[1].look).toEqual({ hair: 'buzz' });
  });
});
