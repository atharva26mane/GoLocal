/** V2: holidays and leave, other office times, leave by, record, messages, pass, backup. */
import { describe, expect, it } from 'vitest';
import {
  bestMorning, chooseOption, choicesFor, daySettings, eveningOptions, evaluate, fmt, HOLIDAYS, holidayOn, holidayQuestion, isHidden, isOnDay, leaveByList, makeBackup, messageFor, missedCurrent,
  morningOptions, passText, readBackup, recordOf, runsOn, seatTrainsHome, seedTimetable, startHome, startOffice, stepsFor, tick, trainsRunningNow, usualPlan, waUrl, yourTrains,
} from './index.ts';
import type { Ctx, Days, Session, Trip, TripRecord } from './index.ts';
import { addDays, isWorkday, weekday } from './time.ts';
import { at, ctx, edit, evalOf, FRI, HAND, liveMap, MON, PLAN, report, SAT, settings, show, SUN, THU } from './testkit.ts';

const tt = seedTimetable;

describe('days', () => {
  it('order: switch of today, then the calendar, then Monday to Friday', () => {
    const days: Days = { [THU]: { kind: 'leave' }, [FRI]: { kind: 'holiday' }, [SAT]: { kind: 'work' }, [MON]: { kind: 'work', officeBy: 510 } };
    expect([THU, FRI, SAT, SUN, MON].map((d) => isOnDay(d, null, days))).toEqual([false, false, true, false, true]);
    expect([THU, FRI, SAT, SUN, MON].map((d) => isOnDay(d))).toEqual([true, true, false, false, true]);
    expect(isOnDay(THU, { date: THU, mode: 'on' }, days)).toBe(true);
    expect(isOnDay(SAT, { date: SAT, mode: 'off' }, days)).toBe(false);
    expect(isOnDay(SAT, { date: THU, mode: 'off' }, days)).toBe(true);
  });
  it('office time of one day', () => {
    const days: Days = { [THU]: { kind: 'work', officeBy: 510 }, [FRI]: { kind: 'leave', officeBy: 510 } };
    const one = daySettings(settings, days, THU);
    expect(one.officeBy).toBe(510);
    expect(daySettings(settings, days, THU)).toBe(one);
    expect(daySettings(one, days, THU)).toBe(one);
    expect(daySettings(settings, days, FRI)).toBe(settings);
    expect(daySettings(settings, undefined, THU)).toBe(settings);
    expect(settings.officeBy).toBe(540);
  });
  it('the list of holidays', () => {
    expect(HOLIDAYS).toHaveLength(23);
    expect(new Set(HOLIDAYS.map((h) => h.date)).size).toBe(23);
    expect(HOLIDAYS.every((h) => addDays(h.date, 0) === h.date && h.name)).toBe(true);
    expect(HOLIDAYS.filter((h) => h.approx).map((h) => h.name)).toEqual(['Ramzan Id', 'Bakri Id', 'Muharram']);
    expect(holidayOn(FRI)?.name).toBe('Christmas');
    expect(holidayOn(THU)).toBeNull();
  });
  it('asks about a holiday from 2 days before, until he has answered, and only for days he would work', () => {
    const ask = (d: string, days: Days = {}, asked: Record<string, true> = {}) => holidayQuestion(d, days, asked)?.date ?? null;
    expect(['2026-12-22', '2026-12-23', THU, FRI, SAT].map((d) => ask(d))).toEqual([null, FRI, FRI, FRI, null]);
    expect(ask(THU, { [FRI]: { kind: 'holiday' } })).toBeNull();
    expect(ask(THU, { [FRI]: { kind: 'work' } })).toBeNull();
    expect(ask(THU, {}, { [FRI]: true })).toBeNull();
    expect(ask('2027-05-01')).toBeNull(); // Maharashtra Day is a Saturday
  });
});

