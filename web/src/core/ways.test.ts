/** The four ways from Khandeshwar and from Digha Gaon, on the real timetable (Thursday 24 Dec 2026). */
import { describe, expect, it } from 'vitest';
import { choicesFor, chooseOption, evaluate, mapStops, missedCurrent, say, startHome, startOffice, wayName, wayOf, waysNow, withAC } from './index.ts';
import type { Ctx, Session, TripRecord, Way } from './index.ts';
import { at, liveMap, REAL, report, settings, THU } from './testkit.ts';
import { fmt } from './time.ts';

const c = (hm: string, more: Partial<Ctx> = {}): Ctx => ({ tt: REAL, date: THU, now: at(hm), settings, ...more });
/** "panvel 7:23+7:43 8:41" */
const line = (w: Way) => `${w.id} ${w.option.legs.map((l) => fmt(l.dep)).join('+')} ${fmt(w.option.reachPlace)}`;
const lines = (l: Way[]) => l.map(line);
const digha = (hm: string) => startHome(c(hm), true);
const trip = (date: string, from2: string | null): TripRecord => ({
  id: `${date}-home`, date, dir: 'home', kind: from2 ? (from2 === 'TNA' ? 'seat' : 'via') : 'direct', trains: [{ tripId: '1', dep: 1095, from: 'DIGH' }, ...(from2 ? [{ tripId: '2', dep: 1110, from: from2 }] : [])],
  mainDep: 1110, mainFrom: from2 ?? 'DIGH', reachedAt: 1200, delayMin: 0, seat: null, sameTrain: null,
});

describe('morning', () => {
  it('at 7:18 from home', () => {
    const w = waysNow(null, 'office', c('7:18'));
    expect(lines(w)).toEqual(['direct 7:23 8:17', 'panvel 7:23+7:43 8:41', 'nerul 7:36+8:01 8:36', 'vashi 7:36+8:12 8:46']);
    expect(w.map((x) => x.gap)).toEqual([null, 15, 8, 11]);
    expect(w.map((x) => x.seat)).toEqual(['stand', 'start', 'chance', 'chance']);
    expect(w.filter((x) => x.usual).map((x) => x.id)).toEqual(['panvel']);
    expect(w.map((x) => x.next && x.next.legs.map((l) => fmt(l.dep)).join('+'))).toEqual(['7:48', '7:32+7:43', '7:52+8:21', '7:52+8:32']);
    expect(w.map((x) => wayOf(x.option))).toEqual(['direct', 'panvel', 'nerul', 'vashi']);
  });
  it('the same after "I left", and never a train before he can be there', () => {
    const s: Session = { ...say(startOffice(c('7:10')), 'left'), leftAt: at('7:18') };
    expect(lines(waysNow(s, 'office', c('7:18')))[1]).toBe('panvel 7:23+7:43 8:41');
    expect(lines(waysNow(s, 'office', c('7:19'))).slice(0, 2)).toEqual(['direct 7:23 8:17', 'panvel 7:23+7:43 8:41']);
    // Left at 7:20: he is there at 7:25.
    expect(lines(waysNow({ ...s, leftAt: at('7:20') }, 'office', c('7:20'))).slice(0, 2)).toEqual(['direct 7:48 8:41', 'panvel 7:32+7:43 8:41']);
    // Still at home at 7:20, he has not said anything.
    expect(lines(waysNow(startOffice(c('7:10')), 'office', c('7:20')))[1]).toBe('panvel 7:32+7:43 8:41');
  });
  it('from Panvel, Nerul and Vashi after a missed train', () => {
    const miss = (from: string, id: string, dep: string): Session => ({ ...startOffice(c('7:10')), option: null, needChoice: 'missed', from, missed: [id], missedLegs: [{ tripId: id, dep: at(dep), from }] });
    expect(lines(waysNow(miss('PNVL', '99018', '7:43'), 'office', c('7:44')))).toEqual(['direct 8:04 9:01', 'nerul 7:47+8:21 8:56', 'vashi 7:47+8:32 9:06']);
    expect(lines(waysNow(miss('NEU', '99208', '8:01'), 'office', c('8:02')))).toEqual(['direct 8:06 8:41']);
    const v = waysNow(miss('VSH', '99418', '8:12'), 'office', c('8:13'));
    expect(lines(v)).toEqual(['direct 8:32 9:06']);
    expect(v[0]!.seat).toBe('chance');
  });
  it('another way only when there is no other', () => {
    const s: Session = { ...startOffice(c('7:10')), option: null, needChoice: 'missed', from: 'MNKD' };
    const w = waysNow(s, 'office', c('8:09'));
    expect(w).toHaveLength(1);
    expect(w[0]!.option.legs.at(-1)!.to).toBe('DIGH');
    expect(wayName(w[0]!.id, w[0]!.option)).toMatch(/^Via /);
    expect(choicesFor(s, c('8:09'))).toHaveLength(1);
  });
  it('a late train still counts, one that has left does not', () => {
    const live = liveMap(report('99016', 9, at('7:28')), report('98029', 0, at('7:28'), { lastStop: 'KLMG', positionKind: 'after-station' }));
    const s: Session = { ...startOffice(c('7:10')), option: null, needChoice: 'missed', from: 'KLMG', here: true };
    expect(lines(waysNow(s, 'office', c('7:28', { live }))).slice(0, 2)).toEqual(['direct 7:23 8:17', 'panvel 7:32+7:43 8:41']);
  });
  it('a train he found out to be an AC train is never offered again', () => {
    const tt = withAC(REAL, ['99016', '98036']);
    expect(lines(waysNow(null, 'office', c('7:18', { tt })))).toEqual(['direct 7:48 8:41', 'panvel 7:23+7:43 8:41', 'nerul 7:27+8:01 8:36', 'vashi 7:27+8:12 8:46']);
    expect(withAC(REAL, [])).toBe(REAL);
  });
  it('nothing when he sits in his last train', () => {
    const s = startOffice(c('7:10')), z = s.option!.legs[1]!;
    expect(waysNow(say(s, `on:${z.tripId}`), 'office', c('8:00'))).toEqual([]);
  });
});

