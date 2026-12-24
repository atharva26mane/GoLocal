import { describe, expect, it } from 'vitest';
import { asksBoard, boardDays, boardGuess, boardText, crowdGrid, forecast, lessons, notesOf, platformDays, recordFrom, startOffice, trackOf, stageOf, say, evaluate, watchWeek } from './index.ts';
import type { TripRecord } from './index.ts';
import { at, ctx, evalOf, FRI, HAND, liveMap, phaseOf, report, settings, THU } from './testkit.ts';

const FULLRUN = { ...HAND };
const usual = () => startOffice(ctx(at('6:50')));
const guess = (days: TripRecord[] = [], date = THU, arr = at('7:28')) => boardGuess({ tt: FULLRUN, date, option: usual().option!, arr, days: boardDays(days) });
const trip = (date: string, more: Partial<TripRecord> = {}): TripRecord => ({
  id: `${date}-office`, date, dir: 'office', kind: 'seat', trains: [{ tripId: '98029', dep: 443, from: 'KLMG' }, { tripId: '99018', dep: 463, from: 'PNVL' }],
  mainDep: 463, mainFrom: 'PNVL', reachedAt: 521, delayMin: 0, seat: null, sameTrain: null, ...more,
});

describe('the board at Panvel', () => {
  it('names only what can leave after his train came in, his own first', () => {
    const g = guess();
    expect(g.options[0]).toMatchObject({ mine: true, dep: at('7:43'), tripId: '99018' });
    for (const o of g.options) expect(o.mine || (o.dep >= at('7:32') && o.dep <= at('7:49'))).toBe(true);
    expect(new Set(g.options.map((o) => o.to)).size).toBe(g.options.length);
    expect(guess([], THU, at('7:41')).options.every((o) => o.mine || o.dep >= at('7:45'))).toBe(true);
  });
  it('what he told on 23 and 24 December is known from the start', () => {
    expect(guess([], THU).last).toMatchObject({ date: '2026-12-23', became: { to: 'TNA' } });
    const g = guess([], FRI);
    expect(g.last?.became?.to).toBe('GMN');
    expect(g.pf).toEqual({ no: '3', date: THU });
    expect(boardText(g, FRI)).toContain('Yesterday it went to Goregaon. Then the 7:43 was on platform 3.');
  });
  it('his own answer of that day counts instead, and days are counted', () => {
    const days = boardDays([trip('2026-12-24', { became: { to: 'CSMT', dep: 467 } }), trip('2026-12-22', { sameTrain: 'same' })]);
    expect(days.map((d) => d.became?.to)).toEqual(['CSMT', 'TNA', 'TNA']);
    expect(guess([trip('2026-12-22', { sameTrain: 'same' })], FRI).options[0]!.times).toBe(2);
    expect(platformDays(boardDays([trip('2026-12-25', { pf: '2' })]), { from: 'PNVL', tripId: '99018', dep: 463 })).toEqual({ no: '2', date: '2026-12-25' });
  });
  it('is asked only where trains end', () => {
    const o = usual().option!;
    expect(asksBoard(o)).toBe(true);
    expect(asksBoard({ ...o, legs: [o.legs[0]!] })).toBe(false);
    expect(asksBoard({ ...o, legs: o.legs.map((l, i) => (i ? { ...l, from: 'NEU' } : { ...l, to: 'NEU' })) })).toBe(false);
  });
  it('the phone gets the words of the alert, until he has answered', () => {
    const week = (s: ReturnType<typeof usual>) => watchWeek({ session: s, tt: HAND, date: THU, settings, now: at('7:20'), boards: boardDays([]) }).days[0]!.board;
    expect(week(usual())).toContain('Yesterday it went to Thane.');
    expect(week({ ...usual(), sameTrain: 'same' })).toBeNull();
    expect(watchWeek({ session: null, tt: HAND, date: THU, settings, now: 400 }).routine.board).toMatch(/^It can go to|^You need/);
  });
});

