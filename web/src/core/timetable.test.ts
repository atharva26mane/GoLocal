import { describe, expect, it } from 'vitest';
import { diffTimetable, filterTimetable, trainsRunningNow, usualPlan } from './index.ts';
import type { Timetable } from './index.ts';
import { at, edit, FULL, HAND, PLAN, rawFile, settings, shift, show, SUN, THU } from './testkit.ts';

type Raw = Record<string, unknown>;
const WHEN = '2026-12-24T01:00:00.000Z';
const read = (raw: unknown) => filterTimetable(raw, WHEN);
const plus = (...r: unknown[]) => read([...rawFile(), ...r]).trips;

describe('filterTimetable', () => {
  it('keeps the trains he needs, without extra fields', () => {
    expect(FULL).toMatchObject({ v: 1, source: 'web', fetchedAt: WHEN, etag: '"abc"' });
    expect(FULL.trips.every((t) => t.line === 'trans' || t.line === 'harbour')).toBe(true);
    const ids = FULL.trips.map((t) => t.id);
    expect(ids).toContain('98029');
    for (const no of ['90001', 'M1', '98999']) expect(ids).not.toContain(no);
    const t = FULL.trips.find((x) => x.id === '98029')!;
    expect(Object.keys(t).sort()).toEqual(['days', 'direction', 'id', 'line', 'stops', 'type']);
    expect(t.stops[0]![0]).toBe('CSMT');
    expect(t.stops.find((s) => s[0] === 'KLMG')).toEqual(['KLMG', at('7:23'), null, 1]);
    expect('etag' in read(rawFile())).toBe(false);
    expect(FULL.trips.map((x) => x.stops[0]![1])).toEqual(FULL.trips.map((x) => x.stops[0]![1]).sort((a, b) => a - b));
    expect(show(usualPlan({ tt: FULL, date: THU, settings }))).toBe(PLAN);
  });
  it('survives a JSON round trip', () => { expect(JSON.parse(JSON.stringify(FULL))).toEqual(FULL); });
  const good: Raw = { id: 'G', line: 'trans', type: 'Slow', direction: 'up', stops: [['PNVL', 1000], ['DIGH', 1050]], days: [1] };
  it.each<[string, unknown]>([
    ['null', null], ['text', 'x'], ['a number', 4], ['a list', []], ['nothing in it', {}], ['no stops', { ...good, stops: undefined }], ['one stop', { ...good, stops: [['PNVL', 1000]] }],
    ['times going back', { ...good, stops: [['PNVL', 1000], ['DIGH', 990]] }], ['same time twice', { ...good, stops: [['PNVL', 1000], ['DIGH', 1000]] }],
    ['text time', { ...good, stops: [['PNVL', '1000'], ['DIGH', 1050]] }], ['half minutes', { ...good, stops: [['PNVL', 1000.5], ['DIGH', 1050]] }],
    ['time too big', { ...good, stops: [['PNVL', 1000], ['DIGH', 1801]] }], ['time below 0', { ...good, stops: [['PNVL', -1], ['DIGH', 1050]] }],
    ['broken stop', { ...good, stops: [['PNVL', 1000], null] }], ['no days', { ...good, days: [] }], ['strange days', { ...good, days: ['Mon', 9] }], ['no direction', { ...good, direction: 'left' }],
    ['no id', { ...good, id: null }], ['line missing', { ...good, line: undefined }],
  ])('skips a broken record: %s', (_n, r) => { expect(plus(r)).toHaveLength(FULL.trips.length); });
  it('keeps a good one, and cleans small things', () => {
    const t = plus({ ...good, id: 77, type: '', note: '  Ladies Special ', days: [3, 1, 1, 9], stops: [['PNVL', 1000, null, '7'], ['NEU', 1023, 1022, '10A', 'RIGHT'], ['DIGH', 1050, 1060, null, 'UP']] }).find((x) => x.id === '77');
    expect(t).toEqual({ id: '77', line: 'trans', type: 'Slow', direction: 'up', note: 'Ladies Special', days: [1, 3], stops: [['PNVL', 1000, null, 7], ['NEU', 1023, 1022, null, 'RIGHT'], ['DIGH', 1050]] });
  });
  it('the same number twice only for different days', () => {
    expect(plus(good, { ...good, stops: [['PNVL', 1001], ['DIGH', 1050]] }).filter((t) => t.id === 'G')).toHaveLength(1);
    expect(plus(good, { ...good, days: [0] }).filter((t) => t.id === 'G')).toHaveLength(2);
  });
  it.each<[string, unknown]>([['null', null], ['an object', { trains: [] }], ['text', '<html>'], ['empty list', []]])('throws on %s', (_n, raw) => { expect(() => read(raw)).toThrow(); });
  it('throws when there are too few trains, or too many broken ones', () => {
    expect(() => read(HAND.trips)).toThrow(/too small/);
    expect(() => read(rawFile().filter((r) => (r as Raw).line !== 'harbour'))).toThrow(/KLMG to (PNVL|NEU)/);
    expect(() => read(rawFile().filter((_, i) => i % 3 === 0))).toThrow(/too small/);
    expect(() => read([...rawFile(), ...Array.from({ length: 200 }, () => ({ ...good, stops: 'soon' }))])).toThrow(/broken/);
  });
});

describe('diffTimetable', () => {
  const next = edit(HAND, (t) => (t.id === '99018' ? shift(t, -3) : t.id === '99049' ? null : t));
  it('tells what moved and what is gone', () => {
    expect(diffTimetable(HAND, next, ['98029', '99018', '99049', 'unknown'])).toEqual([
      { tripId: '99018', from: 'PNVL', oldDep: at('7:43'), newDep: at('7:40') }, { tripId: '99049', from: 'TNA', oldDep: at('18:34'), newDep: null }]);
    expect(diffTimetable(HAND, next, [{ tripId: '99018', from: 'KLMG' }])).toEqual([{ tripId: '99018', from: 'KLMG', oldDep: at('7:48'), newDep: at('7:45') }]);
  });
  it('full runs instead of short ones are no change', () => {
    expect(diffTimetable(HAND, FULL, HAND.trips.map((t) => t.id))).toEqual([]);
    expect(diffTimetable(FULL, FULL, FULL.trips.map((t) => t.id))).toEqual([]);
    expect(diffTimetable(FULL, edit(FULL, (t) => (t.id === '98029' ? shift(t, 2) : t)), ['98029'])).toEqual([{ tripId: '98029', from: 'KLMG', oldDep: at('7:23'), newDep: at('7:25') }]);
  });
  it('a train that does not stop there any more counts as gone', () => {
    const skip = edit(HAND, (t) => (t.id === '99018' ? { ...t, stops: t.stops.slice(1) } : t));
    expect(diffTimetable(HAND, skip, [{ tripId: '99018', from: 'PNVL' }])[0]!.newDep).toBeNull();
  });
});

describe('trainsRunningNow', () => {
  it('trains on the way at this minute', () => {
    const l = trainsRunningNow(HAND, THU, at('7:50'));
    expect(l).toContainEqual({ tripId: '99018', line: 'trans', from: 'PNVL', to: 'TNA', dep: at('7:43') });
    expect(l.some((x) => x.tripId === '98029')).toBe(false);
    expect(trainsRunningNow(HAND, THU, at('3:00'))).toEqual([]);
    const sunday = trainsRunningNow(HAND, SUN, at('5:50')).map((x) => x.tripId);
    expect(sunday).not.toContain('99008');
    expect(trainsRunningNow({ ...HAND, trips: [] } as Timetable, THU, 500)).toEqual([]);
  });
});
