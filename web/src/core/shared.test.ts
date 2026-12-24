/**
 * The same facts in both languages. Android decides about alerts in Kotlin, the screen in TypeScript, and both must say
 * the same. This test works out the answers with the TypeScript code and compares them with fixtures/shared-cases.json.
 * SharedCasesTest.kt gives the same cases to the Kotlin code. After a wanted change of the rules:
 *   GOLOCAL_UPDATE=1 npx vitest run src/core/shared.test.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import {
  choicesFor, chooseOption, diffTimetable, evaluate, filterTimetable, fmt, HOLIDAYS, isHidden, isOnDay, isScheduleOn, missedCurrent, parseLive, runsOn, startHome, startOffice, stationName, tick, watchPlanFor, watchWeek,
} from './index.ts';
import type { Ctx, Days, LiveMap, Session, Settings, Timetable, Trip } from './index.ts';
import { effectiveDelay } from './delays.ts';
import { addDays, epochOf } from './time.ts';
import { at, edit, HAND, rawFile, report, settings, shift, THU } from './testkit.ts';

const FILE = fileURLToPath(new URL('./fixtures/shared-cases.json', import.meta.url));

/** Changes of the hand-collected timetable: minutes to move a train, null = gone, text = other type of train */
type Edits = Record<string, number | string | null>;
const change = (e: Edits): Timetable => edit(HAND, (t) => { const x = e[t.id]; return x === undefined ? t : x === null ? null : typeof x === 'string' ? { ...t, type: x } : shift(t, x); });
const TABLES: Record<string, Edits> = {
  same: {}, '7:43 is 7:40': { 99018: -3 }, '7:43 is 7:32': { 99018: -11 }, '7:23 is 7:27': { 98029: 4 }, '7:23 is gone': { 98029: null }, '7:43 is gone': { 99018: null },
  '7:43 is an AC train': { 99018: 'AC Slow' }, 'evening moved': { 99250: 2, 99049: -1, 99047: 6 }, '6:34 is gone': { 99049: null },
};

function schedule() {
  const out = [];
  for (let i = 0; i < 9; i++) {
    const date = addDays(THU, i);
    for (const o of [null, { date, mode: 'on' }, { date, mode: 'off' }, { date: addDays(date, -1), mode: 'off' }, { date: addDays(date, 1), mode: 'on' }] as const) out.push({ date, today: o, on: isScheduleOn(date, o) });
  }
  return out;
}

