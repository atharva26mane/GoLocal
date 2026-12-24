import { say, stageOf } from './index.ts';
import { describe, expect, it } from 'vitest';
import {
  choicesFor, chooseOption, eveningOptions, ifMissed, lateCandidates, seedTimetable, stationName, mapsUrl, missedCurrent, recordFrom, setSameTrain, setSeat, sideTrain, startHome, startOffice, tick, trainsRunningNow, usualPlan, watchPlanFor,
} from './index.ts';
import type { Ctx, Leg, LiveMap, Session } from './index.ts';
import { at, ctx, edit, evalOf, FRI, FULL, HAND, lines, liveMap, MON, phaseOf, PLAN, PLAN_732, report, SAT, settings, shift, show, stepsOf, SUN, THU } from './testkit.ts';

const c = (hm: string, live?: LiveMap, more: Partial<Ctx> = {}) => ctx(at(hm), { live, ...more });
const late = (hm: string, ...l: [string, number][]) => c(hm, liveMap(...l.map(([id, d]) => report(id, d, at(hm)))));
const usual = () => startOffice(c('6:50'));

describe('morning steps', () => {
  const REST = ['next | 7:28 | Reach Panvel | 15 min to change calmly', 'next | 7:43 | Get on the Thane train | Starts here, seat chance', 'next | 8:31 | Get down at Digha Gaon', 'next | 8:41 | Office | 19 min early'];
  const left = (s = usual()) => say(s, 'left'), there = (s = usual()) => say(left(s), 'at:KLMG');
  it('the main screen at 7:17, by what he said', () => {
    expect(lines(usual(), c('7:17'))).toEqual(['now | 7:10 | Leave home', 'next | 7:15 | Reach Khandeshwar station | 5 min walk', 'next | 7:23 | Get on the Panvel train', ...REST]);
    expect(lines(left(), c('7:17')).slice(0, 3)).toEqual(['done | 7:10 | Left home', 'now | 7:15 | Reach Khandeshwar station | 5 min walk', 'next | 7:23 | Get on the Panvel train']);
    expect(lines(there(), c('7:17'))).toEqual(['done | 7:10 | Left home', 'done | 7:15 | Reached Khandeshwar station | 5 min walk', 'now | 7:23 | Get on the Panvel train', ...REST]);
  });
  it('his word counts when it is further than the clock, and never takes him back', () => {
    const p = (s: ReturnType<typeof usual>, hm: string) => { const k = c(hm); return stageOf(s, phaseOf(s, k), settings); };
    expect([p(usual(), '7:05'), p(left(), '7:05'), p(there(), '7:05'), p(say(there(), 'on:98029'), '7:20'), p(say(usual(), 'off:98029'), '7:26')]).toEqual(['home', 'walk', 'station', 'ride1', 'where']);
    expect(['7:23', '7:24', '7:28', '7:44', '8:31', '8:41'].map((hm) => p(usual(), hm))).toEqual(['home', 'ride1', 'where', 'ride2', 'last', 'done']);
    const at28 = { ...usual(), sameTrain: 'same' as const };
    expect([p(at28, '7:30'), p({ ...at28, sameTrain: 'changed' }, '7:30'), p(say(at28, 'on:99018'), '7:40'), p(say(at28, 'off:99018'), '8:29'), p(say(at28, 'there'), '8:35')]).toEqual(['stay', 'change', 'ride2', 'last', 'done']);
    expect(p(say(usual(), 'on:98029'), '7:50')).toBe('ride2');
    expect(say(left(), 'left').said).toEqual(['left']);
    expect(missedCurrent(say(there(), 'on:98029'), c('7:22')).option?.legs[0]!.tripId).toBe('98031');
  });
  it('phases by the minute', () => {
    const s = usual();
    const p = (hm: string) => phaseOf(s, c(hm));
    expect(['7:05', '7:10', '7:11', '7:23', '7:24', '7:27', '7:28', '7:43', '7:44', '8:30', '8:31', '8:40', '8:41'].map(p)).toEqual(
      ['before', 'before', 'board1', 'board1', 'ride1', 'ride1', 'change', 'change', 'ride2', 'ride2', 'walk', 'walk', 'done']);
    expect(lines(s, c('7:09'))[0]).toBe('now | 7:10 | Leave home');
    expect(lines(s, c('7:30'))[3]).toBe('done | 7:28 | Reached Panvel | 15 min to change calmly');
  });
  it('with delays', () => {
    const k = late('7:20', ['98029', 8], ['99018', 4]);
    expect(lines(there(), k)).toEqual([
      'done | 7:10 | Left home', 'done | 7:15 | Reached Khandeshwar station | 5 min walk', 'now | 7:31 | Get on the Panvel train | 8 min late', 'next | 7:36 | Reach Panvel | 11 min to change calmly',
      'next | 7:47 | Get on the Thane train | Starts here, seat chance | 4 min late', 'next | 8:35 | Get down at Digha Gaon', 'next | 8:45 | Office | 15 min early',
    ]);
  });
  it('direct train: no change steps', () => {
    const plan = usual().option, side = sideTrain({ tt: HAND, date: THU, plan, settings })!;
    const s = chooseOption(usual(), side, at('7:20'));
    expect(lines(there(s), c('7:21'))).toEqual([
      'done | 7:10 | Left home', 'done | 7:15 | Reached Khandeshwar station | 5 min walk', 'now | 7:23 | Get on the Thane train | May have to stand', 'next | 8:07 | Get down at Digha Gaon', 'next | 8:17 | Office | 43 min early']);
    expect(['7:23', '7:24', '8:07', '8:17'].map((t) => phaseOf(s, c(t)))).toEqual(['board1', 'ride2', 'walk', 'done']);
  });
  it('never shows a change under 5 minutes', () => {
    expect(lines(usual(), late('7:20', ['98029', 15]))[3]).toBe('next | 7:43 | Reach Panvel | You would miss the 7:43');
  });
});

