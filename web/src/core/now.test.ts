/** One moment, one screen: a whole morning and a whole evening, tap by tap, on the real trains of 24 Dec 2026. */
import { describe, expect, it } from 'vitest';
import { chooseOption, couldNot, evaluate, legFor, outAt, rideStops, say, screenOf, startHome, startOffice, tick, waysNow } from './index.ts';
import type { Ctx, LiveMap, SeatPattern, Session, Settings, WayId } from './index.ts';
import { at, liveMap, REAL, report, settings, THU } from './testkit.ts';

const c = (hm: string, more: Partial<Ctx> = {}): Ctx => ({ tt: REAL, date: THU, now: at(hm), settings, ...more });
function now(s: Session, hm: string, o: { live?: LiveMap; settings?: Settings; pattern?: SeatPattern } = {}) {
  const set = o.settings ?? settings, ev = evaluate(s.option!, o.live, REAL, THU, at(hm), set);
  return screenOf(s, ev, at(hm), set, rideStops(s.option!, ev, REAL, o.live, at(hm), legFor(s, ev, at(hm), set)), o.pattern);
}
const id = (...a: Parameters<typeof now>) => now(...a).id;
const morning = startOffice(c('7:05')), left = say(morning, 'left');
const pick = (s: Session, way: WayId, hm: string) => chooseOption(s, waysNow(s.dir === 'office' ? null : s, s.dir, c(hm)).find((w) => w.id === way)!.option, at(hm));
const add = (s: Session, ...what: string[]) => what.reduce(say, s);

describe('the morning', () => {
  it('leave, which way, walk, wait', () => {
    expect(id(morning, '7:06')).toBe('leave');
    expect(id(morning, '7:20')).toBe('leave');
    expect(id(left, '7:18')).toBe('ways');
    const s = pick(left, 'panvel', '7:18');
    expect(id(s, '7:19')).toBe('walk');
    expect(id(s, '7:21')).toBe('wait');
    expect(id(say(s, 'at:KLMG'), '7:19')).toBe('wait');
  });
  it('no "which way" any more when the train has left or he missed one', () => {
    expect(id(left, '7:24')).toBe('unsure');
    expect(id({ ...left, missed: ['99016'] }, '7:18')).toBe('walk');
  });
  it('over Panvel: the board, then his train', () => {
    const s = add(pick(left, 'panvel', '7:18'), 'at:KLMG', 'on:98029');
    expect(now(s, '7:24')).toMatchObject({ id: 'look', leg: 0 });
    expect(id(s, '7:35')).toBe('look');
    const other: Session = { ...s, sameTrain: 'changed' };
    expect(now(other, '7:30')).toMatchObject({ id: 'next', leg: 1 });
    expect(id(other, '7:45')).toBe('unsure');
    const inIt = say(other, 'on:99018');
    expect(now(inIt, '7:44')).toMatchObject({ id: 'platform', leg: 1 });
    expect(id({ ...inIt, pf: '3' }, '7:44')).toBe('ask');
    expect(id({ ...inIt, pfAsked: true }, '7:44')).toBe('ask');
    // It is the same train: he sits in it already, and nobody asks for a platform.
    expect(now({ ...s, sameTrain: 'same' }, '7:31')).toMatchObject({ id: 'ask', leg: 1 });
  });
  it('over Nerul: ride, change here, the next train', () => {
    const s = add(pick(left, 'nerul', '7:18'), 'at:KLMG', 'on:98036');
    expect(now(s, '7:40')).toMatchObject({ id: 'ride', leg: 0 });
    expect(id(s, '7:49')).toBe('ride');
    expect(now(s, '7:50')).toMatchObject({ id: 'hop', leg: 0 });
    expect(id(s, '7:55')).toBe('hop');
    expect(now(say(s, 'off:98036'), '7:54')).toMatchObject({ id: 'next', leg: 1 });
    expect(id(pick(left, 'nerul', '7:18'), '7:40')).toBe('unsure');
    // The platform at Nerul is not in the timetable, so he is asked once.
    expect(id(add(s, 'off:98036', 'on:99208'), '8:02')).toBe('platform');
  });
  it('one train: no change, no platform', () => {
    const s = add(pick(left, 'direct', '7:18'), 'at:KLMG', 'on:99016');
    expect(id(s, '7:24')).toBe('ask');
    expect(id({ ...s, seat: 'standing' }, '7:30')).toBe('bag');
    expect(id({ ...s, seat: 'standing', bag: { trip: '99016', up: false } }, '7:30')).toBe('stand');
  });
});

