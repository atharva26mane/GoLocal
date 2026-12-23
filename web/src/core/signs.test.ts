import { describe, expect, it } from 'vitest';
import type { Leg, LiveMap, LiveTrain } from './types.ts';
import { neighbours, noSign } from './signs.ts';
import { seedTimetable as TT } from './seed.ts';
import { findRun, legOf } from './runs.ts';
import { epochOf } from './time.ts';
import { at, edit, HAND, liveMap, report, SAT, SUN, THU } from './testkit.ts';

const leg = (id: string, from: string, to: string, date = THU, tt = TT): Leg => {
  const dep = tt.trips.find((t) => t.id === id)!.stops.find((s) => s[0] === from)![1];
  return legOf(findRun(tt, date, id, from, dep)!, from, to);
};
const none = (tripId: string, now: number, reason: LiveTrain['reason'] = 'no-report', age = 0, date = THU): LiveTrain =>
  ({ tripId, ok: false, reason, fetchedAt: epochOf(date, now - age) });
const A = leg('98029', 'KLMG', 'PNVL'), B = leg('98031', 'KLMG', 'PNVL'), C = leg('99047', 'DIGH', 'KLMG'), D = leg('99049', 'TNA', 'KLMG');
const trip = (id: string) => TT.trips.find((t) => t.id === id)!;

describe('neighbours', () => {
  it.each([[A, at('7:10')], [A, at('7:23')], [B, at('7:20')], [C, at('18:10')], [D, at('18:35')]])('%#: same line and way, on their way, not itself', (l, now) => {
    const n = neighbours(l, TT, THU, now);
    expect(n.length).toBeGreaterThanOrEqual(2);
    expect(n.length).toBeLessThanOrEqual(4);
    const own = trip(l.tripId);
    for (const x of n) {
      const t = trip(x.tripId);
      expect(x.tripId).not.toBe(l.tripId);
      expect([t.line, t.direction, x.line]).toEqual([own.line, own.direction, own.line]);
      expect(x.runStart).toBe(t.stops[0]![1]);
      expect(x.runStart).toBeLessThanOrEqual(now - 6);
      expect(t.stops.at(-1)![1]).toBeGreaterThanOrEqual(now);
    }
  });
  it('trains before and behind the 7:23', () => {
    const deps = neighbours(A, TT, THU, at('7:10')).map((x) => trip(x.tripId).stops.find((s) => s[0] === 'KLMG')![1]);
    expect(deps).toContain(at('7:32'));
    expect(deps.some((d) => d < at('7:23'))).toBe(true);
    expect([...deps].sort((a, b) => a - b)).toEqual(deps);
  });
  it('only close to his time', () => {
    expect(neighbours(A, TT, THU, at('7:07'))).toEqual([]);
    expect(neighbours(A, TT, THU, at('7:08')).length).toBeGreaterThan(0);
    expect(neighbours(A, TT, THU, at('8:30'))).toEqual([]);
    expect(neighbours(A, TT, THU, NaN)).toEqual([]);
  });
  it('Saturday and Sunday, unknown train, empty timetable', () => {
    for (const d of [SAT, SUN]) expect(neighbours(leg('98029', 'KLMG', 'PNVL', d), TT, d, at('7:10')).length).toBeGreaterThan(1);
    expect(neighbours({ ...A, tripId: 'x' }, TT, THU, at('7:10'))).toEqual([]);
    expect(neighbours({ ...A, from: 'XX' }, TT, THU, at('7:10'))).toEqual([]);
    expect(neighbours(A, { ...TT, trips: [] }, THU, at('7:10'))).toEqual([]);
    expect(neighbours(null as never, TT, THU, at('7:10'))).toEqual([]);
  });
});