describe('starting the morning', () => {
  it('opened on the way on a working day: he took his usual trains', () => {
    const s = startOffice(c('7:50'));
    expect(show(s.option)).toBe(PLAN);
    expect(phaseOf(s, c('7:50'))).toBe('ride2');
    expect(startOffice(c('9:30')).done).toBe(true);
  });
  it('told to plan from now', () => {
    const s = startOffice({ ...c('7:50'), followRoutine: false });
    expect(s).toMatchObject({ option: null, needChoice: 'missed', from: 'KLMG' });
    // The 7:52 to Nerul would be faster, but the walk to the station takes 5 min.
    expect(show(choicesFor(s, c('7:50'))[0])).toBe('99020 KLMG 8:09-8:51 DIGH = 9:01');
    expect(Math.min(...choicesFor(s, c('7:50')).map((o) => o.legs[0]!.dep))).toBeGreaterThanOrEqual(at('7:55'));
    expect(chooseOption(s, choicesFor(s, c('7:50'))[0]!, at('7:50')).walk).toBeUndefined();
    expect(show(startOffice({ ...c('7:26'), followRoutine: false }).option)).toBe(PLAN_732);
  });
  it('Saturday, started by hand', () => {
    const early = startOffice(c('6:30', undefined, { date: SAT }));
    expect(show(early.option)).toBe(PLAN);
    expect(phaseOf(early, c('6:30', undefined, { date: SAT }))).toBe('before');
    const late = startOffice(c('7:19', undefined, { date: SAT }));
    expect(show(late.option)).toBe(PLAN_732);
    expect(lines(late, c('7:20', undefined, { date: SAT }))[0]).toBe('now | 7:19 | Leave home');
  });
  it('no trains at all: asks, with an empty list', () => {
    const none = { ...HAND, trips: [] }, s = startOffice(c('7:00', undefined, { tt: none }));
    expect(s).toMatchObject({ option: null, needChoice: 'missed' });
    expect(choicesFor(s, c('7:00', undefined, { tt: none }))).toEqual([]);
    expect(tick(s, c('7:01', undefined, { tt: none }))).toBe(s);
  });
});

