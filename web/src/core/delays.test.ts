import { describe, expect, it } from 'vitest';
import { effectiveDelay, evaluate, morningOptions, rideStops, usualPlan } from './index.ts';
import type { LiveMap } from './index.ts';
import { at, edit, FULL, HAND, liveMap, report, settings, show, THU } from './testkit.ts';

const plan = usualPlan({ tt: HAND, date: THU, settings })!;
const legOf = (tripId: string, from: string, dep: string, line = 'harbour') => ({ tripId, line, from, dep: at(dep) });
const evalAt = (live: LiveMap | undefined, now: string, o = plan, tt = HAND) => evaluate(o, live, tt, THU, at(now), settings);

describe('delays', () => {
  it('no live data: timetable only', () => {
    expect(evalAt(undefined, '7:15')).toEqual({
      legs: [{ dep: at('7:23'), arr: at('7:28'), delay: 0, source: 'none' }, { dep: at('7:43'), arr: at('8:31'), delay: 0, source: 'none' }],
      broken: false, reachStation: at('8:31'), reachPlace: at('8:41'), lateMin: 0,
    });
  });
  it('8 min late: the change still holds', () => {
    const e = evalAt(liveMap(report('98029', 8, at('7:14'))), '7:14');
    expect(e.legs[0]).toMatchObject({ dep: at('7:31'), arr: at('7:36'), delay: 8, source: 'live' });
    expect(e.broken).toBe(false);
    expect(e.reachPlace).toBe(at('8:41'));
  });
  it('10 min late just holds, 11 does not, unless the second train is late too', () => {
    const e = (a: number, b?: number) => evalAt(liveMap(report('98029', a, at('7:16')), ...(b == null ? [] : [report('99018', b, at('7:16'))])), '7:16');
    expect(e(10).broken).toBe(false);
    expect(e(11)).toMatchObject({ broken: true, brokenAt: 1 });
    expect(e(11, 3).broken).toBe(false);
  });
  it('15 min late: broken, and the 7:32 behind it is late too', () => {
    const live = liveMap(report('98029', 15, at('7:16')));
    expect(evalAt(live, '7:16')).toMatchObject({ broken: true, brokenAt: 1 });
    expect(effectiveDelay(legOf('98031', 'KLMG', '7:32'), live, HAND, THU, at('7:16'))).toEqual({ delay: 9, source: 'behind', behind: '98029' });
    // and so on down the line, until the gap is used up
    expect(effectiveDelay(legOf('98033', 'KLMG', '7:39'), live, HAND, THU, at('7:16'))).toEqual({ delay: 5, source: 'behind', behind: '98029' });
    expect(effectiveDelay(legOf('98037', 'KLMG', '7:56'), live, HAND, THU, at('7:16'))).toEqual({ delay: 0, source: 'none' });
    // the other direction and trains in front are not touched
    expect(effectiveDelay(legOf('98036', 'KLMG', '7:36'), live, HAND, THU, at('7:16')).delay).toBe(0);
    expect(effectiveDelay(legOf('98027', 'KLMG', '7:15'), live, HAND, THU, at('7:16')).delay).toBe(0);
  });
  it('its own report counts when it is later than the train in front makes it', () => {
    const live = liveMap(report('98029', 15, at('7:16')), report('98031', 20, at('7:16')));
    expect(effectiveDelay(legOf('98031', 'KLMG', '7:32'), live, HAND, THU, at('7:16'))).toEqual({ delay: 20, source: 'live' });
    const less = liveMap(report('98029', 15, at('7:16')), report('98031', 2, at('7:16')));
    expect(effectiveDelay(legOf('98031', 'KLMG', '7:32'), less, HAND, THU, at('7:16')).delay).toBe(9);
  });
  it('only trains within 30 min are held up', () => {
    const live = liveMap(report('98029', 60, at('7:16')));
    expect(effectiveDelay(legOf('98033', 'KLMG', '7:39'), live, HAND, THU, at('7:16')).source).toBe('behind');
    const alone = edit(HAND, (t) => (['98031', '98033', '98035'].includes(t.id) ? null : t));
    expect(effectiveDelay(legOf('98037', 'KLMG', '7:56'), live, alone, THU, at('7:16'))).toEqual({ delay: 0, source: 'none' });
  });
  it('an older report still counts, broken ones and early trains count as on time', () => {
    const d = (l: Parameters<typeof report>) => effectiveDelay(legOf('98029', 'KLMG', '7:23'), liveMap(report(...l)), HAND, THU, at('7:16'));
    expect(d(['98029', 15, at('7:16'), {}, 5])).toMatchObject({ delay: 15, source: 'live' });
    expect(d(['98029', 15, at('7:16'), {}, 6])).toEqual({ delay: 15, source: 'live', old: true });
    expect(d(['98029', 15, at('7:16'), {}, 181])).toEqual({ delay: 0, source: 'none' });
    expect(d(['98029', 0, at('7:16'), {}, 6])).toEqual({ delay: 0, source: 'none' });
    expect(d(['98029', 15, at('7:16'), { ok: false, reason: 'stale' }])).toEqual({ delay: 0, source: 'none' });
    expect(d(['98029', undefined, at('7:16')])).toEqual({ delay: 0, source: 'none' });
    expect(d(['98029', -3, at('7:16')])).toEqual({ delay: 0, source: 'live' });
    expect(d(['98029', 15, at('7:16'), { updatedAt: undefined }])).toEqual({ delay: 0, source: 'none' });
    expect(d(['98029', 15, at('7:16'), {}, -60])).toEqual({ delay: 0, source: 'none' });
  });
  it('a train that is not in the timetable still uses its own report', () => {
    expect(effectiveDelay(legOf('12345', 'KLMG', '7:23'), liveMap(report('12345', 4, at('7:16'))), HAND, THU, at('7:16'))).toEqual({ delay: 4, source: 'live' });
  });
  it('change at Nerul with 8 min: 3 late holds, 4 late does not', () => {
    const o = morningOptions({ tt: HAND, date: THU, from: 'KLMG', at: at('7:33'), settings })[1]!;
    expect(o.changeMins).toEqual([8]);
    expect(evalAt(liveMap(report('98036', 3, at('7:34'))), '7:34', o).broken).toBe(false);
    expect(evalAt(liveMap(report('98036', 4, at('7:34'))), '7:34', o).broken).toBe(true);
  });
  it('late second train: later at office, and "min late" past 9:00', () => {
    const e = evalAt(liveMap(report('99018', 25, at('7:50'))), '7:50');
    expect(e).toMatchObject({ broken: false, reachStation: at('8:56'), reachPlace: at('9:06'), lateMin: 6 });
  });
});