describe('trains on a public holiday', () => {
  const trip = (o: Partial<Trip>): Trip => ({ id: '1', line: 'trans', type: 'Slow', direction: 'up', stops: [['PNVL', 460], ['DIGH', 510]], days: [0, 1, 2, 3, 4, 5, 6], ...o });
  it.each([
    ['Not on Sunday and Holidays', false], ['Not on Sunday and Holiday', false], ['3 Coaches for Ladies from CSMT end, Not on Sunday and Holidays', false], ['Except public holidays', false],
    ['Not on Sunday', true], ['AC, General on Sunday and Holidays', true], ['May not run every day', true], [undefined, true],
  ])('%s: runs on Christmas %s', (note, runs) => {
    expect(runsOn(trip({ note }), FRI)).toBe(runs);
    expect(runsOn(trip({ note }), THU)).toBe(true);
  });
  it.each([
    [{ type: 'AC', note: 'AC, General on Sunday and Holidays' }, false], [{ type: 'AC', note: 'AC, General on Sunday and Holiday' }, false], [{ note: 'Ladies Spl. General on Sunday and Holidays' }, false],
    [{ type: 'AC', note: 'AC, General on Sunday' }, true], [{ note: 'Ladies Spl. General on Sunday' }, true], [{ type: 'AC', note: 'AC, Not on Sunday and Holidays' }, true], [{ type: 'AC' }, true],
    [{ type: 'AC', note: 'General on Sunday, not on holidays' }, true],
  ])('%o hidden on Christmas: %s', (o, hidden) => {
    expect(isHidden(trip(o), FRI)).toBe(hidden);
    expect(isHidden(trip(o), THU)).toBe(true);
  });
  it('the whole planner knows it: no train on Christmas that does not run', () => {
    const off = new Set(tt.trips.filter((t) => /not on sunday and holiday/i.test(t.note ?? '')).map((t) => t.id));
    expect(off.size).toBeGreaterThan(40);
    const used = (date: string) => {
      const out = new Set<string>();
      for (let m = 330; m < 1380; m += 9) {
        const e = eveningOptions({ tt, date, leftAt: m, settings }), list = [...morningOptions({ tt, date, from: 'KLMG', at: m, settings }), ...e.more, e.seat, e.direct];
        for (const o of list) for (const l of o?.legs ?? []) out.add(l.tripId);
        for (const x of e.via) for (const l of x.option.legs) out.add(l.tripId);
        for (const x of trainsRunningNow(tt, date, m)) out.add(x.tripId);
      }
      for (const x of seatTrainsHome({ tt, date, from: 0, settings })) out.add(x.tripId);
      for (const x of leaveByList({ tt, date, from: 0, settings })) out.add(x.seatTripId);
      return [...out].filter((id) => off.has(id)).length;
    };
    expect(used(THU)).toBeGreaterThan(20);
    expect(used(FRI)).toBe(0);
    expect(used(SUN)).toBe(0);
  });
  it('a train of the plan that does not run on the holiday is gone', () => {
    const t2 = edit(HAND, (t) => (t.id === '98029' ? { ...t, note: 'Not on Sunday and Holidays' } : t));
    expect(show(usualPlan({ tt: t2, date: THU, settings }))).toBe(PLAN);
    expect(usualPlan({ tt: t2, date: FRI, settings })!.legs[0]!.tripId).toBe('98031');
  });
});