describe('missed it', () => {
  it('7:23 -> 7:32 by itself', () => {
    const s = missedCurrent(usual(), c('7:24'));
    expect(show(s.option)).toBe(PLAN_732);
    expect(s).toMatchObject({ needChoice: null, missed: ['98029'] });
    expect(lines(s, c('7:25'))).toEqual([
      'done | 7:23 | Missed', 'now | 7:32 | Get on the Panvel train', 'next | 7:37 | Reach Panvel | 6 min to change',
      'next | 7:43 | Get on the Thane train | Starts here, seat chance', 'next | 8:31 | Get down at Digha Gaon', 'next | 8:41 | Office | 19 min early']);
  });
  it('tapped before the train has left', () => { expect(show(missedCurrent(usual(), c('7:20')).option)).toBe(PLAN_732); });
  it('both missed: asks, direct first', () => {
    const s = missedCurrent(missedCurrent(usual(), c('7:24')), c('7:33'));
    expect(s).toMatchObject({ option: null, needChoice: 'missed', from: 'KLMG', missed: ['98029', '98031'] });
    const list = choicesFor(s, c('7:33'));
    expect(show(list[0])).toBe('99018 KLMG 7:48-8:31 DIGH = 8:41');
    expect(show(list[1])).toBe('98036 KLMG 7:36-7:53 NEU + 99208 NEU 8:01-8:26 DIGH = 8:36');
    const t = chooseOption(s, list[1]!, at('7:34'));
    expect(t).toMatchObject({ needChoice: null, done: false });
    expect(t.from).toBeUndefined();
    expect(lines(t, c('7:34')).slice(0, 3)).toEqual(['done | 7:32 | Missed', 'now | 7:36 | Get on the Nerul train', 'next | 7:53 | Reach Nerul | 8 min to change']);
  });
  it('7:43 missed at Panvel', () => {
    const s = missedCurrent(usual(), c('7:44'));
    expect(s).toMatchObject({ option: null, needChoice: 'missed', from: 'PNVL', missed: ['99018'] });
    expect(choicesFor(s, c('7:44')).slice(0, 2).map(show)).toEqual(['98038 PNVL 7:47-8:09 NEU + 99210 NEU 8:21-8:46 DIGH = 8:56', '99020 PNVL 8:04-8:51 DIGH = 9:01']);
  });
  it('second train missed at Nerul', () => {
    const o = choicesFor(missedCurrent(missedCurrent(usual(), c('7:24')), c('7:33')), c('7:33'))[1]!;
    const s = missedCurrent(chooseOption(usual(), o, at('7:33')), c('8:02'));
    expect(s).toMatchObject({ option: null, from: 'NEU' });
    expect(show(choicesFor(s, c('8:02'))[0])).toBe('99018 NEU 8:06-8:31 DIGH = 8:41');
  });
  it('the app shows him on the 7:43 but he is not on it', () => {
    expect(missedCurrent(startOffice(c('7:50')), c('7:50'))).toMatchObject({ option: null, from: 'PNVL' });
  });
  it('missed, although live says it has not come yet: his word counts, the 7:32 behind it is too late as well', () => {
    const k = late('7:25', ['98029', 8]), s = missedCurrent(usual(), k);
    expect(phaseOf(usual(), k)).toBe('board1');
    expect(s).toMatchObject({ option: null, needChoice: 'missed' });
    expect(choicesFor(s, k).some((o) => o.legs.some((l) => l.tripId === '98029'))).toBe(false);
  });
  it('missed the 7:23, then the 7:32 is late: the direct 7:23 is not offered again', () => {
    const s = tick(missedCurrent(usual(), c('7:20')), late('7:21', ['98031', 15]));
    expect(s.needChoice).toBe('late');
    const list = choicesFor(s, late('7:21', ['98031', 15]));
    expect(list.length).toBeGreaterThan(0);
    expect(Math.min(...list.map((o) => o.legs[0]!.dep))).toBeGreaterThan(at('7:23'));
  });
  it('nothing to miss after getting down', () => {
    const s = usual();
    expect(missedCurrent(s, c('8:35'))).toBe(s);
    expect(missedCurrent({ ...s, done: true }, c('7:20'))).toEqual({ ...s, done: true });
  });
  it('"If you miss it" as in the design', () => {
    expect(ifMissed(usual(), c('7:17')).map(show)).toEqual([PLAN_732, '98036 KLMG 7:36-7:53 NEU + 99208 NEU 8:01-8:26 DIGH = 8:36']);
    expect(ifMissed(missedCurrent(usual(), c('7:24')), c('7:25')).map(show)).toEqual(['98036 KLMG 7:36-7:53 NEU + 99208 NEU 8:01-8:26 DIGH = 8:36', '99018 KLMG 7:48-8:31 DIGH = 8:41']);
    expect(ifMissed(usual(), c('7:28')).map(show)).toEqual(['98038 PNVL 7:47-8:09 NEU + 99210 NEU 8:21-8:46 DIGH = 8:56', '99020 PNVL 8:04-8:51 DIGH = 9:01']);
    expect(ifMissed(usual(), c('7:50'))).toEqual([]);
  });
});

