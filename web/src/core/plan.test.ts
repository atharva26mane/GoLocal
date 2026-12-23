import { describe, expect, it } from 'vitest';
import { bestMorning, eveningOptions, fmt, isHidden, isScheduleOn, morningOptions, runsOn, seatTrainsHome, seedTimetable, sideTrain, usualPlan } from './index.ts';
import type { MorningArgs, Timetable, Trip } from './index.ts';
import { ladiesTip } from './rules.ts';
import { at, edit, FULL, HAND, MON, PLAN, PLAN_732, SAT, settings, shift, show, SUN, THU } from './testkit.ts';

const morning = (tt: Timetable, from: MorningArgs['from'], hm: string, more: Partial<MorningArgs> = {}) => morningOptions({ tt, date: THU, from, at: at(hm), settings, ...more });
const evening = (tt: Timetable, hm: string, more = {}) => eveningOptions({ tt, date: THU, leftAt: at(hm), settings, ...more });

describe.each([['hand-collected', HAND], ['full runs', FULL]])('morning, %s timetable', (_n, tt) => {
  it('usual plan is the 7:23 and the 7:43 from Panvel', () => {
    const p = usualPlan({ tt, date: THU, settings })!;
    expect(show(p)).toBe(PLAN);
    expect(p).toMatchObject({ kind: 'seat', dir: 'office', changes: 1, changeMins: [15], lateMin: 0 });
    expect(p.legs[0]).toMatchObject({ pfDep: 1, startsHere: false, line: 'harbour' });
    expect(p.legs[1]).toMatchObject({ startsHere: true, origin: 'PNVL', terminus: 'TNA', line: 'trans' });
  });
  it('offers the direct 7:23 beside it', () => {
    const o = sideTrain({ tt, date: THU, plan: usualPlan({ tt, date: THU, settings }), settings })!;
    expect(show(o)).toBe('99016 KLMG 7:23-8:07 DIGH = 8:17');
    expect(o.legs[0]).toMatchObject({ pfDep: 2, startsHere: false });
    expect(sideTrain({ tt, date: THU, plan: o, settings })).toBeNull();
    expect(sideTrain({ tt, date: THU, plan: null, settings })).toBeNull();
  });
  it('missed the 7:23: the 7:32 still makes the 7:43', () => {
    expect(show(bestMorning(morning(tt, 'KLMG', '7:24'), settings))).toBe(PLAN_732);
    expect(show(bestMorning(morning(tt, 'KLMG', '7:23', { exclude: ['98029'] }), settings))).toBe(PLAN_732);
  });
  it('missed both: no best one, direct first, then Nerul', () => {
    const list = morning(tt, 'KLMG', '7:33');
    expect(bestMorning(list, settings)).toBeNull();
    expect(show(list[0])).toBe('99018 KLMG 7:48-8:31 DIGH = 8:41');
    expect(show(list[1])).toBe('98036 KLMG 7:36-7:53 NEU + 99208 NEU 8:01-8:26 DIGH = 8:36');
    expect(list[1]!.legs[1]).toMatchObject({ startsHere: true, origin: 'NEU' });
  });
  it('at 8:16 nothing is on time: fastest first, then the next one', () => {
    const list = morning(tt, 'KLMG', '8:16');
    expect(list.every((o) => o.lateMin > 5)).toBe(true);
    expect(show(list[0])).toBe('99022 KLMG 8:20-9:03 DIGH = 9:13');
    expect(list[0]!.lateMin).toBe(13);
    expect(show(list[1])).toBe('98048 KLMG 8:31-8:48 NEU + 99214 NEU 9:09-9:34 DIGH = 9:44');
    expect(bestMorning(list, settings)).toBeNull();
  });
  it('missed the 7:43 at Panvel', () => {
    const list = morning(tt, 'PNVL', '7:44');
    expect(show(list[0])).toBe('98038 PNVL 7:47-8:09 NEU + 99210 NEU 8:21-8:46 DIGH = 8:56');
    expect(list[0]!.changeMins).toEqual([12]);
    expect(show(list[1])).toBe('99020 PNVL 8:04-8:51 DIGH = 9:01');
    expect(list[1]).toMatchObject({ lateMin: 1, kind: 'seat', changes: 0 });
  });
  it('a train leaving this very minute can still be taken, one minute later not', () => {
    expect(morning(tt, 'KLMG', '7:48').some((o) => o.legs[0]!.tripId === '99018')).toBe(true);
    expect(morning(tt, 'KLMG', '7:49').some((o) => o.legs[0]!.tripId === '99018')).toBe(false);
  });
  it('at Nerul: the train that starts there and the ones passing', () => {
    const list = morning(tt, 'NEU', '8:02');
    expect(list.map(show).slice(0, 2)).toEqual(['99018 NEU 8:06-8:31 DIGH = 8:41', '99210 NEU 8:21-8:46 DIGH = 8:56']);
  });
  it('never uses a train to Digha Gaon as a train to change from at Nerul', () => {
    for (const o of morning(tt, 'KLMG', '5:00', { }).concat(morning(tt, 'KLMG', '7:20'))) if (o.kind === 'nerul') expect(o.legs[0]!.line).toBe('harbour');
  });
  it('works on Saturday, Sunday and Monday too', () => {
    for (const date of [SAT, SUN, MON]) expect(show(usualPlan({ tt, date, settings }))).toBe(PLAN);
  });
});

