import { describe, expect, it } from 'vitest';
import type { Health, LiveTrain } from './types.ts';
import { healthAfter, healthText } from './health.ts';

const r = (reason?: LiveTrain['reason']): LiveTrain => ({ tripId: 'x', ok: !reason, ...(reason ? { reason } : {}), fetchedAt: 1 });
const run = (h: Health | null, date: string, ...rounds: LiveTrain[][]) => rounds.reduce<Health>((x, y) => healthAfter(x, date, y), h as Health);
const bad = [r('error')], ok = [r()], off = [r('offline'), r('offline')];
const MON = '2026-12-21', TUE = '2026-12-22', WED = '2026-12-23', FRI = '2026-12-25', NEXT = '2026-12-28';

describe('healthAfter', () => {
  it('3 bad rounds make a bad day, once', () => {
    expect(run(null, MON, bad, bad)).toEqual({ lastOkDay: null, badDays: [], day: MON, tried: 2, ok: 0 });
    expect(run(null, MON, bad, bad, bad)).toEqual({ lastOkDay: null, badDays: [MON], day: MON, tried: 3, ok: 0 });
    expect(run(null, MON, bad, bad, bad, bad, bad).badDays).toEqual([MON]);
  });
  it.each(['error', 'blocked', 'no-report', 'not-available', 'stale'] as const)('%s counts', (x) => {
    expect(run(null, MON, [r(x)], [r(x), r('offline')], [r(x)]).badDays).toEqual([MON]);
  });
  it('offline and empty rounds do not', () => {
    expect(run(null, MON, off, [], off, bad, off, bad)).toMatchObject({ badDays: [], tried: 2 });
    expect(run(null, MON, off)).toEqual({ lastOkDay: null, badDays: [] });
  });
  it('one good report saves the day and clears the past', () => {
    const h = run(null, MON, bad, bad, bad);
    expect(run(h, TUE, bad, bad, bad, [r('error'), r()])).toEqual({ lastOkDay: TUE, badDays: [], day: TUE, tried: 4, ok: 1 });
    expect(run(h, TUE, ok, bad, bad, bad, bad).badDays).toEqual([]);
  });
  it('a new day starts from 0', () => {
    expect(run(run(null, MON, bad, bad), TUE, bad)).toMatchObject({ badDays: [], tried: 1, day: TUE });
  });
  it('does not change its input', () => {
    const h = Object.freeze({ lastOkDay: null, badDays: Object.freeze([MON]) as unknown as string[] });
    run(h, TUE, bad, bad, bad);
    expect(h.badDays).toEqual([MON]);
  });
  it('broken data and a wrong clock', () => {
    for (const h of [null, undefined, {}, 'x', 5, { badDays: 'x', lastOkDay: 7 }, { badDays: [null, 'y', MON, MON], day: MON, tried: NaN, ok: -3 }]) {
      expect(() => healthAfter(h as never, MON, bad)).not.toThrow();
      expect(healthAfter(h as never, MON, ok)).toMatchObject({ lastOkDay: MON, badDays: [] });
    }
    for (const x of [null, undefined, 'x', [null, undefined]]) expect(healthAfter(null, MON, x as never)).toEqual({ lastOkDay: null, badDays: [] });
    expect(healthAfter({ lastOkDay: '2030-01-01', badDays: ['2030-01-02'] }, MON, bad)).toMatchObject({ lastOkDay: null, badDays: [] });
    expect(healthAfter(null, 'today', bad)).toEqual({ lastOkDay: null, badDays: [] });
  });
  it('the list stays short', () => {
    let h: Health | null = null;
    for (let i = 1; i <= 30; i++) h = run(h, `2026-11-${String(i).padStart(2, '0')}`, bad, bad, bad);
    expect(h!.badDays).toHaveLength(14);
  });
});

describe('healthText', () => {
  const t = (badDays: string[], date: string, lastOkDay: string | null = null) => healthText({ lastOkDay, badDays }, date);
  const since = (x: string) => `Live status has not worked since ${x}. Times are from the timetable.`;
  it('from the second bad day in a row', () => {
    expect(t([MON], TUE)).toBeNull();
    expect(t([MON, TUE], TUE)).toBe(since('Monday'));
    expect(t([MON, TUE], WED)).toBe(since('Monday'));
    expect(t([FRI, NEXT], NEXT)).toBe(since('Friday')); // a weekend in between
    expect(t([MON, TUE, WED, FRI, NEXT], NEXT)).toBe(since('21 Dec'));
  });
  it('days far apart, long ago, or with a good day after them', () => {
    expect(t(['2026-12-01', MON], MON)).toBeNull();
    expect(t([MON, TUE], '2027-01-10')).toBeNull();
    expect(t([MON, TUE], WED, WED)).toBeNull();
    expect(t([MON, TUE], WED, MON)).toBeNull();
    expect(t([MON, TUE], '2026-12-20')).toBeNull();
  });
  it('odd input', () => {
    for (const h of [null, undefined, {}, { badDays: null }, { badDays: [1, 2] }]) expect(healthText(h as never, MON)).toBeNull();
    expect(healthText({ lastOkDay: null, badDays: [MON, TUE] }, 'x')).toBeNull();
  });
});