describe('late trains', () => {
  it('8 min late: the plan stays', () => {
    const t = tick(usual(), late('7:14', ['98029', 8]));
    expect(t).toMatchObject({ needChoice: null, delays: { 98029: 8 } });
    expect(show(t.option)).toBe(PLAN);
  });
  it('15 min late: asks, keeps the plan until he picks', () => {
    const k = late('7:24', ['98029', 15]), s = tick(usual(), k);
    expect(s.needChoice).toBe('late');
    expect(show(s.option)).toBe(PLAN);
    const list = choicesFor(s, k);
    expect(show(list[0])).toBe('99018 KLMG 7:48-8:31 DIGH = 8:41');
    expect(list[1]!.kind).toBe('nerul');
    expect(list.some((o) => o.id === 'office-seat-98031-99018')).toBe(false);
    const n = chooseOption(s, list[0]!, at('7:24'));
    expect(tick(n, late('7:25', ['98029', 15])).needChoice).toBeNull();
  });
  it('still at home: only trains he can reach', () => {
    const k = late('7:03', ['98029', 15]), s = tick(usual(), k);
    expect(s.needChoice).toBe('late');
    expect(Math.min(...choicesFor(s, k).map((o) => o.legs[0]!.dep))).toBeGreaterThanOrEqual(at('7:08'));
  });
  it('the delay shrinks: the question goes away by itself', () => {
    const s = tick(usual(), late('7:16', ['98029', 15]));
    expect(tick(s, late('7:18', ['98029', 6]))).toMatchObject({ needChoice: null });
    expect(tick(s, c('7:26'))).toMatchObject({ needChoice: null }); // report too old
  });
  it('keeps the plan when he says so', () => {
    const s = tick(usual(), late('7:16', ['98029', 13])), k = chooseOption(s, s.option!, at('7:16'));
    expect(tick(k, late('7:17', ['98029', 13])).needChoice).toBeNull();
    expect(show(k.option)).toBe(PLAN);
  });
  it('late on the way: choices are from Panvel, after he is there', () => {
    const k = late('7:39', ['98029', 15]), s = tick(usual(), k);
    expect(phaseOf(s, k)).toBe('ride1');
    expect(s.needChoice).toBe('late');
    expect(choicesFor(s, k).map((o) => o.legs[0]!.from).every((f) => f === 'PNVL')).toBe(true);
    expect(Math.min(...choicesFor(s, k).map((o) => o.legs[0]!.dep))).toBeGreaterThanOrEqual(at('7:48'));
  });
  it('came to Panvel after the 7:43 had left: it is missed', () => {
    let s = usual();
    for (let m = at('7:36'); m <= at('7:46'); m++) s = tick(s, ctx(m, { live: liveMap(report('98029', 17, m)) }));
    expect(s).toMatchObject({ option: null, needChoice: 'missed', from: 'PNVL', missed: ['99018'] });
  });
  it('a late second train is no question, only a later arrival', () => { expect(tick(usual(), late('7:30', ['99018', 12]))).toMatchObject({ needChoice: null, delays: { 99018: 12 } }); });
  it('the train has not come yet: he keeps waiting', () => {
    expect(phaseOf(usual(), late('7:30', ['98029', 8]))).toBe('board1');
    expect(phaseOf(usual(), late('7:32', ['98029', 8]))).toBe('ride1');
  });
});