describe('usual plan when the timetable changes: rules, not train numbers', () => {
  const plan = (tt: Timetable) => usualPlan({ tt, date: THU, settings });
  it('times move', () => {
    expect(show(plan(edit(HAND, (t) => (t.id === '98029' ? shift(t, -2) : t.id === '99018' ? shift(t, -3) : t)))))
      .toBe('98029 KLMG 7:21-7:26 PNVL + 99018 PNVL 7:40-8:28 DIGH = 8:38');
  });
  it('all numbers change', () => {
    expect(show(plan(edit(HAND, (t) => ({ ...t, id: `N${t.id}` }))))).toBe(PLAN.replaceAll('98029', 'N98029').replaceAll('99018', 'N99018'));
  });
  it('the 7:23 is gone', () => { expect(show(plan(edit(HAND, (t) => (t.id === '98029' ? null : t))))).toBe(PLAN_732); });
  it('the 7:43 is gone: via Nerul, still a seat and on time', () => {
    const p = plan(edit(HAND, (t) => (t.id === '99018' ? null : t)))!;
    expect(p).toMatchObject({ kind: 'nerul', lateMin: 0 });
    expect(show(p)).toContain('99208 NEU 8:01-8:26 DIGH = 8:36');
    expect(p.changeMins[0]!).toBeLessThanOrEqual(20);
  });
  it('the 7:43 becomes an AC train', () => { expect(plan(edit(HAND, (t) => (t.id === '99018' ? { ...t, type: 'AC' } : t)))!.legs.some((l) => l.tripId === '99018')).toBe(false); });
  it('nothing that starts at Panvel or Nerul makes it after 7:15: the direct 7:23', () => {
    const p = plan(edit(HAND, (t) => (t.stops[0]![1] > at('7:20') && t.stops.some((s) => s[0] === 'DIGH') ? null : t)))!;
    expect(show(p)).toBe('99016 KLMG 7:23-8:07 DIGH = 8:17');
  });
  it('office at 8:20: leaves earlier, with a seat and a calm change', () => {
    const tt = edit(HAND, (t) => (t.id === '99016' ? { ...t, stops: t.stops.filter((s) => s[0] !== 'KLMG') } : t));
    expect(show(usualPlan({ tt, date: THU, settings: { ...settings, officeBy: at('8:20') } }))).toBe('98023 KLMG 6:58-7:03 PNVL + 99016 PNVL 7:18-8:07 DIGH = 8:17');
  });
  it('nothing is on time: the way that is there first', () => {
    const p = plan(edit(HAND, (t) => (t.stops[0]![1] < at('8:50') && t.stops.some((s) => s[0] === 'DIGH') ? null : t)))!;
    expect(p.lateMin).toBeGreaterThan(0);
  });
  it('no trains at all: null and empty lists, never an error', () => {
    const none: Timetable = { ...HAND, trips: [] };
    expect(plan(none)).toBeNull();
    expect(morning(none, 'KLMG', '7:10')).toEqual([]);
    expect(bestMorning([], settings)).toBeNull();
    expect(evening(none, '18:00')).toEqual({ seat: null, direct: null, more: [], via: [], unsure: [] });
    expect(seatTrainsHome({ tt: none, date: THU, from: 0, settings })).toEqual([]);
  });
  it('the timetable inside the app gives a plan that is on time', () => {
    const p = usualPlan({ tt: seedTimetable, date: THU, settings })!;
    expect(p.lateMin).toBe(0);
    expect(p.legs[p.legs.length - 1]!.startsHere).toBe(true);
  });
  it('is not moved by live data or by the leave time setting', () => {
    expect(show(usualPlan({ tt: HAND, date: THU, settings: { ...settings, leaveLeadMin: 25 } }))).toBe(PLAN);
  });
});

