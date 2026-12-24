/** The taps of the new screens and those made on notifications while the app was closed, with the real store. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { epochOf } from '../core/time.ts';
import { REAL, settings } from '../core/testkit.ts';
import type { Answer, TripRecord, WatchWeek } from '../core/index.ts';

const disk = new Map<string, string>();
let watch: WatchWeek | null = null, buzzed = 0;
const phone = {
  get: (k: string) => disk.get(k) ?? null, set: (k: string, v: string) => { disk.set(k, v); }, setWatch: (j: string) => { watch = JSON.parse(j) as WatchWeek; },
  setToday: () => {}, httpGet: () => {}, syncTimetable: () => {}, permissions: () => '{}', request: () => {}, testAlert: () => {}, openUrl: () => {}, systemBars: () => {}, vibrate: () => { buzzed++; },
  version: () => 'test', pinWidget: () => false, exit: () => {}, leftHome: () => {}, setReminder: () => {},
};
const THU = '2026-12-24', at = (hm: string) => { const [h, m] = hm.split(':').map(Number); return h! * 60 + m!; };
const clock = (hm: string, date = THU) => vi.setSystemTime(epochOf(date, at(hm)) + 5000);
async function start() {
  vi.resetModules();
  const st = await import('./store.ts'), act = await import('./actions.ts'), tap = await import('./now.ts');
  tap.applyAnswers();
  st.commit({});
  const now = (hm: string) => { clock(hm); st.clockTick(); }, s = () => st.getState(), trip = () => st.tripOf(s())!, screen = () => tap.nowOf(s(), trip()).id;
  return { st, act, tap, now, s, trip, screen };
}
const answers = (...l: [string, Answer['what'], string?][]) => disk.set('answers', JSON.stringify(l.map(([hm, what, tripId]) => ({ date: THU, at: at(hm), what, ...(tripId ? { tripId } : {}) }))));
beforeEach(() => { disk.clear(); buzzed = 0; watch = null; disk.set('timetable', JSON.stringify(REAL)); vi.useFakeTimers(); vi.stubGlobal('window', { GoLocalNative: phone }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('taps on the screens', () => {
  it('a whole morning over Panvel', async () => {
    clock('7:12');
    const a = await start();
    expect(a.screen()).toBe('leave');
    a.act.leftHome();
    expect(a.screen()).toBe('ways');
    a.tap.pickWay(a.tap.waysOf(a.s()).find((w) => w.id === 'panvel')!.option);
    expect(a.screen()).toBe('walk');
    a.now('7:20'); a.tap.atStation();
    expect(a.screen()).toBe('wait');
    a.now('7:23'); a.tap.gotOn(0);
    expect(a.screen()).toBe('look');
    a.now('7:30'); a.tap.boardIsOther();
    expect(a.screen()).toBe('next');
    a.now('7:41'); a.tap.gotOn(1);
    expect(a.screen()).toBe('platform');
    a.tap.platformWas('3');
    expect(a.screen()).toBe('ask');
    a.tap.stands(); a.tap.bagIs(true);
    expect(a.screen()).toBe('stand');
    expect(watch!.days[0]!.down).toMatchObject({ station: 'DIGH', bag: true, stuck: 'Get down at Thane 8:36. The 8:41 brings you back to Digha Gaon, 8:46.' });
    a.now('8:07'); a.tap.gotSeat();
    expect(a.screen()).toBe('seat');
    expect(a.s().session).toMatchObject({ seat: 'seat', seatAt: 'NEU' });
    a.tap.seatWasAt('SWDV'); a.tap.seatDone();
    expect(a.screen()).toBe('sit');
    expect(watch!.days[0]!.said).toContain('seat:99018');
    a.now('8:29');
    expect(a.screen()).toBe('down');
    a.now('8:31'); a.tap.gotDown();
    expect(a.screen()).toBe('done');
    expect(watch!.days[0]!.down).toBeNull();
    a.tap.outWas('push');
    expect(a.tap.asksDowns(a.s(), a.trip())).toBe(true);
    expect(watch!.days[0]!.ask).toBe(false);
    a.now('8:45');
    expect(a.s().session!.done).toBe(true);
    a.tap.saveDowns(['NEU', 'TAPG']);
    expect(a.tap.asksDowns(a.s(), a.trip())).toBe(false);
    expect(a.s().trips).toHaveLength(1);
    expect(a.s().trips[0]).toMatchObject({ seatAt: 'SWDV', stood: 19, out: 'push', downs: ['NEU', 'TAPG'], pf: '3', reachedAt: at('8:41') });
    expect(JSON.parse(disk.get('trips')!)).toEqual(a.s().trips);
  });
  it('a missed stop: one trip, and "ring earlier?" only while it would be earlier', async () => {
    clock('7:12');
    const a = await start();
    a.act.leftHome(); a.tap.pickWay(a.tap.waysOf(a.s())[1]!.option);
    a.now('7:43'); a.tap.gotOn(1); a.tap.platformWas(null); a.tap.sits();
    a.now('8:32'); a.tap.couldNotGetDown();
    expect(a.screen()).toBe('stuck');
    expect(watch!.days[0]!.down).toBeNull();
    a.now('8:36'); a.tap.outThere();
    expect(a.screen()).toBe('wait');
    expect(watch!.days[0]!.legs.map((l) => l.from)).toEqual(['TNA']);
    a.now('8:41'); a.tap.gotOn(0);
    a.now('8:46'); a.tap.gotDown();
    expect(a.tap.earlierOf(a.s(), a.trip())).toEqual({ at: 'RABE', min: 6 });
    expect(a.tap.asksDowns(a.s(), a.trip())).toBe(false);
    a.now('8:57');
    expect(a.s().trips).toHaveLength(1);
    expect(a.s().trips[0]).toMatchObject({ overshot: 'DIGH', out: 'stuck', reachedAt: at('8:56'), mainDep: at('7:43'), seat: 'seat' });
    a.tap.ringEarlier(true);
    expect(a.s().settings.downLead).toEqual({ office: 6, home: 2 });
    expect(a.tap.earlierOf(a.s(), a.trip())).toBeNull();
    a.tap.saveDowns(['NEU']);
    expect(a.s().trips[0]).toMatchObject({ downs: ['NEU'], overshot: 'DIGH', reachedAt: at('8:56') });
  });
  it('undo takes the last tap back', async () => {
    clock('7:12');
    const a = await start(), before = a.s().session;
    a.act.leftHome();
    a.act.undo();
    expect(a.s().session).toEqual(before);
  });
  it('an AC train goes away for good, and he gets another one at once', async () => {
    clock('7:15');
    const a = await start();
    a.act.leftHome();
    a.tap.isAC(0);
    expect(a.s().ac).toEqual(['98029']);
    expect(a.trip().option.legs.map((l) => l.tripId)).toEqual(['98031', '99018']);
    expect(JSON.parse(disk.get('ac')!)).toEqual(['98029']);
    const b = await start();
    expect(b.s().tt.trips.find((t) => t.id === '98029')!.type).toBe('AC');
    expect(b.tap.waysOf(b.s()).some((w) => w.option.legs.some((l) => l.tripId === '98029'))).toBe(false);
  });
  it('his train ends early at Nerul', async () => {
    clock('7:12');
    const a = await start();
    a.act.leftHome(); a.tap.pickWay(a.tap.waysOf(a.s())[1]!.option);
    a.now('7:43'); a.tap.gotOn(1);
    a.now('8:05'); a.tap.endsAt('NEU');
    expect(a.trip().option.legs[0]!.from).toBe('NEU');
    expect(a.screen()).toBe('wait');
  });
});

describe('taps while the app was closed', () => {
  it('put in at their own minute, in order, without buzzing, and only once', async () => {
    clock('7:12');
    let a = await start();
    clock('8:10');
    answers(['7:15', 'left'], ['7:24', 'on', '98029'], ['7:29', 'elsewhere', '98029'], ['7:44', 'on', '99018'], ['8:07', 'seat', '99018']);
    buzzed = 0;
    a = await start();
    expect(buzzed).toBe(0);
    expect(a.s().session).toMatchObject({ leftAt: at('7:15'), sameTrain: 'changed', seat: 'seat', seatAt: 'NEU', seatT: at('8:07') });
    expect(a.s().session!.said).toEqual(expect.arrayContaining(['left', 'on:98029', 'on:99018']));
    expect(a.s().now).toBe(at('8:10'));
    expect(a.s().snack).toBeNull();
    expect(JSON.parse(disk.get('answers')!)).toEqual([]);
    const session = a.s().session;
    a.tap.applyAnswers();
    expect(a.s().session).toBe(session);
  });
  it('the app is opened long after the trip: the record has his answers', async () => {
    clock('7:12');
    await start();
    clock('10:00');
    answers(['8:32', 'off', '99018'], ['8:33', 'push', '99018']);
    const a = await start();
    expect(a.s().trips).toHaveLength(1);
    expect(a.s().trips[0]).toMatchObject({ out: 'push', mainDep: at('7:43') });
  });
  it('could not get down, told on the notification', async () => {
    clock('7:12');
    let a = await start();
    clock('8:34');
    answers(['8:31', 'stuck', '99018']);
    a = await start();
    expect(a.screen()).toBe('stuck');
    expect(a.s().session!.stuck!.next).toBe('TNA');
  });
  it('old ones, unknown ones and those about another train are dropped', async () => {
    clock('7:30');
    disk.set('answers', JSON.stringify([{ date: '2026-12-23', at: 430, what: 'left' }, { date: THU, at: 440, what: 'dance' }, 7, { date: THU, at: 445, what: 'on', tripId: '1' }, { date: THU, at: at('9:00'), what: 'left' }]));
    const a = await start();
    expect(a.s().session!.said ?? []).toEqual([]);
    expect(JSON.parse(disk.get('answers')!)).toEqual([]);
    disk.set('answers', '{broken');
    expect(() => a.tap.applyAnswers()).not.toThrow();
  });
  it('on a new day the trip of yesterday is closed first', async () => {
    clock('18:00', '2026-12-23');
    disk.set('settings', JSON.stringify(settings));
    const old = await start();
    old.act.leaveNow();
    clock('7:20');
    answers(['7:14', 'left']);
    old.tap.applyAnswers();
    expect(old.s().session).toMatchObject({ date: THU, dir: 'office', leftAt: at('7:14') });
  });
});

it('new fields of settings and trips are read back, and nonsense is left out', async () => {
  clock('12:00');
  const rec: TripRecord = { id: 'a', date: '2026-12-23', dir: 'home', kind: 'direct', trains: [{ tripId: '99047', dep: 1095, from: 'DIGH' }], mainDep: 1095, mainFrom: 'DIGH', reachedAt: 1141, delayMin: 0, seat: 'seat', sameTrain: null, seatAt: 'NEU', downs: ['NEU'], overshot: 'KLMG' };
  disk.set('settings', JSON.stringify({ sounds: { down: 'silent', late: 'loud' }, downLead: { office: 5, home: 99 } }));
  disk.set('trips', JSON.stringify([rec, { ...rec, id: 'b', downs: 'NEU', overshot: 7 }]));
  disk.set('ac', JSON.stringify(['1', 2, '1', '']));
  const a = await start(), { makeBackup, readBackup } = await import('../core/index.ts'), s = a.s();
  expect(s.settings.sounds).toEqual({ ...settings.sounds, down: 'silent' });
  expect(s.settings.downLead).toEqual({ office: 5, home: 2 });
  expect(s.trips[0]).toEqual(rec);
  expect(s.trips[1]!.downs).toBeUndefined();
  expect(s.trips[1]!.overshot).toBeUndefined();
  expect(s.ac).toEqual(['1']);
  const file = makeBackup({ savedAt: '2026-12-24T10:00:00Z', settings: s.settings, trips: s.trips, learn: {}, days: {}, contacts: [], asked: {} });
  expect(readBackup(JSON.stringify(file))).toEqual(file);
  expect(readBackup(JSON.stringify({ ...file, settings: { ...s.settings, sounds: { down: 'loud' } } }))).toBeNull();
  const { sounds: _s, downLead: _d, ...older } = s.settings;
  expect(readBackup(JSON.stringify({ ...file, settings: older }))!.settings).toMatchObject({ sounds: settings.sounds, downLead: settings.downLead });
});

describe('no net on the way', () => {
  it('the late time stays, also when the app was closed and opened again without net', async () => {
    clock('7:20');
    let a = await start();
    a.act.leftHome(); a.tap.pickWay(a.tap.waysOf(a.s()).find((w) => w.id === 'direct')!.option);
    const l = a.trip().option.legs[0]!, by = (min: number, ago = 1) => a.st.commit({ live: { [l.tripId]: { tripId: l.tripId, ok: true, delayMin: min, updatedAt: Date.now() - ago * 60000, fetchedAt: Date.now() } } });
    by(8);
    a.now('7:40'); a.tap.gotOn(0);
    const e = () => a.trip().ev.legs[0]!;
    expect(e()).toMatchObject({ delay: 8, arr: l.arr + 8, old: true });
    a = await start(); // nothing in memory, no answer from the site
    expect(e()).toMatchObject({ delay: 8, arr: l.arr + 8 });
    a.now('8:10');
    expect(e().arr).toBe(l.arr + 8);
    expect(a.screen()).not.toBe('down');
    // The net is back and the train has caught up: the new number counts.
    by(3);
    expect(e()).toMatchObject({ delay: 3, arr: l.arr + 3 });
    expect(e().old).toBeUndefined();
  });
  it('the bag stays on the rack when he gets a seat, and is asked again in the next train', async () => {
    clock('7:12');
    const a = await start(); a.act.leftHome(); a.tap.pickWay(a.tap.waysOf(a.s()).find((w) => w.id === 'direct')!.option);
    const l = a.trip().option.legs[0]!;
    clock('7:35'); a.st.clockTick(); a.tap.gotOn(0); a.tap.stands();
    expect(a.screen()).toBe('bag');
    a.tap.bagIs(true); a.tap.gotSeat(); a.tap.seatDone();
    expect(a.screen()).toBe('sit');
    expect(a.tap.bagUp(a.trip(), 0)).toBe(true);
    expect(watch!.days[0]).toMatchObject({ bag: l.tripId, down: { bag: true } });
    answers(['7:50', 'bag', l.tripId]);
    clock('7:51'); a.tap.applyAnswers();
    expect(a.tap.bagUp(a.trip(), 0)).toBe(false);
    expect(watch!.days[0]!.bag ?? null).toBeNull();
  });
  it('go quicker: the other train becomes the plan, and "stay" brings the old one back with his answers', async () => {
    clock('18:00');
    const a = await start(); a.act.atStation();
    a.tap.pickWay(a.tap.waysOf(a.s()).find((w) => w.id === 'direct')!.option);
    const o = a.trip().option, l = o.legs[0]!;
    clock('18:25'); a.st.clockTick(); a.tap.gotOn(0); a.tap.stands(); a.tap.bagIs(true);
    a.act.openPage({ name: 'quicker' });
    const q = a.tap.quickerOf(a.s())!, x = q.stops.flatMap((y) => y.trains)[0]!;
    a.tap.switchTo(x);
    expect(a.s().page).toBeNull();
    expect(a.trip().option.legs.map((y) => y.tripId)).toEqual([l.tripId, x.leg.tripId]);
    expect(['ride', 'hop']).toContain(a.screen());
    expect(a.tap.quickerOf(a.s())).toMatchObject({ reach: q.reach, picked: x.leg.tripId });
    a.tap.stayIn();
    expect(a.trip().option.id).toBe(o.id);
    expect(a.s().session).toMatchObject({ seat: 'standing', bag: { trip: l.tripId, up: true } });
    // Again, and this time he really changes.
    a.tap.switchTo(a.tap.quickerOf(a.s())!.stops.flatMap((y) => y.trains)[0]!);
    const at2 = a.trip().ev.legs[0]!.arr;
    vi.setSystemTime(epochOf(THU, at2) + 5000); a.st.clockTick(); a.tap.gotDown();
    expect(a.screen()).toBe('next');
    expect(a.tap.quickerOf(a.s())).toBeNull();
    a.tap.gotOn(1);
    expect(a.s().session!.stay).toBeUndefined();
    vi.setSystemTime(epochOf(THU, a.trip().ev.reachPlace) + 5000); a.st.clockTick();
    expect(a.s().trips[0]!.trains).toHaveLength(2);
  });
});