describe('seats and crowd', () => {
  const T = (i: number, more: Partial<TripRecord>) => trip(`2026-12-${String(i).padStart(2, '0')}`, more), q = { dir: 'office' as const, mainFrom: 'PNVL', tripId: '99018' };
  it('says nothing before three trips', () => {
    const f = forecast([T(1, { seat: 'seat' }), T(2, { seat: 'seat' }), T(3, {})], q, THU);
    expect([f.n, f.ready, lessons(f).length]).toEqual([2, false, 0]);
  });
  it('counts seats, the seat station, the fullest station and getting down', () => {
    const list = [1, 2, 3, 4].map((i) => T(i, { seat: i < 4 ? 'seat' : 'standing', seatAt: 'TAPG', stood: 32, crowd: [{ at: 'NEU', t: 486, level: 4 }, { at: 'BEPR', t: 478, level: 2 }], out: i % 2 ? 'push' : 'easy' }));
    const f = forecast(list, q, THU);
    expect(f).toMatchObject({ ready: true, seat: { yes: 3, n: 4 }, seatAt: 'TAPG', stood: 32, peak: { at: 'NEU', level: 4 }, out: { easy: 2, push: 2, stuck: 0 } });
    expect(lessons(f).map((x) => x.kind)).toEqual(['seat', 'peak', 'push']);
    expect(forecast(list, q, '2026-12-03').n).toBe(2); // never from days to come
    expect(crowdGrid(list)[0]!.days).toEqual([null, 4, 4, 4, 4]);
  });
  it('the same weekday first, when there are three of them', () => {
    const f = forecast([T(3, { seat: 'seat' }), T(10, { seat: 'seat' }), T(17, { seat: 'seat' }), T(18, { seat: 'standing' })], q, THU);
    expect(f).toMatchObject({ sameDay: true, n: 3, seat: { yes: 3, n: 3 } });
  });
  it('the record keeps how long he stood', () => {
    const s = { ...usual(), seat: 'seat' as const, seatAt: 'TAPG', seatT: at('8:15'), pf: '3', out: 'push' as const, became: { to: 'GMN', dep: 459 } }, e = evalOf(s, ctx(at('8:31')));
    expect(recordFrom(s, e)).toMatchObject({ stood: 32, seatAt: 'TAPG', pf: '3', out: 'push', became: { to: 'GMN', dep: 459 } });
    expect(recordFrom({ ...usual(), seat: 'standing' }, e).stood).toBe(48);
    expect(recordFrom({ ...usual(), seat: 'seat', seatAt: 'PNVL', seatT: 463 }, e).stood).toBe(0);
  });
  it('broken notes are left out, good ones stay', () => {
    expect(notesOf({ crowd: [{ at: 'NEU', t: 486, level: 9 }, { at: 'NEU', t: 486, level: 3 }, 5], seatAt: 7, stood: -1, out: 'x', became: { to: 'GMN', dep: 'a' }, pf: '10A' })).toEqual({ crowd: [{ at: 'NEU', t: 486, level: 3 }], pf: '10A' });
    expect(notesOf({ crowd: 'x', became: { to: 'GMN', dep: null } })).toEqual({ became: { to: 'GMN', dep: null } });
  });
});

describe('where he is, where the train is', () => {
  const track = (s: ReturnType<typeof usual>, hm: string, live = {}) => { const k = ctx(at(hm), { live }); const ev = evaluate(s.option!, live, HAND, THU, k.now, settings); return trackOf({ session: s, option: s.option!, ev, tt: HAND, live, now: k.now, stage: stageOf(s, phaseOf(s, k), settings) }); };
  it('he waits, the train comes nearer, he rides', () => {
    const wait = track(say(say(usual(), 'left'), 'at:KLMG'), '7:20', liveMap(report('98029', 2, at('7:20'), { lastStop: 'KLMG', positionKind: 'at-station' })))!;
    expect(wait).toMatchObject({ together: false, walking: false, away: 0, guess: false });
    const ride = track(say(usual(), 'on:98029'), '7:25')!;
    expect(ride).toMatchObject({ together: true, away: 1 });
    expect(ride.nodes.map((n) => n.code)).toEqual(['KLMG', 'PNVL']);
    expect(ride.nodes.map((n) => n.time)).toEqual([at('7:23'), at('7:28')]);
    expect(track(usual(), '8:35')).toBeNull();
  });
  it('markers stay on the picture at every minute', () => {
    for (let m = 400; m < 522; m++) for (const s of [usual(), say(usual(), 'left'), say(usual(), 'at:KLMG')]) {
      const t = track(s, `${Math.floor(m / 60)}:${m % 60}`);
      if (t) for (const p of [t.you, t.train ?? 0]) expect(p >= 0 && p <= t.nodes.length - 1).toBe(true);
    }
  });
});
