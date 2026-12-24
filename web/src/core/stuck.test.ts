/** The crowd does not let him out: where he ends up, and one trip in the record. Real timetable of 24 Dec 2026. */
import { describe, expect, it } from 'vitest';
import { chooseOption, couldNot, endsEarly, evaluate, outAt, phase, recordFrom, say, screenOf, startHome, startOffice, stuckText, tick, waysNow, withAC, rideStops } from './index.ts';
import type { Ctx, Session, WayId } from './index.ts';
import { at, liveMap, REAL, report, settings, THU } from './testkit.ts';
import { fmt } from './time.ts';

const c = (hm: string, more: Partial<Ctx> = {}): Ctx => ({ tt: REAL, date: THU, now: at(hm), settings, ...more });
const evalOf = (s: Session, x: Ctx) => evaluate(s.option!, x.live, x.tt, THU, x.now, settings);
/** He is in train number `n` of that way. */
function on(id: WayId, n: number, home = false): Session {
  const s0 = home ? startHome(c('18:09'), true) : startOffice(c('7:10')), w = waysNow(home ? s0 : null, s0.dir, c(home ? '18:09' : '7:18')).find((x) => x.id === id)!;
  let s = chooseOption(s0, w.option, at(home ? '18:09' : '7:18'));
  s.option!.legs.slice(0, n).forEach((l, i) => { if (i) s = say(s, `off:${s.option!.legs[i - 1]!.tripId}`); s = say(s, `on:${l.tripId}`); });
  return s;
}
const legs = (s: Session) => s.option!.legs.map((l) => `${l.from} ${fmt(l.dep)}-${fmt(l.arr)} ${l.to}`);

describe('could not get down', () => {
  it('Digha Gaon in the 7:43: Thane 8:36, back with the 8:41, office 8:56', () => {
    const s = couldNot(on('panvel', 2), c('8:32'));
    expect(s.overshot).toEqual({ at: 'DIGH', tripId: '99018' });
    expect(s.stuck).toMatchObject({ at: 'DIGH', next: 'TNA', arr: at('8:36'), ends: true });
    expect(stuckText(s.stuck!)).toBe('Get down at Thane 8:36. The 8:41 brings you back to Digha Gaon, 8:46.');
    const back = outAt(s, c('8:36'));
    expect(legs(back)).toEqual(['TNA 8:41-8:46 DIGH']);
    expect(back.option!.reachPlace).toBe(at('8:56'));
    expect(back).toMatchObject({ overshot: { at: 'DIGH' }, seat: null, needChoice: null });
    expect(back.stuck).toBeUndefined();
  });
  it('Khandeshwar in the 6:15: Panvel 7:01, back with the 7:09, there at 7:14', () => {
    const s = couldNot(on('direct', 1, true), c('18:57'));
    expect(s.stuck).toMatchObject({ next: 'PNVL', arr: at('19:01') });
    expect(legs(outAt(s, c('19:02')))).toEqual(['PNVL 7:09-7:14 KLMG']);
    expect(stuckText(s.stuck!)).toBe('Get down at Panvel 7:01. The 7:09 brings you back to Khandeshwar, 7:14.');
  });
  it('at the change, Nerul in the 7:36: Juinagar 7:56, then the 8:06', () => {
    const s = couldNot(on('nerul', 1), c('7:54'));
    expect(s.stuck).toMatchObject({ at: 'NEU', next: 'JNJ', arr: at('7:56'), ends: false });
    expect(legs(outAt(s, c('7:56')))).toEqual(['JNJ 8:06-8:26 DIGH']);
    expect(stuckText(s.stuck!)).toMatch(/brings you to Digha Gaon/);
  });
  it('nothing to do in no train, or where the train ends', () => {
    const s = startOffice(c('7:10'));
    expect(couldNot(s, c('7:15'))).toBe(s);
    const p = on('panvel', 1);
    expect(couldNot(p, c('7:28'))).toBe(p);
  });
  it('never an AC train on the way back, and the delay of his train counts', () => {
    const s = couldNot(on('panvel', 2), c('8:32', { tt: withAC(REAL, ['99011']) }));
    expect(s.stuck!.option!.legs[0]!.dep).toBeGreaterThan(at('8:41'));
    const late = couldNot(on('panvel', 2), c('8:40', { live: liveMap(report('99018', 8, at('8:40'))) }));
    expect(late.stuck!.arr).toBe(at('8:44'));
    expect(late.stuck!.option!.legs[0]!.dep).toBeGreaterThanOrEqual(at('8:48'));
  });
  it('stays on this screen while the clock goes on, and takes the train back by itself when he says nothing', () => {
    let s = couldNot(on('panvel', 2), c('8:32'));
    for (const hm of ['8:33', '8:36', '8:40']) {
      s = tick(s, c(hm));
      expect(phase(s, evalOf(s, c(hm)), at(hm), settings)).toBe('ride2');
      expect(screenOf(s, evalOf(s, c(hm)), at(hm), settings, []).id).toBe('stuck');
    }
    s = tick(s, c('8:41'));
    expect(s.stuck).toBeUndefined();
    expect(legs(s)).toEqual(['TNA 8:41-8:46 DIGH']);
  });
  it('no way back: he chooses from there', () => {
    const s = couldNot(on('panvel', 2), c('8:32')), out = outAt({ ...s, stuck: { ...s.stuck!, option: null } }, c('8:36'));
    expect(out).toMatchObject({ option: null, needChoice: 'missed', from: 'TNA' });
    expect(waysNow(out, 'office', c('8:36'))[0]!.option.legs[0]!.from).toBe('TNA');
  });
});