/** V2: the calendar. Same order in both languages: switch of today, marks, Monday to Friday. */
function dayTypes() {
  const days: Days = { '2026-12-25': { kind: 'holiday' }, '2026-12-26': { kind: 'work' }, '2026-12-28': { kind: 'leave' }, '2026-12-29': { kind: 'work', officeBy: 510 } }, cases = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(THU, i);
    for (const o of [null, { date, mode: 'on' }, { date, mode: 'off' }, { date: addDays(date, 1), mode: 'off' }] as const) cases.push({ date, today: o, on: isOnDay(date, o, days) });
  }
  return { days, cases };
}
/** V2: what a note means on Christmas (a Friday) and on the Thursday before */
function holidayTrains() {
  const notes = [null, 'Not on Sunday', 'Not on Sunday and Holiday', 'Not on Sunday and Holidays', '3 Coaches for Ladies from CSMT end, Not on Sunday and Holidays', 'AC, Not on Sunday and Holidays', 'AC, General on Sunday', 'AC, General on Sunday and Holiday', 'AC, General on Sunday and Holidays', 'Ladies Spl. General on Sunday and Holidays', 'Ladies Spl. General on Sunday'];
  const trip = (note: string | null) => ({ id: '1', type: note?.startsWith('AC') ? 'AC' : 'Slow', days: [0, 1, 2, 3, 4, 5, 6], ...(note ? { note } : {}) }) as unknown as Trip;
  return notes.flatMap((note) => [THU, '2026-12-25'].map((date) => ({ note, type: trip(note).type, date, runs: runsOn(trip(note), date), hidden: isHidden(trip(note), date) })));
}
/** V2: examples of what setWatch() gets. */
function weeks() {
  const c = (hm: string): Ctx => ({ tt: HAND, date: THU, now: at(hm), settings }), usual = startOffice(c('6:50')), home = startHome(c('18:00')), asked = missedCurrent(missedCurrent(usual, c('7:24')), c('7:33')), nerul = chooseOption(asked, choicesFor(asked, c('7:33')).find((o) => o.kind === 'nerul')!, at('7:33'));
  const days: Days = { '2026-12-25': { kind: 'holiday' }, '2026-12-26': { kind: 'work' }, '2026-12-28': { kind: 'work', officeBy: 510 } };
  const list: [string, string, Parameters<typeof watchWeek>[0]][] = [
    ['plain', '6:00', { session: null } as never], ['Christmas', '6:00', { session: null, date: '2026-12-25' } as never], ['marked days', '6:00', { session: null, days } as never],
    ['office by 8:30 today', '6:00', { session: null, days: { [THU]: { kind: 'work', officeBy: 510 } } } as never], ['office by 10:00 today', '6:00', { session: null, days: { [THU]: { kind: 'work', officeBy: 600 } } } as never],
    ['broken live status and the pass', '6:00', { session: null, health: { lastOkDay: '2026-12-21', badDays: ['2026-12-22', '2026-12-23'] }, pass: '2026-12-28' } as never], ['switched off', '6:00', { session: null, today: { date: THU, mode: 'off' } } as never],
    ['7:32 after a missed 7:23', '7:24', { session: missedCurrent(usual, c('7:24')) } as never], ['still choosing', '7:33', { session: asked } as never],
    ['way home', '18:01', { session: chooseOption(home, choicesFor(home, c('18:00'))[0]!, at('18:01')), days } as never], ['home', '19:40', { session: { ...home, done: true } } as never],
    ['over Nerul, bag on the rack', '7:40', { session: { ...nerul, bag: { trip: nerul.option!.legs[0]!.tripId, up: true } } } as never],
  ];
  return list.map(([name, hm, a]) => {
    const date = a.date ?? THU, set = { ...settings, passUntil: (a as { pass?: string }).pass ?? '' };
    return { name, date, now: at(hm), today: a.today ?? null, days: a.days ?? {}, week: watchWeek({ session: a.session, days: a.days, today: a.today, health: a.health, tt: HAND, date, settings: set, now: at(hm) }) };
  });
}

function live() {
  const NOW = Date.parse('2026-12-24T01:45:00Z'), iso = (ago: number) => new Date(NOW - ago * 1000).toISOString();
  const body = (delay: unknown, updatedAt: unknown = iso(40), id: unknown = '98029') => JSON.stringify({ source: 'x', updatedAt, trains: [null, { id: '1', delayMinutes: 50 }, { id, line: 'harbour', lastStop: 'NERUL', status: 'At NERUL', delayMinutes: delay, positionKind: 'at-station' }] });
  const none = '{"message":"The provider has no real-time report for this train."}', busy = '{"message":"A fresh live update is unavailable from the provider."}';
  const cases: [number, string][] = [
    ...[0, 6, -1, -30, 3.4, 3.5, '7', ' 8 ', 'x', '', null, {}, 300, 301, 9999].map((d): [number, string] => [200, body(d)]),
    ...[0, 299, 300, 301, 3600, -200, -359, -361, -7200].map((ago): [number, string] => [200, body(9, iso(ago))]),
    [200, body(9, '2026-12-24T07:14:30+05:30')], [200, body(9, 'soon')], [200, body(9, null)], [200, body(9, undefined, 98029)], [200, body(9, undefined, '98031')],
    ...[200, 400, 404, 500, 502, 503].flatMap((s): [number, string][] => [[s, none], [s, busy]]),
    ...[0, 204, 304, 400, 401, 403, 404, 429, 500, 502].flatMap((s): [number, string][] => [[s, ''], [s, body(9)], [s, '{"message":"no"}'], [s, '<html>']]),
    [200, '[]'], [200, 'null'], [200, '{"trains":{}}'], [200, '{"trains":[]}'], [401, none], [429, none],
  ];
  return cases.map(([status, text]) => {
    const r = parseLive('98029', status, text, NOW), map: LiveMap = { 98029: r };
    const d = effectiveDelay({ tripId: '98029', line: 'harbour', from: 'KLMG', dep: 443 }, map, HAND, THU, (NOW - epochOf(THU, 0)) / 60000);
    return { status, body: text, now: NOW, delay: d.source === 'live' ? d.delay : null, blocked: r.reason === 'blocked' };
  });
}