describe('in the long train', () => {
  const s: Session = { ...add(pick(left, 'panvel', '7:18'), 'on:98029', 'on:99018'), sameTrain: 'changed', pf: '3' };
  const pattern: SeatPattern = { n: 4, ready: true, rows: [], none: 1, best: { at: 'NEU', n: 3 }, stood: 20 };
  it('standing: one tip before the station where seats get free', () => {
    const stand: Session = { ...s, seat: 'standing', bag: { trip: '99018', up: true } };
    // In another train he is asked again, and a seat from the start asks nothing.
    expect(id({ ...stand, bag: { trip: '99016', up: true } }, '8:03')).toBe('bag');
    expect(id({ ...stand, bag: undefined, seat: 'seat', seatAt: 'PNVL' }, '8:03')).toBe('sit');
    expect(id(stand, '8:03')).toBe('stand');
    expect(now(stand, '8:03', { pattern })).toMatchObject({ id: 'near', nextStop: { code: 'NEU', name: 'Nerul', time: at('8:06') } });
    expect(id(stand, '7:55', { pattern })).toBe('stand');
    expect(id(say(stand, 'near:NEU'), '8:03', { pattern })).toBe('stand');
    expect(id(stand, '8:03', { pattern: { ...pattern, ready: false } })).toBe('stand');
    expect(id(stand, '8:09', { pattern })).toBe('stand');
  });
  it('a seat on the way: "SEAT!" until he says right, or two stops later', () => {
    const got: Session = { ...s, seat: 'seat', seatAt: 'NEU', seatT: at('8:06') };
    expect(id(got, '8:07')).toBe('seat');
    expect(id(got, '8:13')).toBe('seat');
    expect(id(got, '8:17')).toBe('sit');
    expect(id({ ...got, seatOk: true }, '8:07')).toBe('sit');
    expect(id({ ...s, seat: 'seat', seatAt: 'PNVL', seatT: at('7:43') }, '7:45')).toBe('sit');
  });
  it('the next stop and how many are left', () => {
    expect(now({ ...s, seat: 'seat', seatAt: 'PNVL' }, '8:20')).toMatchObject({ id: 'sit', leg: 1, nextStop: { code: 'GNSL' }, stopsLeft: 4 });
  });
  it('get down: his stop is next and near, or as early as he wants', () => {
    const sit: Session = { ...s, seat: 'seat', seatAt: 'PNVL' };
    expect(id(sit, '8:27')).toBe('sit');
    expect(now(sit, '8:29')).toMatchObject({ id: 'down', nextStop: { code: 'DIGH' }, stopsLeft: 1 });
    expect(id(sit, '8:25', { settings: { ...settings, downLead: { office: 6, home: 2 } } })).toBe('down');
    // Also when he never said that he is in it: a call for nothing is better than a missed stop.
    expect(id(pick(left, 'panvel', '7:18'), '8:29')).toBe('down');
    expect(id(sit, '8:29', { live: liveMap(report('99018', 5, at('8:29'))) })).toBe('sit');
  });
  it('done when he says so, or some minutes later', () => {
    expect(id(s, '8:34')).toBe('down');
    expect(id(s, '8:36')).toBe('done');
    expect(id(say(s, 'off:99018'), '8:31')).toBe('done');
    expect(id({ ...s, done: true }, '8:50')).toBe('done');
  });
  it('could not: stay calm, then the train back, without questions', () => {
    const stuck = couldNot(s, c('8:32'));
    expect(id(stuck, '8:33')).toBe('stuck');
    expect(id(tick(stuck, c('8:35')), '8:35')).toBe('stuck');
    const back = outAt(stuck, c('8:36'));
    expect(now(back, '8:37')).toMatchObject({ id: 'wait', leg: 0 });
    expect(id(say(back, 'on:99011'), '8:41')).toBe('stand');
    expect(id(say(back, 'on:99011'), '8:43')).toBe('down');
  });
});

describe('the evening', () => {
  const h = startHome(c('17:59'));
  it('walk, wait, and Thane has the board question', () => {
    const s = pick(h, 'thane', '17:59');
    expect(id(s, '18:02')).toBe('walk');
    expect(id(s, '18:10')).toBe('wait');
    expect(id(say(s, 'on:99484'), '18:13')).toBe('look');
  });
  it('at Digha Gaon already: no walk', () => { expect(id(pick(startHome(c('18:05'), true), 'direct', '18:05'), '18:06')).toBe('wait'); });
  it('direct: ask, then Khandeshwar', () => {
    const s = say(pick(h, 'direct', '17:59'), 'on:99047');
    expect(id(s, '18:16')).toBe('ask');
    expect(now({ ...s, seat: 'standing' }, '18:54')).toMatchObject({ id: 'down', nextStop: { code: 'KLMG' } });
  });
});