describe('evening', () => {
  it('at Digha Gaon at 6:09', () => {
    const w = waysNow(digha('18:09'), 'home', c('18:09'));
    expect(w.map((x) => `${x.id} ${x.option.legs.map((l) => fmt(l.dep)).join('+')} ${fmt(x.option.reachStation)}`)).toEqual(['direct 6:15 6:56', 'thane 6:12+6:34 7:21', 'nerul 6:22+6:56 7:13', 'vashi 6:29+7:01 7:29']);
    expect(w.map((x) => x.seat)).toEqual(['stand', 'start', 'stand', 'stand']);
    expect(w.find((x) => x.usual)!.id).toBe('direct');
  });
  it('counts the walk from the office', () => {
    const w = waysNow(startHome(c('17:59')), 'home', c('17:59'));
    expect(lines(w)[0]).toBe('direct 6:15 7:01');
    expect(lines(waysNow(startHome(c('18:05')), 'home', c('18:05')))[0]).toBe('direct 6:39 7:26');
  });
  it('the usual way is the one he took most on his last trips home', () => {
    const trips = [trip('2026-12-23', 'TNA'), trip('2026-12-22', 'TNA'), trip('2026-12-21', null)];
    expect(waysNow(digha('18:09'), 'home', c('18:09'), trips).find((x) => x.usual)!.id).toBe('thane');
    expect(waysNow(digha('18:09'), 'home', c('18:09'), [trip('2026-12-23', 'NEU')]).find((x) => x.usual)!.id).toBe('nerul');
  });
  it('from Thane after a missed seat train', () => {
    let s = chooseOption(digha('18:09'), waysNow(digha('18:09'), 'home', c('18:09'))[1]!.option, at('18:09'));
    s = missedCurrent(say(say(s, 'on:99484'), 'off:99484'), c('18:35'));
    const w = waysNow(s, 'home', c('18:35'));
    expect(w[0]!.id).toBe('direct');
    expect(w.every((x) => x.option.legs[0]!.from === 'TNA')).toBe(true);
  });
});

it('always 5 minutes or more to change, at any minute, and no way twice', () => {
  for (let m = at('5:30'); m < at('22:30'); m += 9) for (const s of [null, startHome(c('18:00'), true)]) {
    const now: Ctx = { ...c('0:00'), now: m }, w = waysNow(s ? { ...s, startedAt: m } : null, s ? 'home' : 'office', now);
    expect(new Set(w.map((x) => x.id)).size).toBe(w.length);
    for (const x of w) for (const o of [x.option, x.next]) if (o) { expect(Math.min(99, ...o.changeMins)).toBeGreaterThanOrEqual(5); expect(o.legs[0]!.dep).toBeGreaterThanOrEqual(m); }
  }
});

describe('the map', () => {
  it('all stations, his way with times, the change marked', () => {
    const o = waysNow(null, 'office', c('7:18'))[1]!.option, list = mapStops(o, evaluate(o, {}, REAL, THU, at('7:18'), settings), c('7:18')), of = (code: string) => list.find((x) => x.code === code)!;
    expect(list).toHaveLength(17);
    expect([of('KLMG'), of('PNVL'), of('DIGH')].map((x) => [x.role, fmt(x.time!), x.leg])).toEqual([['from', '7:23', 0], ['change', '7:28', 0], ['to', '8:31', 1]]);
    expect(of('VSH')).toMatchObject({ role: 'off', time: null, leg: null });
    expect(of('NEU')).toMatchObject({ role: 'stop', leg: 1 });
  });
  it('over Vashi, with a late train', () => {
    const o = waysNow(null, 'office', c('7:18'))[3]!.option, live = liveMap(report('98036', 4, at('7:18')));
    const list = mapStops(o, evaluate(o, live, REAL, THU, at('7:18'), settings), c('7:18', { live })), of = (code: string) => list.find((x) => x.code === code)!;
    expect(fmt(of('KLMG').time!)).toBe('7:40');
    expect(of('VSH').role).toBe('change');
    expect(of('SNPD').role).toBe('stop');
  });
});
