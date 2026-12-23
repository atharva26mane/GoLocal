import { describe, expect, it } from 'vitest';
import type { PlaceCheck, Session } from './types.ts';
import type { Evaluation } from './params.ts';
import { distance, judgePlace, placeCheckDue, STATION_POS, travelled } from './places.ts';
import { chooseOption, eveningOptions, startHome, startOffice } from './index.ts';
import { at, ctx, evalOf, report, liveMap, THU, FRI } from './testkit.ts';

const K = STATION_POS.KLMG!, P = STATION_POS.PNVL!;
/** so many metres north of it */
const north = (p: { lat: number; lng: number }, m: number) => ({ ok: true, lat: p.lat + m / 111194.93, lng: p.lng, acc: 20 });

describe('judgePlace', () => {
  it('distance', () => {
    expect(distance(K, K)).toBe(0);
    expect(distance(K, P)).toBeGreaterThan(3000);
    expect(distance(K, P)).toBeLessThan(3700);
    expect(distance(K, P)).toBeCloseTo(distance(P, K), 6);
  });
  it.each([[0, 'still'], [899, 'still'], [901, 'unknown'], [1499, 'unknown'], [1501, 'left'], [20000, 'left']] as const)('%i m', (m, r) => {
    for (const c of Object.keys(STATION_POS)) expect(judgePlace(north(STATION_POS[c]!, m), c)).toBe(r);
  });
  it('bad fixes are unknown', () => {
    const good = north(K, 0);
    expect(judgePlace({ lat: K.lat, lng: K.lng }, 'KLMG')).toBe('still');
    expect(judgePlace({ ...good, acc: 800 }, 'KLMG')).toBe('still');
    for (const f of [null, undefined, {}, 'x', { ok: false, why: 'timeout' }, { ...good, ok: false }, { ...good, acc: 801 }, { ...good, acc: NaN }, { ...good, acc: -1 }, { ...good, lat: NaN }, { ...good, lat: 91 }, { ...good, lng: 181 }, { ...good, lat: '19' }, { lat: 0, lng: 0 }]) expect(judgePlace(f as never, 'KLMG')).toBe('unknown');
    for (const s of ['VSH', '', 'toString', undefined]) expect(judgePlace(good, s as never)).toBe('unknown');
  });
});

const c = (now: number) => ctx(now);
const office = startOffice(c(at('7:05')));
const due = (s: Session, now: number, places: PlaceCheck[] = [], live = {}) => placeCheckDue(s, evalOf(s, ctx(now, { live })), places, now);
const check = (tripId: string, station: string, result: PlaceCheck['result'], more: Partial<PlaceCheck> = {}): PlaceCheck => ({ date: THU, tripId, station, result, at: 447, ...more });