describe('another office time', () => {
  const alert = (o: { legs: { dep: number }[] }) => o.legs[0]!.dep - settings.leaveLeadMin;
  const times = Array.from({ length: 15 }, (_, i) => 450 + i * 15);
  it.each([['Thursday', THU], ['Christmas', FRI], ['Monday', MON]])('%s, 7:30 to 11:00: with a seat, on time, not much too early, and later when the office is later', (_n, date) => {
    let before = 0;
    for (const by of times) {
      const o = usualPlan({ tt, date, settings, days: { [date]: { kind: 'work', officeBy: by } } })!, why = `${fmt(by)}: ${show(o)}`;
      expect(o.lateMin, why).toBe(0);
      expect(o.reachPlace, why).toBeLessThanOrEqual(by);
      expect(by - o.reachPlace, why).toBeLessThanOrEqual(35);
      expect(o.legs[o.legs.length - 1]!.startsHere, why).toBe(true);
      expect(o.changeMins[0], why).toBeGreaterThanOrEqual(5);
      expect(o.changeMins[0], why).toBeLessThanOrEqual(22);
      expect(alert(o), why).toBeGreaterThanOrEqual(by - 120);
      expect(alert(o), why).toBeGreaterThanOrEqual(before);
      before = alert(o);
    }
  });
  it('known days', () => {
    const plan = (hm: string) => { const o = usualPlan({ tt, date: THU, settings: { ...settings, officeBy: at(hm) } })!; return `${fmt(alert(o))} ${show(o)}`; };
    expect(plan('8:30')).toBe('6:45 98023 KLMG 6:58-7:03 PNVL + 99016 PNVL 7:18-8:07 DIGH = 8:17');
    expect(plan('9:00')).toBe(`7:10 ${PLAN}`);
    expect(plan('9:30')).toBe('7:43 98037 KLMG 7:56-8:01 PNVL + 99022 PNVL 8:15-9:03 DIGH = 9:13');
  });
  it('the session, its steps and its choices use it', () => {
    const days: Days = { [THU]: { kind: 'work', officeBy: at('9:30') } }, c = (hm: string): Ctx => ({ tt, date: THU, now: at(hm), settings, days });
    const s = startOffice(c('6:30'));
    expect(s).toMatchObject({ startedAt: at('7:43'), option: { reachPlace: at('9:13'), lateMin: 0 } });
    const e = evaluate(s.option!, undefined, tt, THU, at('6:30'), settings, days);
    expect(e.lateMin).toBe(0);
    expect(stepsFor(s, e, at('6:30'), settings, days).at(-1)!.right).toBe('17 min early');
    expect(tick(s, c('7:00'))).toBe(s);
    const list = choicesFor(s, c('7:00'));
    expect(list[0]!.lateMin).toBe(0);
    expect(morningOptions({ tt, date: THU, from: 'KLMG', at: at('7:56'), settings, days })[0]!.lateMin).toBe(0);
    // missed: still on time for 9:30, so the next way is found with 9:30 in mind
    const m = missedCurrent(s, c('7:57'));
    expect(m.option ? m.option.lateMin : choicesFor(m, c('7:57'))[0]!.lateMin).toBeLessThanOrEqual(5);
  });
  it('a planned working Saturday follows the usual plan, a plain Saturday starts now', () => {
    expect(startOffice(ctx(at('7:30'), { date: SAT, days: { [SAT]: { kind: 'work' } } }))).toMatchObject({ startedAt: at('7:10'), option: { legs: [{ tripId: '98029' }, {}] } });
    expect(startOffice(ctx(at('7:30'), { date: SAT })).option?.legs[0]!.tripId).not.toBe('98029');
    expect(startOffice(ctx(at('7:30'), { date: THU, days: { [THU]: { kind: 'leave' } } })).option?.legs[0]!.tripId).not.toBe('98029'); // switched on in the middle of a day off
  });
  it('without a mark nothing changes', () => {
    expect(startOffice(ctx(at('6:50'), { days: {} }))).toEqual(startOffice(ctx(at('6:50'))));
    expect(bestMorning(morningOptions({ tt: HAND, date: THU, from: 'KLMG', at: at('7:15'), settings, days: {} }), settings)).toEqual(bestMorning(morningOptions({ tt: HAND, date: THU, from: 'KLMG', at: at('7:15'), settings }), settings));
  });
});

describe('leave office by', () => {
  const row = (x: { leaveBy: number; hopDep: number; seatDep: number; home: number }) => [x.leaveBy, x.hopDep, x.seatDep, x.home].map(fmt).join(' ');
  it('the real file', () => {
    const l = leaveByList({ tt, date: THU, from: at('17:30'), settings });
    expect(l.slice(0, 4).map(row)).toEqual(['5:30 5:43 5:54 6:46', '5:43 5:56 6:10 7:01', '6:11 6:24 6:34 7:26', '6:36 6:49 7:14 8:06']);
    expect(l[2]!.seatTripId).toBe('99049');
  });
  it('every row is true: leaving at that minute gives that seat train, one minute later does not', () => {
    for (const date of [THU, FRI, SUN]) for (const x of leaveByList({ tt, date, from: 960, settings })) {
      const go = (leftAt: number) => eveningOptions({ tt, date, leftAt, settings }).seat?.legs.at(-1)!.tripId;
      expect(go(x.leaveBy), row(x)).toBe(x.seatTripId);
      expect(go(x.leaveBy + 1), row(x)).not.toBe(x.seatTripId);
    }
  });
  it('from now on only, and longer ways to the station count', () => {
    expect(leaveByList({ tt, date: THU, from: at('17:31'), settings })[0]!.leaveBy).toBe(at('17:43'));
    expect(row(leaveByList({ tt, date: THU, from: at('17:20'), settings: { ...settings, digToOfficeMin: 20 } })[0]!)).toBe('5:20 5:43 5:54 6:46');
    expect(leaveByList({ tt, date: THU, from: 1435, settings })).toEqual([]);
  });
});