describe('noSign', () => {
  const near = (l: Leg, now: number, n = 2): LiveTrain[] => neighbours(l, TT, THU, now).slice(0, n).map((x) => report(x.tripId, 3, now));
  const live = (l: Leg, now: number, own: LiveTrain, n = 2): LiveMap => liveMap(own, ...near(l, now, n));
  it.each([['98029', A, '7:10'], ['98031', B, '7:20'], ['99047', C, '18:18'], ['99049', D, '18:41']] as const)('%s', (id, l, hm) => {
    const now = at(hm);
    for (const r of ['no-report', 'not-available', 'stale'] as const) expect(noSign(l, live(l, now, none(id, now, r)), TT, THU, now)).toBe(true);
    for (const r of ['offline', 'error', 'blocked', undefined] as const) expect(noSign(l, live(l, now, { ...none(id, now), reason: r }), TT, THU, now)).toBe(false);
    expect(noSign(l, live(l, now, report(id, 0, now)), TT, THU, now)).toBe(false);
    expect(noSign(l, live(l, now, none(id, now), 1), TT, THU, now)).toBe(false);
    expect(noSign(l, liveMap(...near(l, now)), TT, THU, now)).toBe(false); // never asked
  });
  it('a report that got old', () => {
    const now = at('7:15');
    expect(noSign(A, live(A, now, { ...report('98029', 2, now, {}, 30), fetchedAt: epochOf(THU, now) }), TT, THU, now)).toBe(true);
    expect(noSign(A, live(A, now, { ...report('98029', 2, now, {}, 9), fetchedAt: epochOf(THU, now) }), TT, THU, now)).toBe(false); // seen a moment ago
    expect(noSign(A, live(A, now, report('98029', 2, now, { fetchedAt: epochOf(THU, now - 9) }, 9)), TT, THU, now)).toBe(false); // we did not ask since
    expect(noSign(A, live(A, now, none('98029', now, 'no-report', 9)), TT, THU, now)).toBe(false);
  });
  it('old or foreign reports of the others do not count', () => {
    const now = at('7:15'), own = none('98029', now), ids = neighbours(A, TT, THU, now).map((x) => x.tripId);
    expect(noSign(A, liveMap(own, ...ids.map((i) => report(i, 3, now, {}, 8))), TT, THU, now)).toBe(false);
    expect(noSign(A, liveMap(own, report('99018', 0, now), report('98030', 0, now), report('99020', 0, now)), TT, THU, now)).toBe(false);
    expect(noSign(A, liveMap(own, ...ids.map((i) => none(i, now))), TT, THU, now)).toBe(false);
  });
  it('6 minutes after the start of the run, not after its end', () => {
    // 99047 leaves Thane 18:10
    const go = (now: number) => noSign(C, live(C, Math.max(now, at('18:05')), none('99047', now)), TT, THU, now);
    expect(go(at('18:15'))).toBe(false);
    expect(go(at('18:16'))).toBe(true);
    const end = at('7:29'), ids = ['98031', '98033', '98035'];
    expect(noSign(A, liveMap(none('98029', end), ...ids.map((i) => report(i, 1, end))), TT, THU, end)).toBe(false);
  });
  it('does not know the whole run', () => {
    const own = HAND.trips.find((t) => t.partial)!, l: Leg = { ...A, tripId: own.id, line: own.line, from: own.stops[0]![0], dep: own.stops[0]![1] };
    const now = l.dep;
    expect(noSign(l, liveMap(none(l.tripId, now)), HAND, THU, now)).toBe(false);
  });
  it('a train that is not in the timetable or not today', () => {
    const now = at('7:15'), m = live(A, now, none('98029', now));
    expect(noSign(A, m, edit(TT, (t) => (t.id === '98029' ? null : t)), THU, now)).toBe(false);
  });
  it('odd input', () => {
    for (const m of [null, undefined, {}]) expect(noSign(A, m, TT, THU, at('7:15'))).toBe(false);
    expect(noSign(A, liveMap(none('98029', 435)), TT, THU, NaN)).toBe(false);
    expect(noSign(null as never, {}, TT, THU, 435)).toBe(false);
  });
  it('after midnight the evening goes on', () => {
    const late = TT.trips.filter((t) => t.line === 'harbour' && t.stops.some((s, i) => s[0] === 'KLMG' && s[1] >= 1445 && i < t.stops.length - 1));
    expect(late.length).toBeGreaterThan(0);
    const l = leg(late[0]!.id, 'KLMG', 'PNVL'), n0 = neighbours(l, TT, THU, l.dep - 1), n1 = neighbours(l, TT, THU, l.dep - 1 - 1440);
    expect(n1).toEqual(n0);
    const now = l.dep - 2, ids = n0.map((x) => x.tripId);
    if (ids.length > 1) for (const t of [now, now - 1440]) expect(noSign(l, liveMap(none(l.tripId, now), ...ids.map((i) => report(i, 1, now))), TT, THU, t)).toBe(true);
  });
});