describe('tick', () => {
  it('same object when nothing changed', () => {
    const s = usual();
    expect(tick(s, c('7:00'))).toBe(s);
    const t = tick(s, late('7:14', ['98029', 3]));
    expect(tick(t, late('7:15', ['98029', 3]))).toBe(t);
  });
  it('done at the office, and on the next day', () => {
    expect(tick(usual(), c('8:40')).done).toBe(false);
    const d = tick(usual(), c('8:41'));
    expect(d.done).toBe(true);
    expect(tick(d, c('9:00'))).toBe(d);
    expect(tick(usual(), c('6:00', undefined, { date: FRI })).done).toBe(true);
    expect(tick(startHome(c('18:00')), c('7:00', undefined, { date: FRI })).done).toBe(true);
  });
  it('a train vanishes from the timetable', () => {
    const tt = edit(HAND, (t) => (t.id === '99018' ? null : t)), s = tick(usual(), c('7:15', undefined, { tt }));
    expect(s.needChoice).toBe('gone');
    expect(show(s.option)).toBe(PLAN);
    expect(show(choicesFor(s, c('7:15', undefined, { tt }))[0])).toBe('99016 KLMG 7:23-8:07 DIGH = 8:17');
    expect(tick(s, c('7:16')).needChoice).toBeNull();
    // the first one is gone, but he is on it already
    expect(tick(usual(), c('7:30', undefined, { tt: edit(HAND, (t) => (t.id === '98029' ? null : t)) })).needChoice).toBeNull();
  });
  it('times move with a new timetable, and the change may not hold any more', () => {
    const move = (by: number) => c('7:15', undefined, { tt: edit(HAND, (t) => (t.id === '99018' ? shift(t, by) : t)) });
    const s = tick(usual(), move(-3));
    expect(show(s.option)).toBe('98029 KLMG 7:23-7:28 PNVL + 99018 PNVL 7:40-8:28 DIGH = 8:38');
    expect(s.option!.changeMins).toEqual([12]);
    expect(tick(usual(), move(-12)).needChoice).toBe('late');
  });
  it('full runs from the site replace the short ones of the app', () => {
    const s = tick(usual(), c('7:15', undefined, { tt: FULL }));
    expect(s.option!.legs[0]).toMatchObject({ origin: 'CSMT', terminus: 'PNVL' });
    expect(show(s.option)).toBe(PLAN);
  });
  it('follows a changed rule', () => {
    expect(tick(usual(), c('7:15', undefined, { settings: { ...settings, digToOfficeMin: 20 } })).option).toMatchObject({ reachPlace: at('8:51') });
  });
});

describe('way home', () => {
  const start = () => startHome(c('18:00'));
  const seat = () => chooseOption(start(), choicesFor(start(), c('18:00'))[0]!, at('18:01'));
  it('first the choice, then the steps', () => {
    expect(start()).toMatchObject({ dir: 'home', option: null, needChoice: null, startedAt: at('18:00') });
    expect(tick(start(), c('18:01'))).toEqual(start());
    expect(choicesFor(start(), c('18:00')).slice(0, 2).map((o) => o.kind)).toEqual(['seat', 'direct']);
    expect(choicesFor(start(), c('18:00'))[0]).toEqual(eveningOptions({ tt: HAND, date: THU, leftAt: at('18:00'), settings }).seat);
    expect(lines(seat(), c('18:11'))).toEqual([
      'done | 6:00 | Left office', 'now | 6:10 | Reach Digha Gaon station | 10 min walk', 'next | 6:19 | Get on the Thane train', 'next | 6:25 | Reach Thane | 9 min to change',
      'next | 6:34 | Get on the Panvel train | Starts here, seat chance', 'next | 7:21 | Get down at Khandeshwar', 'next | 7:26 | Home']);
  });
  it('missed the 6:19: the 6:24 makes the same train', () => {
    const s = missedCurrent(seat(), c('18:20'));
    expect(show(s.option)).toBe('99054 DIGH 6:24-6:29 TNA + 99049 TNA 6:34-7:21 KLMG = 7:26');
    expect(missedCurrent(s, c('18:25'))).toMatchObject({ option: null, needChoice: 'missed', from: 'DIGH' });
    expect(ifMissed(seat(), c('18:15')).map((o) => o.legs[0]!.tripId)).toEqual(['99054', '99486']);
  });
  it('missed the 6:34 at Thane: the next one that starts there', () => {
    const s = missedCurrent(seat(), c('18:35'));
    expect(show(s.option)).toBe('99051 TNA 7:14-8:01 KLMG = 8:06');
    expect(lines(s, c('18:36'))[0]).toBe('done | 6:34 | Missed');
  });
  it('missed the direct one: asks', () => {
    const s = chooseOption(start(), choicesFor(start(), c('18:00'))[1]!, at('18:01'));
    expect(missedCurrent(s, c('18:16'))).toMatchObject({ option: null, needChoice: 'missed', from: 'DIGH' });
  });
  it('6:19 is 5 min late: the 6:34 does not hold', () => {
    expect(tick(seat(), late('18:12', ['99250', 4])).needChoice).toBeNull();
    const s = tick(seat(), late('18:12', ['99250', 5]));
    expect(s.needChoice).toBe('late');
    // the next seat train is an hour later, so the direct one comes first
    const list = choicesFor(s, late('18:12', ['99250', 5]));
    expect(show(list[0])).toBe('99047 DIGH 6:15-6:56 KLMG = 7:01');
    expect(show(list[1])).toContain('99051 TNA 7:14-8:01 KLMG');
  });
  it('the seat comes first unless it takes more than 30 min longer', () => {
    const kinds = (hm: string) => choicesFor(startHome(c(hm)), c(hm)).slice(0, 2).map((o) => [o.kind, o.reachPlace]);
    expect(kinds('18:00')).toEqual([['seat', at('19:26')], ['direct', at('19:01')]]);
    expect(kinds('15:00')).toEqual([['direct', at('16:12')], ['seat', at('16:52')]]);
  });
  it('nothing left: asks with an empty list', () => {
    const s = startHome(c('22:40'));
    expect(choicesFor(s, c('22:40'))).toEqual([]);
  });
  it('goes past midnight', () => {
    const T = { id: 'A', line: 'trans', type: 'Slow', direction: 'down' as const, days: [4], stops: [['TNA', 1420], ['DIGH', 1425], ['NEU', 1449], ['KLMG', 1467], ['PNVL', 1472]] as [string, number][] };
    const tt = { ...HAND, trips: [T] }, k = (now: number, date = THU) => ctx(now, { tt, date });
    const h = startHome(k(1410)), s = chooseOption(h, choicesFor(h, k(1410))[0]!, 1411);
    expect(phaseOf(s, k(1430))).toBe('ride2');
    expect(phaseOf(s, k(10))).toBe('ride2');
    expect(tick(s, k(10, FRI)).done).toBe(false);
    expect(tick(s, k(35, FRI)).done).toBe(true);
    expect(trainsRunningNow(tt, FRI, 10)).toEqual([{ tripId: 'A', line: 'trans', from: 'TNA', to: 'PNVL', dep: -20 }]);
  });
});