describe.each([['hand-collected', HAND], ['full runs', FULL]])('evening, %s timetable', (_n, tt) => {
  it('leaving at 6:00', () => {
    const r = evening(tt, '18:00');
    expect(show(r.seat)).toBe('99250 DIGH 6:19-6:25 TNA + 99049 TNA 6:34-7:21 KLMG = 7:26');
    expect(r.seat).toMatchObject({ kind: 'seat', changeMins: [9], lateMin: 0 });
    expect(r.seat!.legs[0]!.pfDep).toBe(3);
    expect(r.seat!.legs[1]).toMatchObject({ startsHere: true, terminus: 'PNVL', tip: 'Avoid the 3 coaches at the Thane end. They are ladies coaches.' });
    expect(show(r.direct)).toBe('99047 DIGH 6:15-6:56 KLMG = 7:01');
    expect(r.via.map((v) => `${show(v.option)} ${v.later.map((x) => fmt(x))}`)).toEqual([
      '99253 DIGH 6:22-6:47 NEU + 98191 NEU 6:56-7:13 KLMG = 7:18 7:07,7:11', '99255 DIGH 6:34-6:59 NEU + 98193 NEU 7:07-7:24 KLMG = 7:29 7:11,7:21',
      '99257 DIGH 6:54-7:19 NEU + 98199 NEU 7:25-7:42 KLMG = 7:47 7:40,7:51',
    ]);
    expect(show(r.more[0])).toBe('99054 DIGH 6:24-6:29 TNA + 99049 TNA 6:34-7:21 KLMG = 7:26');
  });
  it('prefers a first train that leaves him 5 minutes for the same seat train', () => {
    // 6:12 is 3 min after he is at the station, 6:19 is calm, both make the 6:34
    expect(evening(tt, '17:59').seat!.legs[0]!.tripId).toBe('99250');
    // here only the 3 minute one makes the 5:54
    expect(show(evening(tt, '17:30').seat)).toBe('99480 DIGH 5:43-5:48 TNA + 99045 TNA 5:54-6:41 KLMG = 6:46');
  });
  it('missed the 6:19: the 6:24 makes the same train', () => {
    expect(show(evening(tt, '18:00', { at: at('18:20'), exclude: ['99250'] }).seat)).toBe('99054 DIGH 6:24-6:29 TNA + 99049 TNA 6:34-7:21 KLMG = 7:26');
  });
  it('already at Thane: only trains that start there', () => {
    const r = evening(tt, '18:00', { from: 'TNA', at: at('18:35') });
    expect(show(r.seat)).toBe('99051 TNA 7:14-8:01 KLMG = 8:06');
    expect(r.direct).toBeNull();
  });
  it('3 pm', () => {
    const r = evening(tt, '15:00');
    expect(show(r.direct)).toBe('99035 DIGH 3:25-4:07 KLMG = 4:12');
    expect(r.seat!.legs[1]!.tripId).toBe('99037');
  });
  it('8:40 pm still has a way home', () => { expect(show(evening(tt, '20:40').direct)).toBe('99059 DIGH 8:55-9:37 KLMG = 9:42'); });
  it('too late for every train: empty, no error', () => {
    expect(evening(tt, '22:30')).toMatchObject({ seat: null, direct: null, more: [], via: [] });
  });
  it('list on the Leaving office screen', () => {
    const l = seatTrainsHome({ tt, date: THU, from: at('17:54'), settings });
    expect(l.slice(0, 5).map((x) => [x.depThane, x.depDigha, x.atKhandeshwar])).toEqual(
      [['17:54', '17:59', '18:41'], ['18:10', '18:15', '18:56'], ['18:34', '18:39', '19:21'], ['19:14', '19:19', '20:01'], ['19:48', '19:53', '20:36']].map((r) => r.map(at)));
  });
});