const rec = (i: number, o: Partial<TripRecord> = {}): TripRecord => ({
  id: `t${i}`, date: addDays('2026-11-02', i), dir: 'office', kind: 'seat', trains: [{ tripId: '98029', dep: 443, from: 'KLMG' }, { tripId: '99018', dep: 463, from: 'PNVL' }],
  mainDep: 463, mainFrom: 'PNVL', reachedAt: 521, delayMin: 3, seat: 'seat', sameTrain: null, ...o,
});
describe('his own record', () => {
  const trips = [
    ...Array.from({ length: 9 }, (_, i) => rec(i)), rec(9, { seat: 'standing', delayMin: 12 }), rec(10, { seat: null, delayMin: 0 }),
    rec(11, { dir: 'home', mainFrom: 'TNA', mainDep: 1114, trains: [{ tripId: '99049', dep: 1114, from: 'TNA' }] }),
    rec(12, { mainDep: 460, trains: [{ tripId: '99018', dep: 460, from: 'PNVL' }] }), // the same train, 3 minutes earlier after a new timetable
  ];
  it('of one train', () => {
    expect(recordOf(trips, { dir: 'office', mainFrom: 'PNVL', tripId: '99018' })).toEqual({ n: 12, seats: 10, answered: 11, avgDelay: 4, onTime: 11 });
    expect(recordOf(trips, { dir: 'office', mainFrom: 'PNVL', mainDep: 463 }).n).toBe(11);
    expect(recordOf(trips, { dir: 'home', mainFrom: 'PNVL', tripId: '99018' })).toEqual({ n: 0, seats: 0, answered: 0, avgDelay: 0, onTime: 0 });
    expect(recordOf([], { dir: 'home', mainFrom: 'TNA' }).n).toBe(0);
  });
  it('all trains, most used first', () => {
    const l = yourTrains([...trips].reverse());
    expect(l.map((x) => [x.tripId, x.mainDep, x.n])).toEqual([['99018', 460, 12], ['99049', 1114, 1]]);
    expect(yourTrains([])).toEqual([]);
  });
});

describe('messages', () => {
  const say = (kind: 'office' | 'home' | 'friend', s: Session, c: Ctx) => messageFor(kind, s, s.option ? evalOf(s, c) : null, settings, c.now);
  const usual = startOffice(ctx(at('6:50')));
  it('to office', () => {
    expect(say('office', usual, ctx(at('7:00')))).toBe('I will reach office at about 8:41.');
    const late = ctx(at('7:40'), { live: liveMap(report('99018', 32, at('7:40'))) });
    expect(say('office', usual, late)).toBe('My train is late. I will reach office at about 9:13.');
    const next = chooseOption(usual, choicesFor(missedCurrent(missedCurrent(usual, ctx(at('7:24'))), ctx(at('7:44'))), ctx(at('7:44')))[1]!, at('7:44'));
    expect(evalOf(next, ctx(at('7:45'))).lateMin).toBeGreaterThan(0);
    expect(say('office', next, ctx(at('7:45')))).toMatch(/^I am running late\. I will reach office at about 9:\d\d\.$/);
  });
  it('to a friend', () => {
    expect(say('friend', usual, ctx(at('7:00')))).toBe('I am taking the 7:23 from Khandeshwar. Are you coming?');
    expect(say('friend', usual, ctx(at('7:25')))).toBe('I am on the 7:23 from Khandeshwar, I reach Digha Gaon at 8:31.');
    expect(say('friend', usual, ctx(at('7:35')))).toBe('I am taking the 7:43 from Panvel. Are you coming?');
    expect(say('friend', usual, ctx(at('8:00')))).toBe('I am on the 7:43 from Panvel, I reach Digha Gaon at 8:31.');
    expect(say('friend', usual, ctx(at('8:33')))).toBe('I reached Digha Gaon at 8:31.');
  });
  it('on the way home, and without a train', () => {
    const home = startHome(ctx(at('18:00'))), way = chooseOption(home, choicesFor(home, ctx(at('18:00')))[0]!, at('18:00'));
    expect(say('home', way, ctx(at('18:05')))).toBe('I will reach home at about 7:26.');
    expect(say('home', home, ctx(at('18:05')))).toBe('I am on my way home.');
    expect(say('friend', home, ctx(at('18:05')))).toBe('I am looking for a train to Khandeshwar.');
  });
  it('WhatsApp links', () => {
    expect(waUrl('', 'a b&c?')).toBe('https://wa.me/?text=a%20b%26c%3F');
    for (const p of ['98200 12345', '+91 98200-12345', '098200 12345', '0091 9820012345']) expect(waUrl(p, 'x')).toBe('https://wa.me/919820012345?text=x');
    for (const p of ['12', 'office', '1234567890123456', null, undefined]) expect(waUrl(p, 'x')).toBe('https://wa.me/?text=x');
  });
});

