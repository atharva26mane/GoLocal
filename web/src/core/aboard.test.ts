import { describe, expect, it } from 'vitest';
import { fmt, guessTrains, seedTimetable, startAboard, stationName, tick, wayStations } from './index.ts';
import type { Ctx, Dir, LiveMap, Where } from './index.ts';
import { at, evalOf, FRI, liveMap, phaseOf, report, settings, SUN, THU } from './testkit.ts';
import { runsOf, stopAt } from './runs.ts';

const ctx = (now: number, live?: LiveMap, date = THU): Ctx => ({ tt: seedTimetable, date, now, settings, live });
const guess = (now: number, dir: Dir, where: Where, station: string, live?: LiveMap, date = THU) => guessTrains({ ...ctx(now, live, date), dir, where, station });
// By rule and not by train number: the timetable inside the app is a new one every day.
const run = runsOf(seedTimetable, THU).find((r) => r.startsAt === 'TNA' && !!stopAt(r, 'KLMG') && r.stops[0]!.dep >= at('18:00'))!, id = run.trip.id;
const dep = (code: string) => stopAt(run, code)!.dep;

describe('which train is he in', () => {
  it('last station, on time: his train is on top, with the time at home', () => {
    const g = guess(dep('GNSL') + 1, 'home', 'last', 'GNSL')[0]!;
    expect(g).toMatchObject({ tripId: id, from: 'TNA', to: 'PNVL', due: dep('GNSL'), delay: 0, source: 'station' });
    expect(g.option).toMatchObject({ dir: 'home', kind: 'direct', expected: dep('KLMG') + settings.homeWalkMin });
    expect(g.option.legs[0]).toMatchObject({ from: 'DIGH', to: 'KLMG' });
  });
  it('next station finds the same train', () => {
    expect(guess(dep('GNSL') + 1, 'home', 'next', 'KPHN')[0]!.tripId).toBe(id);
  });
  it('no live report: the station says how late it is, and the time at home moves with it', () => {
    const now = dep('KPHN') + 9, g = guess(now, 'home', 'last', 'GNSL').find((x) => x.tripId === id)!;
    expect(g).toMatchObject({ delay: 9, source: 'station' });
    expect(g.option.expected).toBe(dep('KLMG') + 9 + settings.homeWalkMin);
  });
  it('a live report beats the guess: the right train on top, a train that is somewhere else is gone', () => {
    const now = dep('GNSL') + 7, live = liveMap({ ...report(id, 6, now), lastStop: 'GNSL', positionKind: 'after-station' });
    expect(guess(now, 'home', 'last', 'GNSL', live)[0]).toMatchObject({ tripId: id, delay: 6, source: 'live' });
    const far = liveMap({ ...report(id, 0, now), lastStop: 'JNJ', positionKind: 'after-station' });
    expect(guess(now, 'home', 'last', 'GNSL', far).map((x) => x.tripId)).not.toContain(id);
  });
  it('he sits in the train at Thane before it leaves', () => {
    expect(guess(dep('TNA') - 5, 'home', 'last', 'TNA').map((x) => x.tripId)).toContain(id);
  });
  it('any station at any time: sane answers for both ways', () => {
    let n = 0;
    for (const date of [THU, FRI, SUN]) for (const dir of ['home', 'office'] as const) for (const where of ['last', 'next'] as const) for (const station of wayStations(dir)) for (let now = 300; now < 1430; now += 41) {
      const list = guess(now, dir, where, station, undefined, date);
      expect(list.length).toBeLessThanOrEqual(6);
      expect(new Set(list.map((x) => x.tripId)).size).toBe(list.length);
      for (const g of list) {
        n++;
        const o = g.option, bad = `${date} ${dir} ${where} ${stationName(station)} ${fmt(now)} ${g.tripId}`;
        expect(o.dir, bad).toBe(dir);
        expect(o.legs.at(-1)!.to, bad).toBe(dir === 'home' ? 'KLMG' : 'DIGH');
        expect(o.expected!, bad).toBeGreaterThanOrEqual(now);
        expect(g.delay, bad).toBeLessThanOrEqual(20);
        for (let i = 1; i < o.legs.length; i++) expect(o.legs[i]!.dep - o.legs[i - 1]!.arr, bad).toBeGreaterThanOrEqual(5);
        const live = liveMap(report(g.tripId, g.delay, now, {}, 1, date)), c = ctx(now, live, date), s = tick(startAboard(c, o, g.tripId), c);
        expect(s.needChoice, bad).toBeNull();
        expect(s.done, bad).toBe(false);
        expect(['board1', 'ride1', 'ride2', 'change', ...(o.legs.at(-1)!.arr + g.delay <= now ? ['walk'] : [])], bad).toContain(phaseOf(s, c));
        expect(evalOf(s, c).reachPlace, bad).toBe(o.expected);
      }
    }
    expect(n).toBeGreaterThan(1000);
  }, 60000);
});