describe('which trains count', () => {
  const trip = (o: Partial<Trip>): Trip => ({ id: '1', line: 'trans', type: 'Slow', direction: 'up', stops: [['PNVL', 460], ['DIGH', 510]], days: [0, 1, 2, 3, 4, 5, 6], ...o });
  it('days', () => {
    const t = trip({ days: [1, 2, 3, 4, 5, 6] });
    expect([THU, SAT, SUN, MON].map((d) => runsOn(t, d))).toEqual([true, true, false, true]);
  });
  it.each([
    [{ type: 'AC' }, true, true], [{ type: 'AC Slow' }, true, true], [{ note: 'AC Local' }, true, true],
    [{ type: 'AC', note: 'General on Sunday' }, true, false], [{ note: 'AC train, General on Saturday and Sunday' }, true, false],
    [{ type: 'AC', note: 'General on Saturday' }, true, true], [{ type: 'AC', note: 'Non-AC on Sunday' }, true, false],
    [{ note: 'Ladies Special' }, true, true], [{ note: 'LADIES SPL' }, true, true], [{ note: 'Ladies Special. General on Sunday/Saturday' }, true, false],
    [{ note: '3 Coaches for Ladies from CSMT end' }, false, false], [{ note: '3 ladies coaches at the Thane end' }, false, false],
    [{ note: 'Non AC' }, false, false], [{ note: 'Not on Sunday and holidays' }, false, false], [{ note: 'May not run every day' }, false, false], [{}, false, false],
  ])('%o hidden on Thursday %s, Sunday %s', (o, thu, sun) => {
    expect(isHidden(trip(o), THU)).toBe(thu);
    expect(isHidden(trip(o), SUN)).toBe(sun);
  });
  it('AC and ladies special trains are never offered', () => {
    const tt = edit(HAND, (t) => (t.id === '98029' ? { ...t, note: 'Ladies Special' } : t.id === '99016' ? { ...t, type: 'AC' } : t));
    expect(show(usualPlan({ tt, date: THU, settings }))).toBe(PLAN_732);
    expect(JSON.stringify(morning(tt, 'KLMG', '7:15'))).not.toMatch(/98029|99016/);
  });
  it('a train that does not run on Sunday is not offered on Sunday', () => {
    const has = (date: string) => evening(HAND, '18:00', { date }).via.map((x) => x.option.legs[0]!.tripId);
    expect(has(THU)).toContain('99255');
    expect(has(SUN)).not.toContain('99255');
  });
  it('marks trains that may not run', () => {
    expect(evening(HAND, '19:20').seat!.legs[1]).toMatchObject({ tripId: '99053', mayNotRun: true });
  });
  it('tip about ladies coaches', () => {
    expect(ladiesTip(trip({ note: '3 Coaches for Ladies from CSMT end' }))).toBe('Avoid the 3 coaches at the Thane end. They are ladies coaches.');
    expect(ladiesTip(trip({ note: '3 ladies coaches at the Thane end' }))).toBe('Avoid the 3 coaches at the Thane end. They are ladies coaches.');
    expect(ladiesTip(trip({ note: '3 Coaches for Ladies' }))).toBe('Avoid the 3 coaches. They are ladies coaches.');
    expect(ladiesTip(trip({ line: 'harbour', note: '3 Coaches for Ladies from CSMT end' }))).toContain('CSMT end');
    expect(ladiesTip(trip({}))).toBeUndefined();
  });
  it('schedule is on Monday to Friday, an override counts only for its date', () => {
    expect([THU, SAT, SUN, MON].map((d) => isScheduleOn(d, null))).toEqual([true, false, false, true]);
    expect(isScheduleOn(THU, { date: THU, mode: 'off' })).toBe(false);
    expect(isScheduleOn(THU, { date: SUN, mode: 'off' })).toBe(true);
    expect(isScheduleOn(SAT, { date: SAT, mode: 'on' })).toBe(true);
    expect(isScheduleOn(SUN, { date: SAT, mode: 'on' })).toBe(false);
  });
});

describe('around midnight', () => {
  // A train that starts at 23:50, and one of the next day at 0:20.
  const T = (id: string, dep: number, days: number[]): Trip => ({ id, line: 'trans', type: 'Slow', direction: 'down', days, stops: [['TNA', dep], ['DIGH', dep + 5], ['NEU', dep + 29], ['KLMG', dep + 47], ['PNVL', dep + 52]] });
  const tt: Timetable = { ...HAND, trips: [T('A', 1430, [4]), T('B', 20, [5])] };
  it('late Thursday evening sees the early Friday train', () => {
    const r = eveningOptions({ tt, date: THU, leftAt: 1430, settings });
    expect(show(r.direct)).toBe('B DIGH 12:25-1:07 KLMG = 1:12');
    expect(r.direct!.legs[0]!.dep).toBe(1465);
  });
  it('just after midnight sees the train of the day before', () => {
    expect(eveningOptions({ tt, date: '2026-12-25', leftAt: 0, at: 0, settings, from: 'DIGH' }).direct!.legs[0]).toMatchObject({ tripId: 'B', dep: 25 });
    expect(morningOptions({ tt, date: '2026-12-25', from: 'KLMG', at: 0, settings })).toEqual([]);
  });
});

describe('via Nerul never waits long for nothing', () => {
  it('skips a first train with a long wait when a later one catches the same second train', () => {
    for (let t = 420; t < 560; t++) {
      for (const o of morningOptions({ tt: HAND, date: THU, from: 'KLMG', at: t, settings }).filter((x) => x.kind === 'nerul')) {
        const better = morningOptions({ tt: HAND, date: THU, from: 'KLMG', at: o.legs[0]!.dep + 1, settings })
          .some((x) => x.kind === 'nerul' && x.legs[1]!.tripId === o.legs[1]!.tripId);
        expect(o.changeMins[0]! > 22 && better, `${t}: ${o.id}`).toBe(false);
      }
    }
  });
});