function hidden() {
  const kinds: [string, string?][] = [
    ['Slow'], ['AC'], ['AC Slow'], ['A.C. Fast'], ['Slow', 'AC'], ['Slow', 'AC train. General on Sunday'], ['Slow', 'Ladies Special'], ['Slow', 'LADIES SPL, general on Saturday & Sunday'],
    ['Slow', 'Ladies Special. General on weekends'], ['Slow', '3 Coaches for Ladies from CSMT end'], ['Slow', 'Non AC on Sat & Sun'], ['Slow', 'Non-AC'], ['Slow', 'May not run every day'], ['Slow', 'Backs up at Panvel'],
  ];
  return kinds.map(([type, note]) => ({ type, note: note ?? null, hidden: [0, 1, 2, 3, 4, 5, 6].filter((d) => isHidden({ type, note } as Trip, addDays('2026-12-27', d))) }));
}

function filtering() {
  const good = { id: 'G', line: 'trans', type: 'Slow', direction: 'up', stops: [['PNVL', 1000], ['DIGH', 1050]], days: [1] };
  const odd: unknown[] = [
    null, 5, 'x', [], {}, { ...good, id: null }, { ...good, id: '' }, { ...good, line: 'western' }, { ...good, stops: [['PNVL', 1000]] }, { ...good, stops: 'soon' },
    { ...good, stops: [['PNVL', 1000], ['DIGH', 1000]] }, { ...good, stops: [['PNVL', 1000], ['DIGH', 999]] }, { ...good, stops: [['PNVL', 1000], ['DIGH', 1801]] }, { ...good, stops: [['PNVL', '1000'], ['DIGH', 1050]] },
    { ...good, stops: [['PNVL', 1000.5], ['DIGH', 1050]] }, { ...good, stops: [['PNVL', 1000], null] }, { ...good, stops: [['', 1000], ['DIGH', 1050]] }, { ...good, days: [] }, { ...good, days: ['Mon', 9] }, { ...good, direction: 'left' },
    { ...good, stops: [['NEU', 1000], ['JNJ', 1005]] }, { ...good, id: 'H', stops: [['PNVL', 0], ['DIGH', 1800]] },
    good, { ...good, stops: [['PNVL', 1001], ['DIGH', 1050]] }, { ...good, days: [0, 6] },
    { ...good, id: 77, type: '', note: '  Ladies Special ', days: [3, 1, 1, 9], number: 'P1', stops: [['PNVL', 1000, null, '7'], ['NEU', 1023, 1022, '10A', 'RIGHT'], ['KPHN', 1030, 1020, 2, null], ['DIGH', 1050, 1060, null, 'UP'], ['TNA', 1055, 1055]] },
  ];
  const raw = [...rawFile(), ...odd];
  return { raw, trips: filterTimetable(raw, 'x').trips.map((t) => ({ id: t.id, line: t.line, type: t.type, direction: t.direction, days: t.days, note: t.note ?? null, stops: t.stops })).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : a.days[0]! - b.days[0]!)) };
}