describe('answers and records', () => {
  it('record of a trip', () => {
    let s = setSameTrain(setSeat(usual(), 'seat'), 'same');
    s = tick(s, late('8:20', ['99018', 2]));
    s = tick(s, c('8:43'));
    expect(recordFrom(s, evalOf(s, c('8:43')))).toEqual({
      id: `${THU}-office`, date: THU, dir: 'office', kind: 'seat', trains: [{ tripId: '98029', dep: at('7:23'), from: 'KLMG' }, { tripId: '99018', dep: at('7:43'), from: 'PNVL' }],
      mainDep: at('7:43'), mainFrom: 'PNVL', reachedAt: at('8:43'), delayMin: 2, seat: 'seat', sameTrain: 'same',
    });
  });
  it('another long train: the answers start again', () => {
    const s = setSeat(usual(), 'seat'), side = sideTrain({ tt: HAND, date: THU, plan: s.option, settings })!;
    expect(chooseOption(s, side, at('7:20')).seat).toBeNull();
    expect(chooseOption(s, s.option!, at('7:20')).seat).toBe('seat');
  });
  it('does not change its input', () => {
    const s = Object.freeze(usual()) as Session, k = late('7:24', ['98029', 15]);
    expect(() => { tick(s, k); missedCurrent(s, k); choicesFor(s, k); setSeat(s, 'seat'); }).not.toThrow();
  });
  it('maps address', () => {
    expect(mapsUrl({ ...settings, officePlace: 'Gate 2 & Co, Digha' })).toBe('https://www.google.com/maps/dir/?api=1&destination=Gate%202%20%26%20Co%2C%20Digha&travelmode=driving');
  });
});