describe('the record', () => {
  it('one trip: the long train he was in, the real time, stuck', () => {
    const sat: Session = { ...on('panvel', 2), seat: 'seat', seatAt: 'NEU', seatT: at('8:06'), sameTrain: 'changed', pf: '3' };
    let s = outAt(couldNot(sat, c('8:32')), c('8:36'));
    s = say(s, 'on:99011');
    expect(s.seat).toBeNull();
    s = say(s, 'off:99011');
    s = tick(s, c('8:56'));
    expect(s.done).toBe(true);
    expect(recordFrom(s, evalOf(s, c('8:56')))).toMatchObject({
      id: '2026-12-24-office', kind: 'seat', mainDep: at('7:43'), mainFrom: 'PNVL', reachedAt: at('8:56'), out: 'stuck', overshot: 'DIGH', seat: 'seat', seatAt: 'NEU', stood: 23, pf: '3', sameTrain: 'changed',
      trains: [{ tripId: '98029' }, { tripId: '99018' }, { tripId: '99011' }],
    });
  });
  it('missed at the change: the long train is the one after it', () => {
    const s = { ...outAt(couldNot(on('nerul', 1), c('7:54')), c('7:56')), seat: 'standing' as const };
    expect(recordFrom(s, evalOf(s, c('8:10')))).toMatchObject({ kind: 'nerul', mainDep: at('8:06'), mainFrom: 'JNJ', overshot: 'NEU', out: 'stuck', trains: [{ tripId: '98036' }, { tripId: '99208' }] });
  });
});

describe('his train ends early', () => {
  it('goes on from that station with 5 minutes to change', () => {
    const s = endsEarly(on('panvel', 2), 'NEU', c('8:00'));
    expect(s.option!.legs[0]!.from).toBe('NEU');
    expect(s.option!.legs[0]!.dep).toBeGreaterThanOrEqual(at('8:11'));
    expect(s.missed).toContain('99018');
    expect(s.overshot).toBeUndefined();
  });
  it('a station that is not ahead of him changes nothing', () => {
    const s = on('panvel', 2);
    expect(endsEarly(s, 'VSH', c('8:00'))).toBe(s);
    expect(endsEarly(s, 'DIGH', c('8:00'))).toBe(s);
  });
});

it('three trains: the first one falls away when he is out of it, and is in the record', () => {
  const s0 = on('panvel', 1), [a, b] = s0.option!.legs as [NonNullable<Session['option']>['legs'][0], NonNullable<Session['option']>['legs'][0]];
  const third = { ...b, tripId: '99011', from: 'TNA', to: 'DIGH', dep: at('8:41'), arr: at('8:46') }, mid = { ...b, to: 'TNA', arr: at('8:36') };
  let s: Session = { ...s0, option: { ...s0.option!, kind: 'via', legs: [a, mid, third], changes: 2, changeMins: [15, 5], reachStation: at('8:46'), reachPlace: at('8:56') } };
  s = tick(say(s, `off:${a.tripId}`), c('7:29'));
  expect(s.option!.legs).toHaveLength(2);
  expect(screenOf(s, evalOf(s, c('7:29')), at('7:29'), settings, rideStops(s.option!, evalOf(s, c('7:29')), REAL, {}, at('7:29'))).id).toBe('wait');
  expect(recordFrom(s, evalOf(s, c('7:29'))).trains.map((t) => t.tripId)).toEqual([a.tripId, '99018', '99011']);
});