describe('placeCheckDue', () => {
  it('4 min after each departure, while on the train', () => {
    const got: string[] = [];
    for (let t = at('6:50'); t < at('9:30'); t++) { const d = due(office, t); if (d) got.push(`${t} ${d.tripId} ${d.station} ${d.at}`); }
    expect(got[0]).toBe('447 98029 KLMG 447');
    expect(got.filter((x) => x.includes('98029'))).toHaveLength(2);
    expect(got.filter((x) => x.includes('99018'))[0]).toBe('467 99018 PNVL 467');
    expect(got.at(-1)).toBe(`${at('8:31')} 99018 PNVL 467`);
  });
  it('moves with the delay', () => {
    const live = (now: number) => liveMap(report('98029', 6, now));
    expect(due(office, at('7:28'), [], live(at('7:28')))).toBeNull();
    expect(due(office, at('7:33'), [], live(at('7:33')))).toEqual({ tripId: '98029', station: 'KLMG', at: at('7:33') });
  });
  it('once per leg and day', () => {
    for (const r of ['left', 'still', 'unknown'] as const) expect(due(office, 447, [check('98029', 'KLMG', r)])).toBeNull();
    expect(due(office, 470, [check('98029', 'KLMG', 'left')])).toMatchObject({ tripId: '99018' });
    expect(due(office, 447, [check('98029', 'KLMG', 'left', { date: FRI })])).toMatchObject({ tripId: '98029' });
    expect(due(office, 447, [check('98031', 'KLMG', 'left')])).toMatchObject({ tripId: '98029' });
  });
  it('not when he has answered, chooses or is done', () => {
    expect(due(office, 447, [check('98029', 'KLMG', 'still', { answer: 'on' })])).toBeNull();
    expect(due({ ...office, seat: 'standing' }, 470)).toBeNull();
    expect(due({ ...office, sameTrain: 'same' }, 447)).toBeNull();
    expect(due({ ...office, sameTrain: 'same' }, 470)).toMatchObject({ tripId: '99018' });
    expect(due({ ...office, done: true }, 447)).toBeNull();
    for (const n of ['missed', 'gone'] as const) expect(due({ ...office, needChoice: n }, 447)).toBeNull();
    expect(due({ ...office, needChoice: 'late' }, 447)).toMatchObject({ tripId: '98029' });
    expect(due({ ...office, needChoice: 'late' }, 470)).toBeNull();
  });
  it('odd input', () => {
    const e = evalOf(office, c(447));
    expect(placeCheckDue(null, e, [], 447)).toBeNull();
    expect(placeCheckDue({ ...office, option: null }, e, [], 447)).toBeNull();
    expect(placeCheckDue(office, null, [], 447)).toBeNull();
    expect(placeCheckDue(office, { ...e, legs: [] } as Evaluation, [], 447)).toBeNull();
    expect(placeCheckDue(office, e, [], NaN)).toBeNull();
    for (const p of [null, undefined, 'x', [null]]) expect(placeCheckDue(office, e, p as never, 447)).toMatchObject({ tripId: '98029' });
  });
  it('evening and midnight', () => {
    const h = startHome(c(at('18:00'))), o = eveningOptions({ ...c(at('18:00')), leftAt: at('18:00') }).direct!;
    const s = chooseOption(h, o, at('18:00')), l = o.legs[0]!;
    expect(due(s, l.dep + 3)).toBeNull();
    expect(due(s, l.dep + 4)).toEqual({ tripId: l.tripId, station: l.from, at: l.dep + 4 });
    const night: Session = { ...s, option: { ...o, legs: [{ ...l, dep: 1438, arr: 1475 }] } };
    const e = { legs: [{ dep: 1438, arr: 1475, delay: 0, source: 'none' }] } as unknown as Evaluation;
    expect(placeCheckDue(night, e, [], 2)).toEqual({ tripId: l.tripId, station: l.from, at: 1442 });
  });
});

describe('travelled', () => {
  const A = (r: PlaceCheck['result'], m: Partial<PlaceCheck> = {}) => check('98029', 'KLMG', r, m), B = (r: PlaceCheck['result'], m: Partial<PlaceCheck> = {}) => check('99018', 'PNVL', r, { at: 467, ...m });
  it.each<[string, PlaceCheck[], boolean]>([
    ['location off', [], true],
    ['left both', [A('left'), B('left')], true],
    ['only unknown', [A('unknown'), B('unknown')], true],
    ['stayed at home: Panvel looks "left" from there', [A('still'), B('left')], false],
    ['stayed at home, last unknown', [A('still'), B('unknown')], false],
    ['stayed at Panvel', [A('left'), B('still')], false],
    ['only the first look', [A('still')], false],
    ['said "I am on it"', [A('still', { answer: 'on' }), B('left')], true],
    ['said it on the last one', [A('still'), B('still', { answer: 'on' })], true],
    ['on the first, stayed at Panvel', [A('still', { answer: 'on' }), B('still')], false],
    ['missed the last', [A('left'), B('still', { answer: 'missed' })], false],
    ['another day', [A('still', { date: FRI })], true],
    ['another train', [check('98031', 'KLMG', 'still')], true],
    ['newer look wins, any order', [A('left', { at: 450 }), A('still', { at: 447 })], true],
    ['answer wins over a newer look', [A('still', { at: 450 }), A('still', { at: 447, answer: 'on' })], true],
  ])('%s', (_n, places, r) => { expect(travelled(office, places)).toBe(r); expect(travelled(office, [...places].reverse())).toBe(r); });
  it('seat answer, no plan, broken list', () => {
    expect(travelled({ ...office, seat: 'seat' }, [A('still')])).toBe(true);
    expect(travelled({ ...office, sameTrain: 'changed' }, [A('still')])).toBe(true);
    expect(travelled({ ...office, option: null }, [])).toBe(false);
    expect(travelled(null, [])).toBe(false);
    for (const p of [null, undefined, 'x', [null, {}]]) expect(travelled(office, p as never)).toBe(true);
  });
});
