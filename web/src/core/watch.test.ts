/** What Android gets for today and the next days. */
import { describe, expect, it } from 'vitest';
import { chooseOption, choicesFor, fmt, missedCurrent, seedTimetable, startHome, startOffice, usualPlan, watchWeek } from './index.ts';
import type { Ctx, Days, WatchDay, WeekArgs } from './index.ts';
import { addDays, isWorkday } from './time.ts';
import { at, edit, FRI, HAND, MON, SAT, settings, shift, SUN, THU } from './testkit.ts';

const tt = seedTimetable;
const week = (o: Partial<WeekArgs> = {}) => watchWeek({ session: null, tt, date: THU, settings, now: at('6:00'), ...o });
const c = (hm: string, o: Partial<Ctx> = {}): Ctx => ({ tt, date: THU, now: at(hm), settings, ...o });
const ids = (d: WatchDay) => d.legs.map((l) => l.tripId).join();
const day = (d: WatchDay) => [d.date, d.on ? 'on' : 'off', d.offText, d.leaveAt == null ? null : fmt(d.leaveAt), ids(d)];

describe('the week for Android', () => {
  it('a normal Thursday before Christmas', () => {
    const w = week(), d = w.days[0]!;
    expect(w).toMatchObject({ v: 2, changeMin: 5, lateAlertMin: 5, leaveLeadMin: 13, lastCallMin: 5, alerts: true, vibrate: true, lockStep: true, location: 'off', walkEndMin: { office: 10, home: 5 } });
    expect(w.days.map((x) => x.date)).toEqual(Array.from({ length: 10 }, (_, i) => addDays(THU, i)));
    expect(d).toMatchObject({ on: true, dir: 'office', leaveAt: at('7:10'), windowFrom: at('7:05'), windowUntil: at('9:30'), reachPlace: at('8:41'), extra: [], holiday: null, offText: null, next: { dep: at('7:32'), to: 'PNVL' } });
    expect(d.legs[0]).toMatchObject({ tripId: '98029', line: 'harbour', from: 'KLMG', to: 'PNVL', dep: at('7:23'), arr: at('7:28'), startsHere: false, terminus: 'PNVL' });
    expect(d.legs[0]!.runStart).toBeLessThan(at('6:30')); // it comes from CSMT
    expect(d.legs[1]).toMatchObject({ tripId: '99018', runStart: at('7:43'), startsHere: true, terminus: 'TNA' });
    expect(d.legs[0]!.near!.length).toBeGreaterThanOrEqual(2);
    expect(d.sample.length).toBeGreaterThanOrEqual(2);
    expect(w.days.map((x) => x.on)).toEqual([true, true, false, false, true, true, true, true, true, false]);
    expect(w.days[2]!.offText).toBe('Saturday, off by itself');
    expect(w.days[2]!.legs.length).toBe(2); // the switch on the widget may turn it on
    expect(w.routine).toMatchObject({ date: null, on: true, leaveAt: at('7:10'), extra: [], holiday: null });
    expect(ids(w.routine)).toBe(ids(d));
  });
  it('Christmas: the sentence until he has answered, the trains of a holiday', () => {
    const fri = (o: Partial<WeekArgs> = {}) => week(o).days[1]!;
    expect(fri()).toMatchObject({ on: true, holiday: 'Christmas', extra: ['Today is Christmas.'] });
    expect(fri({ asked: { [FRI]: true } })).toMatchObject({ on: true, holiday: 'Christmas', extra: [] });
    expect(fri({ days: { [FRI]: { kind: 'holiday' } } })).toMatchObject({ on: false, offText: 'Holiday', holiday: 'Christmas', extra: [] });
    const t2 = edit(HAND, (t) => (t.id === '98029' ? { ...t, note: 'Not on Sunday and Holidays' } : t)), w = week({ tt: t2 });
    expect([w.days[0], w.days[1], w.days[4], w.routine].map((x) => x!.legs[0]!.tripId)).toEqual(['98029', '98031', '98029', '98029']);
    expect(ids(week({ tt: t2, date: FRI }).routine).slice(0, 5)).toBe('98029'); // the routine is never made from a holiday
  });
  it('leave, a working Saturday, another office time, and the switch of today', () => {
    const days: Days = { [THU]: { kind: 'leave' }, [SAT]: { kind: 'work' }, [MON]: { kind: 'work', officeBy: at('8:30') } }, w = week({ days });
    expect(day(w.days[0]!).slice(0, 3)).toEqual([THU, 'off', 'Leave today']);
    expect(w.days[2]).toMatchObject({ on: true, offText: null, leaveAt: at('7:10') });
    expect(w.days[4]).toMatchObject({ on: true, leaveAt: at('6:45'), windowFrom: at('6:40'), reachPlace: at('8:17') });
    expect(w.days[5]!.leaveAt).toBe(at('7:10'));
    expect(w.routine.leaveAt).toBe(at('7:10'));
    expect(week({ days, today: { date: THU, mode: 'on' } }).days[0]).toMatchObject({ on: true, offText: null });
    expect(week({ today: { date: THU, mode: 'off' } }).days[0]).toMatchObject({ on: false, offText: 'Leave today', leaveAt: at('7:10') });
    expect(week({ today: { date: SUN, mode: 'off' } }).days[0]!.on).toBe(true); // an old switch
  });
  it('a late office time moves the end of the window', () => {
    for (const by of ['7:30', '9:15', '10:00', '11:00']) {
      const d = week({ days: { [THU]: { kind: 'work', officeBy: at(by) } } }).days[0]!;
      expect(d.leaveAt, by).toBe(usualPlan({ tt, date: THU, settings: { ...settings, officeBy: at(by) } })!.legs[0]!.dep - 13);
      expect(d.windowUntil, by).toBeGreaterThan(d.legs.at(-1)!.arr);
    }
  });
  it('the window opens before the alert, also when the alert comes earlier than usual', () => {
    expect(week({ settings: { ...settings, leaveLeadMin: 30 } }).days[0]).toMatchObject({ leaveAt: at('6:53'), windowFrom: at('6:53') });
  });
  it('the train pass and a broken live status in the alert', () => {
    const w = week({ settings: { ...settings, passUntil: MON }, health: { lastOkDay: '2026-12-21', badDays: ['2026-12-22', '2026-12-23'] }, asked: { [FRI]: true } });
    expect(w.days.map((d) => d.extra).slice(0, 9)).toEqual([
      ['Live status is not working.'], ['Your train pass ends on Monday.'], ['Your train pass ends on Monday.'], ['Your train pass ends tomorrow.'], ['Your train pass ends today.'],
      ['Your train pass has ended.'], ['Your train pass has ended.'], ['Your train pass has ended.'], [],
    ]);
    const health = { lastOkDay: '2026-12-21', badDays: ['2026-12-22', '2026-12-23'] };
    expect(week({ health, now: at('10:00') }).days.slice(0, 2).map((d) => d.extra)).toEqual([[], ['Today is Christmas.', 'Live status is not working.']]);
    expect(JSON.stringify(week({ health: { lastOkDay: THU, badDays: [] } }))).not.toContain('Live status');
  });
});