it('train pass', () => {
  expect([-4, -3, -2, -1, 0, 1, 40].map((d) => passText(MON, addDays(MON, d)))).toEqual([
    null, 'Your train pass ends on Monday.', 'Your train pass ends on Monday.', 'Your train pass ends tomorrow.', 'Your train pass ends today.', 'Your train pass has ended.', 'Your train pass has ended.',
  ]);
  for (const x of ['', 'soon', '2026-99-99']) expect(passText(x, MON)).toBeNull();
});

describe('backup', () => {
  const full = makeBackup({
    savedAt: '2026-12-23T07:00:00.000Z', settings: { ...settings, officeBy: 555 }, trips: [rec(0), rec(1, { seat: null, sameTrain: 'same' })], learn: { PNVL: { same: 4, changed: 2 } },
    days: { [THU]: { kind: 'leave' }, [MON]: { kind: 'work', officeBy: 510 } }, contacts: [{ id: 'office', name: 'Office', phone: '9820012345' }], asked: { [FRI]: true },
  });
  const damaged = (f: (x: any) => void): unknown => { const x = structuredClone(full); f(x); return readBackup(JSON.stringify(x)); };
  it('comes back as it was', () => {
    expect(readBackup(JSON.stringify(full))).toEqual(full);
    expect(readBackup(`\uFEFF${JSON.stringify(full, null, 2)}`)).toEqual(full);
  });
  it('settings of V1 get the new ones, unknown things are left out', () => {
    const { wakeBeforeMin: _a, morningUntil: _b, lastCallMin: _c, lockStep: _d, location: _e, passUntil: _f, ...v1 } = full.settings;
    expect(readBackup(JSON.stringify({ ...full, settings: { ...v1, odd: 1 }, more: 'x' }))).toEqual(full);
  });
  it('anything wrong gives null', () => {
    for (const t of ['', '{', 'null', '[]', '{}', '"GoLocal"', JSON.stringify({ ...full, app: 'Other' }), JSON.stringify({ ...full, v: 2 }), JSON.stringify(full).slice(0, -20)]) expect(readBackup(t), t.slice(0, 30)).toBeNull();
    const bad: ((x: any) => void)[] = [
      (x) => delete x.trips, (x) => delete x.settings, (x) => delete x.days, (x) => delete x.learn, (x) => delete x.contacts, (x) => delete x.asked, (x) => { x.savedAt = 'today'; },
      (x) => { x.settings.officeBy = '9:00'; }, (x) => { x.settings.changeMin = 1; }, (x) => { x.settings.theme = 'pink'; }, (x) => { x.settings.passUntil = 'Monday'; }, (x) => { x.settings.alerts = 1; },
      (x) => { x.trips[0].date = '2026-02-30'; }, (x) => { x.trips[1].trains = []; }, (x) => { x.trips[1].delayMin = null; }, (x) => { x.trips[1].id = x.trips[0].id; }, (x) => { x.trips.push(null); }, (x) => { x.trips = {}; },
      (x) => { x.days.tomorrow = { kind: 'leave' }; }, (x) => { x.days[THU].kind = 'party'; }, (x) => { x.days[THU].officeBy = 9999; }, (x) => { x.learn.PNVL.same = -1; }, (x) => { x.learn.PNVL = 3; },
      (x) => { x.contacts[0].id = 'boss'; }, (x) => { x.contacts[0].phone = 98; }, (x) => { x.asked[FRI] = 'yes'; },
    ];
    bad.forEach((f, i) => expect(damaged(f), `case ${i}`).toBeNull());
  });
});

it('weekdays used here are what they say', () => { expect([THU, FRI, SAT, SUN, MON].map(weekday)).toEqual([4, 5, 6, 0, 1]); expect(isWorkday(FRI)).toBe(true); });