/** Every plan he can be on -> what the phone must say about it. The words are those of docs/SPEC.md. */
function plans() {
  const c = (hm: string, more: Partial<Settings> = {}): Ctx => ({ tt: HAND, date: THU, now: at(hm), settings: { ...settings, ...more } });
  const usual = startOffice(c('6:50')), missed = missedCurrent(usual, c('7:24')), asked = missedCurrent(missed, c('7:33')), choices = choicesFor(asked, c('7:33'));
  const home = startHome(c('18:00')), ways = choicesFor(home, c('18:00'));
  const list: [string, Session, Partial<Settings>?][] = [
    ['usual', usual], ['usual, other settings', usual, { changeMin: 8, lateAlertMin: 10, leaveLeadMin: 20 }], ['7:32 after a missed 7:23', missed], ['still choosing', asked], ['office reached', { ...usual, done: true }],
    ['direct', chooseOption(asked, choices[0]!, at('7:33'))], ['via Nerul', chooseOption(asked, choices[1]!, at('7:33'))], ['home with a seat', chooseOption(home, ways[0]!, at('18:01'))],
    ['home direct', chooseOption(home, ways[1]!, at('18:01'))], ['alerts off', usual, { alerts: false }],
  ];
  return list.flatMap(([name, s, more]) => Object.entries(TABLES).map(([table, edits]) => {
    const set = { ...settings, ...more }, tt = change(edits), watch = watchPlanFor(s, HAND, THU, set), silent = !watch.legs.length || !watch.alerts;
    const first = silent ? 0 : watch.legs[0]!.dep, now = first - 12, x = silent ? null : tick(s, { tt, date: THU, now, settings: set }), option = x?.option ?? null;
    const gone = x?.needChoice === 'gone';
    const legs = !option || gone ? null : option.legs.map((l) => ({ tripId: l.tripId, dep: l.dep, arr: l.arr, platform: l.pfDep }));
    const leg = legs?.[0], office = option?.dir === 'office' && option.legs[0]!.from === 'KLMG';
    const leave = !option || !office ? null : gone ? { at: null, text: 'does not run today. Open GoLocal to see today\'s plan.' }
      : { at: leg!.dep - set.leaveLeadMin, text: `Catch the ${fmt(leg!.dep)} to ${stationName(option.legs[0]!.to)}${leg!.platform == null ? '' : `, platform ${leg!.platform}`}.` };
    const reports = [[null, null], [0, null], [4, 0], [5, 0], [8, 0], [10, null], [11, 0], [11, 1], [15, 12], [40, 6], [null, 5], [-1, 9]];
    const late = !legs ? [] : reports.map(([a, b]) => {
      const live: LiveMap = {}, delays: Record<string, number> = {};
      [a, b].forEach((d, i) => { if (d != null && legs[i]) { live[legs[i]!.tripId] = report(legs[i]!.tripId, Math.max(0, d), now); delays[legs[i]!.tripId] = d; } });
      const e = evaluate(option!, live, tt, THU, now, set), alerts: string[] = [];
      e.legs.forEach((l, i) => {
        if (l.source !== 'live' || l.delay < set.lateAlertMin) return;
        const next = option!.legs[i + 1], me = option!.legs[i]!;
        alerts.push(`Your ${fmt(me.dep)} is ${l.delay} min late / ${!next ? `You reach ${stationName(me.to)} at ${fmt(l.arr)}.` : e.brokenAt === i + 1 ? `You would miss the ${fmt(next.dep)}. Tap to choose another way.` : `You still catch the ${fmt(next.dep)} at ${stationName(me.to)}.`}`);
      });
      return { delays, alerts };
    });
    return { name, table, date: THU, now, watch, silent, gone, legs, leave, late, changes: silent ? [] : diffTimetable(HAND, tt, watch.legs) };
  }));
}

it('both languages say the same: the shared cases are up to date', () => {
  const now = JSON.parse(JSON.stringify({ tables: TABLES, schedule: schedule(), live: live(), hidden: hidden(), filtering: filtering(), plans: plans(), holidays: HOLIDAYS.map((h) => [h.date, h.name]), dayTypes: dayTypes(), holidayTrains: holidayTrains(), weeks: weeks() }));
  if (process.env.GOLOCAL_UPDATE) writeFileSync(FILE, JSON.stringify(now));
  const saved = JSON.parse(readFileSync(FILE, 'utf8'));
  for (const k of Object.keys(now)) expect(saved[k], k).toEqual(now[k]);
  // The cases are worth something only when they are different from each other.
  const alerts = now.plans.flatMap((p: { late: { alerts: string[] }[] }) => p.late.flatMap((l) => l.alerts));
  expect(alerts.filter((a: string) => /would miss/.test(a)).length).toBeGreaterThan(20);
  expect(alerts.filter((a: string) => /still catch/.test(a)).length).toBeGreaterThan(20);
  expect(now.plans.filter((p: { gone: boolean }) => p.gone).length).toBeGreaterThan(5);
});