describe('the week while he travels', () => {
  const usual = startOffice(c('6:50'));
  it('on the usual plan: the same as without a trip', () => {
    const { said, ...today } = week({ session: usual }).days[0]!;
    expect(said).toEqual([]); // tells Android that he has answered nothing yet
    expect({ ...week({ session: usual }), days: [today, ...week({ session: usual }).days.slice(1)] }).toEqual(week());
  });
  it('missed the 7:23: the 7:32, and no alert to leave home', () => {
    const d = week({ session: missedCurrent(usual, c('7:24')), now: at('7:24') }).days[0]!;
    expect(d.legs.map((l) => l.dep)).toEqual([at('7:32'), at('7:43')]);
    expect(d).toMatchObject({ on: true, leaveAt: null, next: null, windowUntil: at('9:30') });
  });
  it('he picks a later train while still at home: the alert follows it', () => {
    const later = choicesFor(usual, c('6:55')).find((o) => o.legs[0]!.dep > at('7:32'))!, d = week({ session: chooseOption(usual, later, at('6:55')) }).days[0]!;
    expect(d.leaveAt).toBe(later.legs[0]!.dep - 13);
    expect(d.next!.dep).toBeGreaterThan(later.legs[0]!.dep);
  });
  it('from Panvel there is no way back home', () => {
    const at743 = missedCurrent(usual, c('7:44')), s = chooseOption(at743, choicesFor(at743, c('7:44'))[0]!, at('7:44'));
    expect(week({ session: s }).days[0]).toMatchObject({ leaveAt: null, next: null, legs: [{ from: 'PNVL' }, { from: 'NEU' }] });
  });
  it('still choosing, or already there: no trains today, everything else stays', () => {
    const asked = missedCurrent(missedCurrent(usual, c('7:24')), c('7:33')), plain = week();
    expect(asked.option).toBeNull();
    for (const session of [asked, { ...usual, done: true }, startHome(c('18:00')), { ...startHome(c('18:00')), done: true }]) {
      const w = week({ session });
      expect(w.days[0]).toMatchObject({ on: true, dir: session.dir, legs: [], leaveAt: null, next: null, sample: [] });
      expect([w.days.slice(1), w.routine]).toEqual([plain.days.slice(1), plain.routine]);
    }
  });
  it('the way home replaces today', () => {
    const home = startHome(c('18:00')), s = chooseOption(home, choicesFor(home, c('18:00'))[0]!, at('18:02')), w = week({ session: s, now: at('18:02') });
    expect(w.days[0]).toMatchObject({ on: true, dir: 'home', leaveAt: null, next: null, windowFrom: at('18:00'), windowUntil: at('20:30'), reachPlace: at('19:26'), extra: [] });
    expect(w.days[0]!.legs.map((l) => [l.from, l.dep, l.to])).toEqual([['DIGH', at('18:19'), 'TNA'], ['TNA', at('18:34'), 'KLMG']]);
    expect(week({ session: s, today: { date: THU, mode: 'off' } }).days[0]).toMatchObject({ on: false, offText: 'Leave today' });
  });
  it('a trip of yesterday does not count', () => { expect(week({ session: usual, date: FRI })).toEqual(week({ date: FRI })); });
});

describe('asked every minute', () => {
  it('stays the same text until something changes', () => {
    const first = JSON.stringify(week());
    for (let m = 0; m < 1440; m += 7) expect(JSON.stringify(week({ now: m }))).toBe(first);
    expect(JSON.stringify(week({ settings: { ...settings, leaveLeadMin: 14 } }))).not.toBe(first);
    expect(JSON.stringify(week({ days: { [MON]: { kind: 'leave' } } }))).not.toBe(first);
    expect(JSON.stringify(week())).toBe(first);
  });
  it('is quick', () => {
    week();
    const t0 = performance.now();
    for (let i = 0; i < 500; i++) week({ now: i });
    expect((performance.now() - t0) / 500).toBeLessThan(2);
  });
  it('a new timetable is seen at once', () => {
    expect(week({ tt: edit(tt, (t) => (t.id === '98029' ? shift(t, 2) : t)) }).days[0]!.leaveAt).toBe(at('7:12'));
  });
  it('an empty timetable gives days without trains, no error', () => {
    const w = week({ tt: { ...tt, trips: [] } });
    expect(w.days.every((d) => !d.legs.length && d.leaveAt === null && d.on === isWorkday(d.date!))).toBe(true);
  });
});