describe('options with live data', () => {
  const opts = (live: LiveMap, now: string, exclude: string[] = []) => morningOptions({ tt: HAND, date: THU, from: 'KLMG', at: at(now), now: at(now), settings, live, exclude });
  it('7:23 is 15 late: the 7:32 is not offered with the 7:43 any more', () => {
    const list = opts(liveMap(report('98029', 15, at('7:28'))), '7:28');
    expect(show(list[0])).toContain('99018 KLMG 7:48');
    expect(show(list[1])).toContain('98036 KLMG 7:36');
    expect(list.some((o) => o.kind === 'seat' && o.legs[1]!.tripId === '99018')).toBe(false);
  });
  it('a late train that has not come yet can still be taken', () => {
    const list = opts(liveMap(report('99016', 10, at('7:28'))), '7:28');
    expect(list.find((o) => o.legs[0]!.tripId === '99016')).toMatchObject({ reachPlace: at('8:17'), expected: at('8:27') });
    expect(opts({}, '7:28').some((o) => o.legs[0]!.tripId === '99016')).toBe(false);
  });
  it('a late long train is judged by its real arrival', () => {
    const list = opts(liveMap(report('99018', 25, at('7:24'))), '7:24');
    expect(list[0]!.kind).toBe('nerul');
    expect(list.find((o) => o.id === 'office-direct-99018')!.expected).toBe(at('9:06'));
  });
});

