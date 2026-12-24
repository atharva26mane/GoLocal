/** Checks that hold for every minute of the day, on every timetable we have. */
import { describe, expect, it } from 'vitest';
import {
  choicesFor, chooseOption, eveningOptions, evaluate, ifMissed, isHidden, missedCurrent, morningOptions, phase, rideStops, runsOn, seedTimetable, sideTrain, startHome, startOffice, stepsFor, tick,
} from './index.ts';
import type { Ctx, LiveMap, Option, Phase, Session, Timetable } from './index.ts';
import { originOf } from './runs.ts';
import { at, edit, FULL, HAND, liveMap, report, SAT, settings, SUN, THU } from './testkit.ts';

const AC = edit(FULL, (t) => (Number(t.id) % 5 === 0 ? { ...t, type: 'AC' } : Number(t.id) % 7 === 0 ? { ...t, note: 'Ladies Special. General on Sunday' } : t));
const TABLES: [string, Timetable][] = [['hand-collected', HAND], ['full runs', FULL], ['with AC trains', AC], ['inside the app', seedTimetable]];
const PHASES: Phase[] = ['before', 'board1', 'ride1', 'change', 'ride2', 'walk', 'done'];
const fail = (why: string, x: unknown): never => { throw new Error(`${why}: ${JSON.stringify(x)}`); };

function checkOption(o: Option, tt: Timetable, date: string, from: string, to: string, earliest: number) {
  const first = o.legs[0]!, last = o.legs[o.legs.length - 1]!;
  if (first.from !== from || last.to !== to) fail('wrong stations', o);
  if (first.dep < earliest) fail('leaves too early', { o, earliest });
  if (o.changes !== o.legs.length - 1 || o.changeMins.length !== o.changes) fail('changes', o);
  o.legs.forEach((l, i) => {
    if (l.arr <= l.dep) fail('arrives before it leaves', o);
    const t = tt.trips.find((x) => x.id === l.tripId && runsOn(x, date)) ?? fail('does not run today', o);
    if (isHidden(t, date)) fail('hidden train', o);
    if (l.startsHere !== (originOf(t) === l.from) || (l.startsHere && t.partial)) fail('startsHere', o);
    if (i > 0) {
      const p = o.legs[i - 1]!;
      if (p.to !== l.from || l.dep - p.arr < 5 || o.changeMins[i - 1] !== l.dep - p.arr) fail('change under 5 min', o);
      if (p.tripId === l.tripId) fail('same train twice', o);
      if (!l.startsHere && o.kind !== 'via') fail('second train must start there', o);
    }
  });
  if (o.kind === 'seat' && !last.startsHere) fail('seat train must start there', o);
  if (o.kind === 'direct' && o.changes) fail('direct has no change', o);
  if (o.reachStation !== last.arr) fail('arrival', o);
}

describe.each(TABLES)('%s', (_n, tt) => {
  it('every morning option is a real one', () => {
    let n = 0;
    for (const date of [THU, SUN]) for (const from of ['KLMG', 'PNVL', 'NEU'] as const) for (let m = at('5:00'); m <= at('11:00'); m++) {
      const list = morningOptions({ tt, date, from, at: m, settings }), kinds: Record<string, number> = {};
      for (const o of list) {
        checkOption(o, tt, date, from, 'DIGH', m);
        if (o.reachPlace !== o.reachStation + 10 || o.lateMin !== Math.max(0, o.reachPlace - 540)) fail('office time', o);
        kinds[o.kind] = (kinds[o.kind] ?? 0) + 1;
        n++;
      }
      if (Object.values(kinds).some((k) => k > 3) || new Set(list.map((o) => o.id)).size !== list.length) fail('more than 3 of a kind, or doubles', list);
      // on time first, inside that the fewest changes
      if (list[1] && list[0]!.lateMin > 0 && list.some((o) => o.lateMin === 0)) fail('late one first', list);
    }
    expect(n).toBeGreaterThan(1000);
  });
  it('every evening option is a real one', () => {
    let n = 0;
    for (const date of [THU, SUN]) for (let m = at('15:00'); m <= at('21:00'); m++) {
      const r = eveningOptions({ tt, date, leftAt: m, settings });
      for (const o of [r.seat, r.direct, ...r.more]) if (o) { checkOption(o, tt, date, 'DIGH', 'KLMG', m + 13); if (o.reachPlace !== o.reachStation + 5 || o.lateMin) fail('home time', o); n++; }
      if (r.via.length > 4) fail('too many', r.via);
      for (const { option: o, later } of r.via) {
        checkOption(o, tt, date, 'DIGH', 'KLMG', m + 13);
        const [a, b] = o.legs, stops = (id: string) => tt.trips.find((x) => x.id === id)!.stops.map((s) => s[0]);
        if (o.kind !== 'via' || o.legs.length !== 2 || o.reachPlace !== o.reachStation + 5) fail('via', o);
        if (stops(a!.tripId).includes('KLMG') || stops(b!.tripId).includes('DIGH')) fail('the direct train needs no change', o);
        if (later.length > 2 || later.some((x, i) => x < (later[i - 1] ?? b!.dep))) fail('later trains', { o, later });
        n++;
      }
      const x = eveningOptions({ tt, date, leftAt: m, settings, from: 'TNA', at: m });
      for (const o of [x.seat, ...x.more]) if (o) checkOption(o, tt, date, 'TNA', 'KLMG', m);
    }
    expect(n).toBeGreaterThan(1000);
  });
  it('late trains never give a change that does not hold', () => {
    for (let m = at('6:30'); m <= at('9:00'); m += 2) {
      const live = liveMap(...tt.trips.filter((_, i) => i % 3 === 0).map((t, i) => report(t.id, (i * 7) % 23, m)));
      for (const o of morningOptions({ tt, date: THU, from: 'KLMG', at: m, settings, live })) {
        const e = evaluate(o, live, tt, THU, m, settings);
        if (e.broken || e.legs[0]!.dep < m) fail('broken option', { m, o, e });
        if (o.expected !== e.reachPlace) fail('expected time', { o, e });
      }
    }
  });
});