describe('what Android watches', () => {
  const ids = (w: ReturnType<typeof watchPlanFor>) => w.legs.map((l) => l.tripId);
  it('no session: the usual morning, every day', () => {
    const w = watchPlanFor(null, HAND, THU, settings);
    expect(w).toEqual({
      v: 1, dir: 'office', date: null, changeMin: 5, lateAlertMin: 5, leaveLeadMin: 13, alerts: true, vibrate: true, walkEndMin: 10, endName: 'office',
      legs: [{ tripId: '98029', line: 'harbour', from: 'KLMG', to: 'PNVL', dep: 443, arr: 448 }, { tripId: '99018', line: 'trans', from: 'PNVL', to: 'DIGH', dep: 463, arr: 511 }],
    });
    expect(watchPlanFor(usual(), HAND, THU, settings)).toEqual(w);
    // on the weekend: the trains of Monday
    const sun = edit(HAND, (t) => (t.id === '98029' ? { ...t, days: [1, 2, 3, 4, 5] } : t));
    for (const d of [SAT, SUN, MON]) expect(ids(watchPlanFor(null, sun, d, settings))).toEqual(['98029', '99018']);
  });
  it('another way to office: only today', () => {
    const s = missedCurrent(usual(), c('7:24'));
    expect(watchPlanFor(s, HAND, THU, settings)).toMatchObject({ date: THU, dir: 'office' });
    expect(ids(watchPlanFor(s, HAND, THU, settings))).toEqual(['98031', '99018']);
  });
  it('the way home, then the usual morning again', () => {
    const h = startHome(c('18:00')), s = chooseOption(h, choicesFor(h, c('18:00'))[0]!, at('18:01'));
    expect(watchPlanFor(h, HAND, THU, settings)).toMatchObject({ date: THU, dir: 'home', legs: [] }); // not picked yet
    const w = watchPlanFor(s, HAND, THU, settings);
    expect(w).toMatchObject({ dir: 'home', date: THU, walkEndMin: 5, endName: 'home' });
    expect(ids(w)).toEqual(['99250', '99049']);
    expect(ids(watchPlanFor({ ...s, done: true }, HAND, THU, settings))).toEqual(['98029', '99018']);
  });
  it('no alerts about his usual trains when he missed them, or is in office already', () => {
    const s = missedCurrent(missedCurrent(usual(), c('7:24')), c('7:33'));
    expect(s.option).toBeNull();
    expect(watchPlanFor(s, HAND, THU, settings)).toMatchObject({ date: THU, dir: 'office', legs: [] });
    expect(watchPlanFor({ ...usual(), done: true }, HAND, THU, settings)).toMatchObject({ date: THU, legs: [] });
  });
  it('no timetable: no legs', () => { expect(watchPlanFor(null, { ...HAND, trips: [] }, THU, settings).legs).toEqual([]); });
  it('usual plan of the day is what the session starts with', () => { expect(usual().option).toEqual(usualPlan({ tt: HAND, date: THU, settings })); });
});

describe('the morning update changes his usual trains while he is at home', () => {
  const s = usual();
  it('7:43 is now 7:40: same trains, new time', () => {
    const n = tick(s, c('6:55', undefined, { tt: edit(HAND, (t) => (t.id === '99018' ? shift(t, -3) : t)) }));
    expect(n.option!.legs[1]).toMatchObject({ tripId: '99018', dep: at('7:40') });
    expect(n.needChoice).toBeNull();
  });
  it('7:43 is now 8:10: the best plan of the new timetable, on time', () => {
    const tt = edit(HAND, (t) => (t.id === '99018' ? shift(t, 27) : t));
    const n = tick(s, c('6:55', undefined, { tt }));
    expect(n.option!.id).toBe(usualPlan({ tt, date: THU, settings })!.id);
    expect(n.option!.lateMin).toBe(0);
    expect(tick(n, c('6:56', undefined, { tt }))).toBe(n);
  });
  it('7:43 is gone: a new plan, not a question', () => {
    const tt = edit(HAND, (t) => (t.id === '99018' ? null : t));
    const n = tick(s, c('6:55', undefined, { tt }));
    expect(n.option!.legs.some((l) => l.tripId === '99018')).toBe(false);
    expect(n.needChoice).toBeNull();
  });
  it('a train he picked himself stays', () => {
    const mine = chooseOption(s, sideTrain({ tt: HAND, date: THU, plan: s.option, settings })!, at('6:50'));
    const n = tick(mine, c('6:55', undefined, { tt: edit(HAND, (t) => (t.id === '99016' ? shift(t, 2) : t)) }));
    expect(n.option!.legs[0]).toMatchObject({ tripId: '99016', dep: at('7:25') });
  });
});