describe('stations on the way', () => {
  const o = usualPlan({ tt: FULL, date: THU, settings })!;
  const rows = (now: string, l?: Parameters<typeof report>[3], delay = 4) => {
    const live = l ? liveMap(report('99018', delay, at(now), l)) : undefined;
    return rideStops(o, evalAt(live, now, o, FULL), FULL, live, at(now));
  };
  const nowAt = (r: ReturnType<typeof rows>) => r.filter((x) => x.state === 'now').map((x) => x.name);
  it('by time when there is no report', () => {
    const r = rows('8:00');
    expect(r[0]).toMatchObject({ code: 'PNVL', time: at('7:43'), state: 'done' });
    expect(r[r.length - 1]).toMatchObject({ name: 'Digha Gaon', time: at('8:31'), state: 'next' });
    expect(nowAt(r)).toEqual(['Seawoods']);
    expect(nowAt(rows('7:40'))).toEqual(['Panvel']);
    expect(rows('8:32').every((x) => x.state === 'done')).toBe(true);
  });
  it('after Belapur, 4 min late: like the design', () => {
    const r = rows('8:04', { lastStop: 'BEPR', positionKind: 'after-station', status: 'Between CBD BELAPUR - SEAWOODS' });
    expect(nowAt(r)).toEqual(['Seawoods']);
    expect(r.find((x) => x.code === 'BEPR')).toMatchObject({ time: at('8:02'), delay: 4, state: 'done' });
    expect(r.find((x) => x.code === 'PNVL')).toMatchObject({ time: at('7:43'), delay: 0, state: 'done' });
    expect(r.find((x) => x.code === 'DIGH')).toMatchObject({ time: at('8:35'), delay: 4, state: 'next' });
  });
  it('standing at a station, or arriving at it', () => {
    expect(nowAt(rows('8:02', { lastStop: 'BEPR', positionKind: 'at-station', status: 'At BELAPUR' }))).toEqual(['Belapur']);
    expect(nowAt(rows('8:02', { lastStop: 'BEPR', positionKind: 'after-station', status: 'Arriving CBD BELAPUR' }))).toEqual(['Belapur']);
  });
  it('last station is not on this run: goes by time', () => {
    expect(nowAt(rows('8:04', { lastStop: 'CLA', positionKind: 'at-station' }))).toEqual(['Seawoods']);
    expect(nowAt(rows('8:04', { lastStop: null }))).toEqual(['Seawoods']);
  });
  it('first train is not at Khandeshwar yet', () => {
    const live = liveMap(report('98029', 0, at('7:17'), { lastStop: 'BEPR', positionKind: 'at-station' }));
    const r = rideStops(o, evalAt(live, '7:17', o, FULL), FULL, live, at('7:17'));
    expect(r.map((x) => [x.code, x.state])).toEqual([['KLMG', 'now'], ['PNVL', 'next']]);
  });
  it('train past his station, unknown train, two-stop train', () => {
    expect(rows('8:36', { lastStop: 'TNA', positionKind: 'at-station' }).every((x) => x.state === 'done')).toBe(true);
    const none = { ...HAND, trips: [] };
    expect(rideStops(plan, evalAt(undefined, '8:00', plan, none), none, undefined, at('8:00')).map((x) => x.state)).toEqual(['done', 'now']);
    expect(rideStops(plan, evalAt(undefined, '7:25'), HAND, undefined, at('7:25')).map((x) => [x.name, x.state])).toEqual([['Khandeshwar', 'done'], ['Panvel', 'now']]);
  });
});
