/** What his trips say about seats: counted, nothing before three trips. */
import { describe, expect, it } from 'vitest';
import { seatOrSoon, seatPattern, standGrid, startHome, waysNow } from './index.ts';
import type { Ctx, TripRecord } from './index.ts';
import { addDays } from './time.ts';
import { at, REAL, settings, THU } from './testkit.ts';

const c: Ctx = { tt: REAL, date: THU, now: at('18:09'), settings };
const rec = (date: string, more: Partial<TripRecord> = {}): TripRecord => ({
  id: `${date}-home`, date, dir: 'home', kind: 'direct', trains: [{ tripId: '99047', dep: at('18:15'), from: 'DIGH' }], mainDep: at('18:15'), mainFrom: 'DIGH', reachedAt: at('19:01'), delayMin: 0, seat: 'seat', sameTrain: null, ...more,
});
const Q = { dir: 'home' as const, mainFrom: 'DIGH', mainDep: at('18:15'), tripId: '99047' };
const three = [rec('2026-12-21', { seatAt: 'NEU', stood: 24, downs: ['NEU', 'TAPG'] }), rec('2026-12-22', { seatAt: 'NEU', stood: 26 }), rec('2026-12-23', { seat: 'standing', stood: 41, downs: ['NEU'] })];

describe('where seats get free', () => {
  it('no answer before three trips', () => {
    const p = seatPattern(three.slice(0, 2), Q, c);
    expect(p).toMatchObject({ n: 2, ready: false, best: null, stood: null });
    expect(p.rows.find((r) => r.at === 'NEU')!.seats).toBe(2);
  });
  it('every stop of the train is a row', () => {
    const p = seatPattern(three, Q, c);
    expect(p).toMatchObject({ n: 3, ready: true, none: 1, best: { at: 'NEU', n: 2 }, stood: 30 });
    expect(p.rows.map((r) => r.at)).toEqual(['DIGH', 'AIRL', 'RABE', 'GNSL', 'KPHN', 'TAPG', 'JNJ', 'NEU', 'SWDV', 'BEPR', 'KHAG', 'MANR']);
    expect(p.rows.filter((r) => r.downs).map((r) => [r.at, r.downs])).toEqual([['TAPG', 1], ['NEU', 2]]);
  });
  it('one seat at a station is no pattern, and other trains do not count', () => {
    expect(seatPattern([rec('2026-12-21', { seatAt: 'NEU' }), rec('2026-12-22', { seatAt: 'TAPG' }), rec('2026-12-23', { seat: 'standing' })], Q, c).best).toBeNull();
    expect(seatPattern(three, { ...Q, mainDep: at('18:39'), tripId: '99049' }, c).n).toBe(0);
    expect(seatPattern(three, { ...Q, dir: 'office' }, c).n).toBe(0);
  });
  it('after a missed stop the long train counts, not the one that brought him back', () => {
    const back = rec('2026-12-20', { seatAt: 'NEU', trains: [{ tripId: '99047', dep: at('18:15'), from: 'DIGH' }, { tripId: '98192', dep: at('19:09'), from: 'PNVL' }], overshot: 'KLMG', out: 'stuck' });
    expect(seatPattern([...three, back], { ...Q, mainDep: 1 }, c).n).toBe(4);
  });
});

describe('which day is easier', () => {
  const fridays = [0, 7, 14].map((n) => addDays('2026-12-04', n));
  const six = fridays.map((d) => rec(d, { stood: 41, seat: 'standing' })), late = fridays.map((d, i) => rec(d, { mainDep: at('18:39'), stood: 6 + i }));
  it('a grid with a gap where he never took the train', () => {
    const g = standGrid([...six, ...late, rec('2026-12-22', { stood: 20 })], 'home');
    expect(g.rows).toEqual([{ mainDep: at('18:15'), mainFrom: 'DIGH', days: [null, 20, null, null, 41] }, { mainDep: at('18:39'), mainFrom: 'DIGH', days: [null, null, null, null, 7] }]);
    expect(g.tip).toEqual({ day: 5, dep: at('18:39'), stood: 7, than: at('18:15'), thanStood: 41 });
  });
  it('no tip from two trips, or for a few minutes', () => {
    expect(standGrid([...six, ...late.slice(1)], 'home').tip).toBeNull();
    expect(standGrid([...six, ...fridays.map((d) => rec(d, { mainDep: at('18:39'), stood: 33 }))], 'home').tip).toBeNull();
    expect(standGrid(six, 'office')).toEqual({ rows: [], tip: null });
  });
});

it('stand a bit, or go to Thane for a seat', () => {
  const w = waysNow(startHome(c, true), 'home', c), soon = w[0]!.option, seat = w[1]!.option;
  expect(seatOrSoon(three.slice(1), soon, seat, c)).toBeNull();
  expect(seatOrSoon(three, soon, null, c)).toBeNull();
  expect(seatOrSoon(three, soon, seat, c)).toMatchObject({ soon: { stand: 30, sit: 11, at: 'NEU' }, seat: { ride: 5, wait: 17, sit: 47 }, later: 25 });
});