describe('a way home with a change on the way', () => {
  const c = (hm: string, live?: LiveMap) => ({ tt: seedTimetable, date: THU, now: at(hm), settings, live });
  // By rule and not by train number: the timetable inside the app is a new one every day.
  const { option: o, later } = eveningOptions({ ...c('16:10'), leftAt: at('16:10') }).via[0]!, [a, b] = o.legs as [Leg, Leg];
  const s = chooseOption(startHome(c('16:10')), o, at('16:11'));
  it('is a plan like every other one', () => {
    expect(tick(s, { ...c('16:12') }).needChoice).toBeNull();
    const l = stepsOf(s, c('16:12')).map((x) => x.title);
    expect(l).toEqual(['Left office', 'Reach Digha Gaon station', `Get on the ${stationName(a.terminus!)} train`, `Reach ${stationName(a.to)}`, 'Get on the Panvel train', 'Get down at Khandeshwar', 'Home']);
  });
  it('missed the second train: the next one from there, without a question', () => {
    const now = { ...c('16:10'), now: b.dep + 1 }, n = missedCurrent(s, { ...now, now: b.dep });
    expect(n.needChoice).toBeNull();
    expect(n.option!.legs).toHaveLength(1);
    expect(n.option!.legs[0]).toMatchObject({ from: b.from, to: 'KLMG', dep: later[0] });
  });
  it('missed the first train: he chooses at Digha Gaon', () => {
    const n = missedCurrent(s, { ...c('16:10'), now: a.dep });
    expect(n).toMatchObject({ needChoice: 'missed', from: 'DIGH' });
    const list = choicesFor(n, { ...c('16:10'), now: a.dep + 1 });
    expect(list.every((x) => x.legs[0]!.from === 'DIGH' && x.legs[0]!.dep > a.dep)).toBe(true);
    expect(new Set(list.map((x) => x.kind))).toEqual(new Set(['seat', 'direct', 'via']));
  });
  it('the first train is late: asks, and lists the trains from the station of the change', () => {
    const live = liveMap(report(a.tripId, 25, a.dep + 2)), cc = { ...c('16:10', live), now: a.dep + 2 }, n = tick(s, cc);
    expect(n.needChoice === 'late' || n.option!.id === o.id).toBe(true);
    if (n.needChoice === 'late') for (const x of choicesFor(n, cc)) if (x.legs[0]!.from !== 'DIGH') expect(x.legs[0]!.dep + 0).toBeGreaterThanOrEqual(a.arr + 25);
  });
});

describe('he is at Digha Gaon already (23 Dec, 6:17: the 6:15 was 4 min late)', () => {
  const c = (hm: string, live?: LiveMap): Ctx => ({ tt: HAND, date: THU, now: at(hm), settings, live });
  const seen = (delay: number, now: string, lastStop: string, positionKind = 'after-station'): LiveMap => {
    const l = report('99047', delay, at(now));
    return liveMap({ ...l, lastStop, positionKind });
  };
  const first = (s: Session, x: Ctx) => choicesFor(s, x).map((o) => o.legs[0]!.tripId);
  it('asks about the late train although it is on no list', () => {
    const s = startHome(c('18:17'), true);
    expect(first(s, c('18:17'))).not.toContain('99047');
    expect(lateCandidates({ ...c('18:17'), session: s }).map((t) => t.tripId)).toContain('99047');
    expect(lateCandidates({ ...c('18:17', seen(4, '18:17', 'DIGH')), session: s }).map((t) => t.tripId)).not.toContain('99047');
  });
  it('lists it while it still comes, and not when it has gone', () => {
    const s = startHome(c('18:17'), true);
    expect(first(s, c('18:17', seen(4, '18:17', 'TNA')))).toContain('99047');
    expect(first(s, c('18:19', seen(4, '18:19', 'DIGH', 'at-station')))).toContain('99047');
    expect(first(s, c('18:18', seen(4, '18:18', 'DIGH')))).not.toContain('99047');
    expect(first(s, c('18:20', seen(4, '18:20', 'TNA')))).not.toContain('99047');
  });
  it('from the office the walk counts, and a train that is late enough is on the list', () => {
    const s = startHome(c('18:10'));
    expect(first(s, c('18:10', seen(4, '18:10', 'TNA')))).not.toContain('99047');
    expect(first(s, c('18:10', seen(12, '18:10', 'TNA')))).toContain('99047');
  });
  it('mentions a train without a report for 6 minutes', () => {
    const e = (hm: string, live?: LiveMap) => eveningOptions({ ...c(hm, live), leftAt: at(hm), at: at(hm) }).unsure.map((o) => o.legs[0]!.tripId);
    expect(e('18:15')).toEqual([]);
    expect(e('18:17')).toEqual(['99047']);
    expect(e('18:17', seen(4, '18:17', 'TNA'))).toEqual([]);
    expect(e('18:22')).toEqual([]);
  });
  it('the plan starts at the station', () => {
    const x = c('18:17', seen(4, '18:17', 'TNA')), s = startHome(x, true), o = choicesFor(s, x).find((y) => y.legs[0]!.tripId === '99047')!;
    const n = chooseOption(s, o, x.now);
    expect(stepsOf(n, x)[0]).toMatchObject({ title: 'At Digha Gaon', time: at('18:17') });
    expect(stepsOf(n, x).find((y) => y.state === 'now')).toMatchObject({ id: 'board', time: at('18:19') });
  });
});
