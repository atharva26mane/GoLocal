import { describe, expect, it } from 'vitest';
import type { LiveMap, Option, Session } from './types.ts';
import { chooseOption, defaultSettings as settings, evaluate, parseHM, phase, quicker, quickerTargets, say, seedTimetable as tt, startHome, stayOn, takeSwitch, tick, eveningOptions, watchWeek } from './index.ts';
import { epochOf } from './time.ts';

const DAY = '2026-12-24', t = (x: string) => parseHM(x)!;
const ctx = (now: string, live: LiveMap = {}) => ({ tt, date: DAY, now: t(now), settings, live });
const late = (id: string, delay: number, now: string, ago = 1): LiveMap => ({ [id]: { tripId: id, ok: true, delayMin: delay, updatedAt: epochOf(DAY, t(now)) - ago * 60000, fetchedAt: 0 } });
const id = (from: string, dep: string, line?: string) => tt.trips.find((x) => x.days.includes(4) && (!line || x.line === line) && x.stops.some((s) => s[0] === from && s[1] === t(dep)))!.id;

/** The 18:15 from Digha Gaon, straight home. */
function inThe615(): { s: Session; o: Option } {
  const list = eveningOptions({ ...ctx('18:00'), leftAt: t('18:00') }), o = [list.direct, ...list.more].find((x) => x?.legs.length === 1 && x.legs[0]!.dep === t('18:15'))!;
  return { o, s: { ...say(chooseOption(startHome(ctx('18:00')), o, t('18:00')), `on:${o.legs[0]!.tripId}`), seat: 'standing', bag: { trip: o.legs[0]!.tripId, up: true } } };
}
describe('go quicker', () => {
  it('finds the CSMT train at Juinagar that is late enough to catch', () => {
    const { s } = inThe615(), now = '18:30', csmt = id('JNJ', '18:27', 'harbour');
    // On time it has gone when he gets there.
    expect(quicker(s, ctx(now))!.best.some((x) => x.leg.tripId === csmt)).toBe(false);
    expect(quickerTargets(s, ctx(now)).map((x) => x.tripId)).toContain(csmt);
    const q = quicker(s, ctx(now, late(csmt, 11, now)))!, x = q.best.find((y) => y.leg.tripId === csmt)!;
    expect(x).toMatchObject({ at: 'JNJ', arr: t('18:35'), pfArr: 1, dep: t('18:38'), delay: 11, wait: 3, reach: t('18:59'), diff: 3 });
    expect(x.leg.pfDep).toBe(3);
  });
  it('makes it the plan, keeps the bag, and leads him back when that train is lost', () => {
    const { s, o } = inThe615(), now = '18:30', csmt = id('JNJ', '18:27', 'harbour'), live = late(csmt, 11, now), x = quicker(s, ctx(now, live))!.best.find((y) => y.leg.tripId === csmt)!;
    const n = tick(takeSwitch(s, x, t(now)), ctx(now, live));
    expect(n.option!.legs.map((l) => `${l.from}-${l.to}`)).toEqual(['DIGH-JNJ', 'JNJ-KLMG']);
    expect(phase(n, evaluate(n.option!, live, tt, DAY, t(now), settings), t(now), settings)).toBe('ride1');
    expect(n).toMatchObject({ needChoice: null, seat: null, bag: { up: true } });
    // Android: his bag before Juinagar, "Get down" there, and what to do when it does not work.
    const d = watchWeek({ session: n, tt, date: DAY, settings, now: t(now) }).days[0]!;
    expect(d).toMatchObject({ bag: o.legs[0]!.tripId, gap: 2, hops: [{ tripId: o.legs[0]!.tripId, stayArr: t('18:56') }] });
    expect(d.hops![0]!.stay).toBe('Stay in this train. It reaches Khandeshwar too, 6:56 by the timetable.');
    expect(stayOn(n)).toMatchObject({ option: { id: o.id }, seat: 'standing', bag: { up: true } });
    // It made up time and leaves Juinagar before he is there.
    const back = tick(n, ctx('18:32', late(csmt, 7, '18:32')));
    expect(back).toMatchObject({ option: { id: o.id }, seat: 'standing', needChoice: null, lost: { dep: t('18:27') } });
    expect(back.stay).toBeUndefined();
  });
  it('is nothing for the platform, or after he got down', () => {
    const { s, o } = inThe615();
    expect(quicker({ ...s, said: [] }, ctx('18:10'))).toBeNull();
    expect(quicker(say(s, `off:${o.legs[0]!.tripId}`), ctx('18:56'))).toBeNull();
    expect(quicker(s, ctx('18:36'))!.stops.map((x) => x.code)).toEqual(['NEU', 'SWDV', 'BEPR', 'KHAG', 'MANR']);
  });
});
describe('no net', () => {
  it('keeps the last known delay until something newer comes', () => {
    const { o } = inThe615(), me = o.legs[0]!.tripId, at = (now: string, live: LiveMap) => evaluate(o, live, tt, DAY, t(now), settings).legs[0]!;
    expect(at('18:20', late(me, 9, '18:20'))).toMatchObject({ delay: 9, source: 'live' });
    expect(at('18:50', late(me, 9, '18:50', 30))).toMatchObject({ delay: 9, source: 'live', old: true, arr: t('18:56') + 9 });
    expect(at('18:51', late(me, 4, '18:51'))).toMatchObject({ delay: 4 });
    expect(at('18:51', late(me, 4, '18:51')).old).toBeUndefined();
    // Of yesterday, or "on time" of half an hour ago: no news at all.
    expect(at('18:20', late(me, 9, '18:20', 1440))).toMatchObject({ delay: 0, source: 'none' });
    expect(at('18:50', late(me, 0, '18:50', 30))).toMatchObject({ delay: 0, source: 'none' });
  });
});