/** Walks through a trip minute by minute: one step is "now", nothing goes back, times are in order. */
function walk(start: Session, c0: Ctx, from: number, to: number, live: (m: number) => LiveMap | undefined = () => undefined): Session {
  let s = start, before = -1, done = 0;
  for (let m = from; m <= to; m++) {
    const c: Ctx = { ...c0, now: m, live: live(m) };
    s = tick(s, c);
    if (!s.option) return s;
    const e = evaluate(s.option, c.live, c.tt, s.date, m, settings), p = PHASES.indexOf(phase(s, e, m, settings)), steps = stepsFor(s, e, m, settings);
    if (p < before) fail('phase went back', { m, from: PHASES[before], to: PHASES[p] });
    before = p;
    const now = steps.filter((x) => x.state === 'now').length, d = steps.filter((x) => x.state === 'done').length;
    if (now !== (PHASES[p] === 'done' ? 0 : 1) || d < done) fail('steps', { m, steps });
    if (steps.map((x) => x.state).join() !== [...steps].map((x) => x.state).sort((a, b) => ['done', 'now', 'next'].indexOf(a) - ['done', 'now', 'next'].indexOf(b)).join()) fail('order of states', { m, steps });
    if (steps.some((x, i) => i > 0 && x.time < steps[i - 1]!.time) || new Set(steps.map((x) => x.key)).size !== steps.length) fail('order of times', { m, steps });
    if (!steps[steps.length - 1]!.end) fail('last step', steps);
    done = d;
    const stops = rideStops(s.option, e, c.tt, c.live, m);
    if (stops.filter((x) => x.state === 'now').length > 1 || stops.some((x, i) => i > 0 && x.time < stops[i - 1]!.time)) fail('stations', { m, stops });
  }
  return s;
}

describe('minute by minute', () => {
  const C = (tt: Timetable, date = THU): Ctx => ({ tt, date, now: at('6:30'), settings });
  it.each(TABLES)('whole morning, %s', (_n, tt) => {
    const s = startOffice(C(tt));
    expect(walk(s, C(tt), at('5:00'), at('11:00'))).toMatchObject({ done: true, needChoice: null });
    const side = sideTrain({ tt, date: THU, plan: s.option, settings });
    if (side) expect(walk(chooseOption(s, side, at('7:00')), C(tt), at('7:00'), at('11:00')).done).toBe(true);
  });
  it('mornings with late trains', () => {
    for (const [a, b] of [[8, 0], [10, 0], [0, 6], [9, 20], [3, 40]] as const) {
      const live = (m: number) => liveMap(report('98029', a, m), report('99018', b, m));
      expect(walk(startOffice(C(HAND)), C(HAND), at('6:30'), at('11:00'), live)).toMatchObject({ done: true, needChoice: null });
    }
  });
  it('every option he can choose, in the morning and in the evening', () => {
    for (let m = at('6:00'); m <= at('9:00'); m += 7) for (const from of ['KLMG', 'PNVL'] as const) for (const o of morningOptions({ tt: HAND, date: THU, from, at: m, settings })) {
      const s = chooseOption({ ...startOffice({ ...C(HAND), now: m }), option: null, startedAt: m, from }, o, m);
      if (!walk(s, C(HAND), m, o.reachPlace + 3).done) fail('not done', o);
    }
    for (let m = at('15:00'); m <= at('20:40'); m += 7) {
      const c: Ctx = { ...C(HAND), now: m }, h = startHome(c);
      for (const o of choicesFor(h, c)) if (!walk(chooseOption(h, o, m), c, m, o.reachPlace + 3).done) fail('not done', o);
    }
  });
  it('"Missed it" at any minute, again and again, never fails and never offers a missed train', () => {
    for (const date of [THU, SAT]) for (const tt of [HAND, FULL]) for (let m = at('6:00'); m <= at('11:00'); m += 3) {
      let s = startOffice({ tt, date, now: m, settings, followRoutine: false });
      for (let k = m; k < m + 60; k += 4) {
        const c: Ctx = { tt, date, now: k, settings }, before = s.option;
        ifMissed(s, c);
        s = missedCurrent(tick(s, c), c);
        const list = choicesFor(s, c);
        if (before && s.option?.legs.some((l) => s.missed.includes(l.tripId))) fail('missed train in the plan', s);
        if (list.some((o) => o.legs.some((l) => s.missed.includes(l.tripId)))) fail('missed train offered', list);
        if (!s.option && !s.done && list[0]) s = chooseOption(s, list[0], k);
      }
    }
  }, 30000);
});
