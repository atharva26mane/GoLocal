/** Odd things a real day brings: double taps, a full phone, broken files, a slow site, a new timetable on the way. */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { Session, Timetable, Trip, TripRecord, WatchWeek } from '../src/core/index.ts';
import { atPlatform, big, btn, event, expect, go, liveAsked, log, minute, more, nothingCut, now, open, screen, settings, stored, tab, test, there, until, way, words } from './helpers.ts';

const asked = liveAsked;
const exits = async (p: Page) => (await log(p)).filter((x) => x[0] === 'exit').length;
const phone = (p: Page) => p.evaluate(() => Object.fromEntries(['session', 'trips', 'watch', 'today', 'learn'].map((k) => [k, localStorage.getItem('gl:' + k)])));
const seed = () => JSON.parse(readFileSync(new URL('../src/core/seed.json', import.meta.url), 'utf8')) as Timetable;
/** Android has saved a new timetable. */
async function newTimetable(p: Page, id: string, edit: (t: Trip) => Trip | null) {
  const tt = seed();
  tt.trips = tt.trips.map((t) => (t.id === id ? edit(t) : t)).filter((t) => !!t);
  tt.fetchedAt = '2026-12-23T01:59:00.000Z';
  await p.evaluate((t) => { localStorage.setItem('gl:timetable', t); window.__golocal!.event('timetable', '{"ok":true,"updated":true}'); }, JSON.stringify(tt));
}
const trouble = (p: Page) => { const out: string[] = []; p.on('pageerror', (e) => out.push(e.message)); return out; };
const TRIP = (i: number): TripRecord => {
  const date = new Date(Date.UTC(2026, 11, 22 - Math.floor(i / 2))).toISOString().slice(0, 10), home = i % 2 === 0;
  return { id: `${date}-${home ? 'home' : 'office'}`, date, dir: home ? 'home' : 'office', kind: 'seat', trains: [{ tripId: 'a' + i, dep: 443, from: 'KLMG' }, { tripId: 'b' + i, dep: 463, from: 'PNVL' }], mainDep: 463, mainFrom: 'PNVL', reachedAt: 521 + (i % 30), delayMin: i % 7, seat: i % 3 ? 'seat' : 'standing', sameTrain: 'same' };
};

test('a double tap presses only what he saw', async ({ page }) => {
  await open(page, '7:18', { fast: true });
  const calm = () => page.waitForTimeout(500);
  const twice = async (n: string | RegExp) => {
    await calm();
    const b = (await btn(page, n).boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.touchscreen.tap(x, y); await page.waitForTimeout(80); await page.touchscreen.tap(x + 2, y + 1);
    await calm();
  };
  await twice('I left');
  await screen(page, 'ways');
  await twice(/^Go via Panvel/);
  await screen(page, 'walk');
  await twice('I’m at the station');
  await screen(page, 'wait');
  await twice('Missed it');
  await big(page, '7:32');
  expect((await stored<Session>(page, 'session')).missed).toHaveLength(1);
  await twice('I got on');
  await screen(page, 'look');
  await twice(/^Yes, Thane/);
  await screen(page, 'ask');
  await twice(/^STANDING/);
  await screen(page, 'bag');
  await twice('Yes, on the rack');
  await screen(page, 'stand');
  await until(page, '8:29');
  await twice('Could not'); // the second tap does not say that he is out already
  await screen(page, 'stuck');
  await until(page, '11:30');
  await settings(page, /^My rules/);
  await twice(/^Reach office by/); // the sheet stays open
  await expect(page.getByRole('dialog')).toHaveCount(1);
  for (let i = 0; i < 6; i++) await btn(page, '5 min later').click(); // the same button counts every time
  await expect(page.locator('.stepper output')).toHaveText('9:30');
  await btn(page, 'Done').click();
  await tab(page, 'Today');
  await until(page, '18:00');
  await twice('I’m leaving');
  await screen(page, 'pickhome');
  await twice(/^Go direct/);
  await screen(page, 'walk');
  expect((await stored<Session>(page, 'session')).missed).toEqual([]);
});

test('Undo after the minute has changed', async ({ page }) => {
  await open(page, '7:43');
  await btn(page, 'No, something else').click();
  await page.clock.runFor(57000);
  await btn(page, 'Missed it').click();
  await screen(page, 'choose');
  await page.clock.runFor(4000);
  await btn(page, 'Undo').click();
  await screen(page, 'unsure'); // it left in the meantime, by the clock he sits in it
  await big(page, '7:43');
});

test('schedule off and on in the middle of a trip', async ({ page }) => {
  await open(page, '7:30');
  await btn(page, 'No, something else').click();
  await more(page, 'Help');
  await btn(page, 'Not today').click();
  await screen(page, 'off');
  await until(page, '7:50');
  await btn(page, 'Start today').click();
  await more(page, 'Help');
  await btn(page, 'I’m somewhere else').click();
  // A question about a train he has left closes by itself, so the back button works at the first press.
  await until(page, '8:42');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await event(page, 'back');
  expect(await exits(page)).toBe(1);
});

test('a new timetable on the way: the 7:43 leaves at 7:40, then it is gone', async ({ page }) => {
  await open(page, '7:25');
  await newTimetable(page, '99018', (t) => ({ ...t, stops: t.stops.map(([s, m, ...rest]) => [s, m - 3, ...rest] as Trip['stops'][0]) }));
  await until(page, '7:30');
  await btn(page, 'No, something else').click();
  await big(page, '7:40');
  await expect.poll(async () => (await stored<WatchWeek>(page, 'watch')).days[0]!.legs.map((l) => l.dep)).toEqual([443, 460]);
  const tt = seed();
  await page.evaluate((t) => { localStorage.setItem('gl:timetable', t); window.__golocal!.event('timetable', '{"ok":true,"updated":true}'); }, JSON.stringify({ ...tt, trips: tt.trips.filter((t) => t.id !== '99018'), fetchedAt: '2026-12-23T02:00:00.000Z' }));
  await screen(page, 'choose');
  await big(page, 'No 7:40 today');
  await btn(page, /^Go /).click();
  await screen(page, 'wait');
});

test('the 7:43 vanishes while he sits in it: nothing jumps', async ({ page }) => {
  await open(page, '7:55');
  await newTimetable(page, '99018', () => null);
  await btn(page, 'Yes, I’m in it').click();
  await btn(page, 'Skip').click();
  await btn(page, /^SITTING/).click();
  await expect(words(page)).toContainText('8:31.');
  await until(page, '8:42');
  await screen(page, 'reached');
  expect(await stored<TripRecord[]>(page, 'trips')).toHaveLength(1);
});

test('the phone is full: the app goes on and saves again when there is room', async ({ page }) => {
  const bad = trouble(page);
  await open(page, '7:18');
  await page.evaluate(() => { const w = window as unknown as { __put: Storage['setItem'] }; w.__put = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await there(page);
  await btn(page, 'Missed it').click();
  await btn(page, 'Missed it').click();
  await go(page, 'Via Nerul');
  await until(page, '8:37');
  await screen(page, 'reached');
  await tab(page, 'Trips');
  await expect(page.locator('.trip')).toHaveCount(1);
  await tab(page, 'Settings');
  await btn(page, 'Dark').click();
  expect(await stored(page, 'trips')).toBeNull();
  await page.evaluate(() => { Storage.prototype.setItem = (window as unknown as { __put: Storage['setItem'] }).__put; });
  await minute(page);
  expect(await stored<TripRecord[]>(page, 'trips')).toHaveLength(1);
  expect(await stored(page, 'settings')).toMatchObject({ theme: 'dark' });
  expect((await stored<WatchWeek>(page, 'watch')).days[0]).toMatchObject({ date: '2026-12-23', legs: [] }); // Android stops the alerts of today
  expect(bad).toEqual([]);
});

test('only Trips can not be saved: after a restart the finished trip is still there', async ({ page }) => {
  await open(page, '8:35');
  await page.evaluate(() => { const put = Storage.prototype.setItem; Storage.prototype.setItem = function (k: string, v: string) { if (k === 'gl:trips') throw new DOMException('full', 'QuotaExceededError'); put.call(this, k, v); }; });
  await until(page, '8:43');
  await screen(page, 'reached');
  await page.reload();
  await screen(page, 'reached');
  expect(await stored<TripRecord[]>(page, 'trips')).toHaveLength(1);
});

const BROKEN: Record<string, string[]> = {
  settings: ['{"officeBy":54', '5', '{"theme":"blue","officeBy":99999,"changeMin":-3,"lateAlertMin":7,"officePlace":4}'],
  today: ['{"date', '7', '{"date":"2026-12-23","mode":"maybe"}'],
  session: ['{', '[]', '{"date":"2026-12-23","dir":"office","startedAt":430,"missed":[],"missedLegs":"x","option":null}', '{"date":"2026-12-23","dir":"office","startedAt":430,"missed":[],"option":null,"stuck":5,"said":7,"overshot":"x","before":{"legs":null},"downs":"y","pfNow":3}', '{"date":"2026-12-23","dir":"office","startedAt":430,"missed":[],"option":{"legs":[{"tripId":"1","dep":443,"arr":448}]}}'],
  trips: ['[{"id":"a"', '{"a":1}', '[{"id":"a","date":"soon","dir":"office","trains":[null]},{"id":"b","date":"2026-12-22","dir":"office","trains":[null],"mainDep":1}]'],
  learn: ['{"PNVL', '"text"', '{"PNVL":null,"TNA":5}'],
  timetable: ['{"trips":[', '{"trips":5}', JSON.stringify({ v: 1, fetchedAt: 'x', trips: Array(40).fill({ id: '1' }) }), JSON.stringify({ v: 1, fetchedAt: 'x', trips: Array(40).fill(null) })],
  sync: ['{"lastOkAt":', '3', '{"changes":"many","error":{}}', '{"changes":[null,{"from":5}]}'],
  watch: ['{', '9'],
  answers: ['[', '7', '[{"date":"2026-12-23","at":"x","what":"on"},null]'],
  ac: ['{', '{"a":1}', '[null,5,""]'],
};
for (const [key, values] of Object.entries(BROKEN)) test(`broken "${key}" on the phone`, async ({ page }) => {
  const bad = trouble(page);
  await open(page, '7:30');
  for (const v of values) {
    await page.evaluate(([k, x]) => { localStorage.clear(); localStorage.setItem('gl:' + k, x!); }, [key, v]);
    await page.reload();
    if (await now(page) !== 'look') await btn(page, /^Go /).click(); // an unreadable trip asks for the way again
    await expect(words(page)).not.toContainText(/NaN|undefined/);
    await tab(page, 'Trips');
    await screen(page, 'trips');
    await settings(page, /^My rules/);
    await expect(btn(page, /^Reach office by/)).toContainText('9:00');
    await settings(page, /^Timetable/);
    await btn(page, /^Changes to my trains/).click();
    await expect(page.locator('.offcard h1')).toHaveText('No changes');
    await expect(page.locator('.app')).not.toContainText(/NaN|undefined/);
  }
  expect(bad).toEqual([]);
});
test('broken timetable on a day off: the evening list still opens', async ({ page }) => {
  await open(page, '13:00', { storage: { timetable: { v: 1, fetchedAt: 'x', trips: Array(40).fill({ id: '1' }) } } }, '2026-12-26');
  await btn(page, 'Start today').click();
  await screen(page, 'leave');
  await expect(btn(page, /^Leave by/)).toHaveAccessibleName(/home \d+:\d\d/);
});

test('the site refuses, is busy, breaks, or sends a web page', async ({ page }) => {
  await open(page, '6:55', { http: 403 });
  const clock = () => expect(words(page)).toContainText('goes by the timetable');
  await clock();
  const n = (await asked(page)).length;
  await minute(page, 8);
  expect(await asked(page)).toHaveLength(n); // refused: quiet for this trip
  const as = async (status: number, body = '<html><body>Too many</body></html>') => {
    await page.evaluate(([s, b]) => { localStorage.clear(); sessionStorage.setItem('answer', JSON.stringify({ status: s, body: b })); }, [status, body] as const);
    await page.addInitScript(() => { const a = sessionStorage.getItem('answer'); if (a) window.__mock!.http = () => JSON.parse(a); });
    await page.reload();
    await clock();
    return (await asked(page)).length;
  };
  const busy = await as(429);
  await page.clock.runFor(20000);
  await btn(page, 'I left').click(); // other trains are no reason to ask a busy site again
  await event(page, 'resume');
  await page.clock.runFor(85000);
  expect(await asked(page)).toHaveLength(busy);
  await page.clock.runFor(30000);
  expect((await asked(page)).length).toBeGreaterThan(busy);
  for (const [status, body] of [[500, 'oops'], [200, '<!doctype html><title>Login</title>'], [200, 'null'], [200, '{"trains":[null,5]}'], [0, '']] as const) {
    expect(await as(status, body)).toBeGreaterThan(0);
    await page.clock.runFor(31000);
    await screen(page, 'leave');
  }
});

test('a train that is hours late, and one with a crazy report', async ({ page }) => {
  await open(page, '7:16', { live: { 98029: { delay: 240, at: 'NERUL' } } });
  await screen(page, 'choose');
  await big(page, /^The 7:23 is 240.min late$/);
  await nothingCut(page);
  await btn(page, 'Stay on the 7:23 plan').click();
  await screen(page, 'leave');
  await nothingCut(page);
  await page.evaluate(() => { (window as unknown as { __live: unknown }).__live = { 98029: { delay: 100000, at: 'NOWHERE' } }; });
  await minute(page, 2);
  await expect(words(page)).not.toContainText(/NaN|undefined|100000/);
  await nothingCut(page);
});

test('a slow answer after he picked another train', async ({ page }) => {
  await open(page, '7:18', { live: { 98029: { delay: 0, at: 'CBD BELAPUR' } } });
  await there(page);
  await page.evaluate(() => { const m = window.__mock!, now = m.http!; m.http = async (u) => { await new Promise((r) => setTimeout(r, 8000)); return now(u); }; });
  await minute(page); // the next round is on its way
  const before = (await asked(page)).length;
  await btn(page, 'Missed it').click();
  await page.clock.runFor(9000);
  await big(page, '7:32'); // the old answer changes nothing
  const next = (await stored<Session>(page, 'session')).option!.legs[0]!.tripId;
  expect((await asked(page)).slice(before)).toContain(next); // and the new train is asked for at once
});

test('test mode: every row, a second late test, and the live reports go on after it', async ({ page }) => {
  test.setTimeout(90000);
  await open(page, '7:17', { live: { 98029: { delay: 2, at: 'CBD BELAPUR' } }, storage: { trips: [TRIP(0), TRIP(1)], learn: { PNVL: { same: 3, changed: 1 } } } });
  await expect(words(page)).toContainText('Your 7:23 is 2 min late');
  const before = await phone(page);
  const start = async (row: string | RegExp) => { await page.clock.runFor(6100); await settings(page, /^Check the app/); await btn(page, /^Try another time/).click(); await btn(page, row).click(); };
  const rows: [RegExp, string][] = [
    [/^Before leaving home/, 'leave'], [/^At Khandeshwar/, 'leave'], [/^First train is late/, 'choose'], [/^Changing at Panvel/, 'look'],
    [/^On the train to office/, 'unsure'], [/^Still at home, late/, 'choose'], [/^Leaving office/, 'leave'], [/^Weekend/, 'off'],
  ];
  for (const [row, view] of rows) {
    await start(row);
    await screen(page, view);
    // Everything he can tap there
    for (const n of ['I left', /^Go /, 'I’m at the station', 'Missed it', /^Yes, Thane/, /^SITTING/, 'I’m leaving', /^Go /, 'Start today', 'Undo', 'Not today']) if (await btn(page, n).count()) await btn(page, n).click();
    await tab(page, 'Trips');
    await page.locator('.trip').first().click();
    await btn(page, 'Delete trip').click();
    await btn(page, 'Yes, delete').click();
    await event(page, 'today');
    await event(page, 'resume');
    expect(await phone(page)).toEqual(before);
  }
  // A pretended trip that is over does not stop the next test of the same day.
  await start(/^On the train to office/);
  for (let i = 0; i < 9; i++) await btn(page, 'Go 5 minutes ahead').click();
  await screen(page, 'reached');
  await start(/^Before leaving home/);
  await screen(page, 'leave');
  // The late train of one test is not the late train of the next one.
  await start(/^First train is late/);
  await screen(page, 'choose');
  await settings(page, /^Check the app/);
  await btn(page, /^Try another time/).click();
  await page.getByLabel('Time').fill('18:00');
  await btn(page, '8 min late').click();
  await btn(page, 'Start').click();
  await btn(page, 'I’m leaving').click();
  await go(page, 'Direct');
  await expect(words(page)).toContainText('8 min late');
  const n = (await asked(page)).length;
  await btn(page, 'End test').click();
  await screen(page, 'leave');
  await expect(words(page)).toContainText('Your 7:23 is 2 min late');
  expect((await asked(page)).length).toBeGreaterThan(n);
  expect(await phone(page)).toEqual(before);
});

test('test mode in the morning works after the real trip of today is saved', async ({ page }) => {
  await open(page, '8:35');
  await until(page, '8:45');
  expect(await stored<TripRecord[]>(page, 'trips')).toHaveLength(1);
  await settings(page, /^Check the app/);
  await btn(page, /^Try another time/).click();
  await btn(page, /^Changing at Panvel/).click();
  await screen(page, 'look');
  await btn(page, 'End test').click();
  await screen(page, 'reached');
  expect(await stored<TripRecord[]>(page, 'trips')).toHaveLength(1);
});

test('back button on every page and sheet', async ({ page }) => {
  await open(page, '7:50', { storage: { trips: [TRIP(0)] } });
  await more(page, 'Help');
  await btn(page, 'I’m somewhere else').click();
  await event(page, 'back');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await tab(page, 'Trips');
  await page.locator('.trip').click();
  await event(page, 'back');
  await screen(page, 'trips');
  await tab(page, 'Settings');
  const PAGES: [RegExp, string, RegExp[]][] = [
    [/^Days/, 'days', [/^Thursday, 24 Dec/]], [/^When GoLocal works/, 'works', [/^Starts at/, /^Stops at/, /^Home screen widget/, /^Days/]], [/^Alerts/, 'alerts', [/^Leave home \d/]],
    [/^My rules/, 'rules', [/^Reach office by/, /^Digha Gaon to office/, /^Khandeshwar to home/, /^Time needed to change/, /^Office place/]], [/^Location/, 'location', []],
    [/^Messages/, 'messages', [/^Office/, /^Home/, /^Friend/]], [/^Timetable/, 'timetable', [/^Changes to my trains/]], [/^Backup/, 'backup', []], [/^App update/, 'update', []],
    [/^Battery/, 'battery', [/^When GoLocal works/]], [/^Check the app/, 'check', [/^Check live trains/, /^Try another time/]],
  ];
  for (const [group, view, rows] of PAGES) {
    await btn(page, group).click();
    await screen(page, view);
    for (const row of rows) {
      await btn(page, row).click();
      await event(page, 'back');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await screen(page, view);
    }
    await event(page, 'back');
    await screen(page, 'settings');
  }
  await btn(page, /^Train pass/).click();
  await event(page, 'back');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await screen(page, 'settings');
  await event(page, 'back');
  await screen(page, 'unsure'); // the trip, from where he came
  await event(page, 'back');
  await screen(page, 'running');
  expect(await exits(page)).toBe(0);
  await event(page, 'back');
  expect(await exits(page)).toBe(1);
});

test('odd hours: 11:30, 1 PM, 4:15, 8:40, over midnight', async ({ page }) => {
  const bad = trouble(page);
  await open(page, '11:30');
  await screen(page, 'leave');
  await until(page, '13:00');
  await btn(page, 'I’m leaving').click();
  await expect(way(page, 'Direct')).toHaveAttribute('aria-pressed', 'true');
  await expect(way(page, 'Via Thane')).toBeVisible();
  await event(page, 'back');
  await until(page, '16:15');
  await btn(page, 'I’m leaving').click();
  await expect(way(page, 'Via Thane')).toBeVisible();
  await event(page, 'back');
  await until(page, '20:40');
  await btn(page, 'I’m leaving').click();
  await go(page, 'Direct');
  await atPlatform(page).catch(() => {});
  let last = '';
  for (let i = 0; i < 40; i++) { // he misses them all
    await page.clock.runFor(6100); // the message with Undo is gone
    last = await now(page);
    if (await btn(page, 'Missed it').count()) await btn(page, 'Missed it').click();
    else if (await btn(page, /^Go /).count()) await btn(page, /^Go /).click();
    else break;
  }
  expect(last).toBe('choose');
  await expect(words(page)).toContainText('No more trains to Khandeshwar in the timetable for today.');
  await btn(page, 'Stop this trip').click();
  await screen(page, 'leave');
  await until(page, '23:59');
  await screen(page, 'leave');
  await until(page, '0:01', '2026-12-24');
  await screen(page, 'early');
  await expect(btn(page, /Open your days$/)).toContainText('Thu 24 Dec');
  await until(page, '5:01', '2026-12-24');
  await screen(page, 'leave');
  expect(bad).toEqual([]);
});

test('400 trips: opens at once, the oldest makes room, deleting can be undone', async ({ page }) => {
  await open(page, '8:35', { storage: { trips: Array.from({ length: 400 }, (_, i) => TRIP(i)) } });
  await until(page, '8:42');
  const t0 = await page.evaluate(() => performance.timeOrigin + performance.now());
  await tab(page, 'Trips');
  await expect(page.locator('.trip')).toHaveCount(400);
  expect(await page.evaluate(() => performance.timeOrigin + performance.now()) - t0).toBeLessThan(3000);
  await expect(page.locator('.title .sub')).toHaveText('400 trips saved in this phone');
  const all = await stored<TripRecord[]>(page, 'trips');
  expect([all[0]!.date, all.at(-1)!.id]).toEqual(['2026-12-23', TRIP(398).id]);
  await page.locator('.trip').last().click();
  await btn(page, 'Delete trip').click();
  await btn(page, 'Yes, delete').click();
  await expect(page.locator('.trip')).toHaveCount(399);
  await btn(page, 'Undo').click();
  await expect(page.locator('.trip')).toHaveCount(400);
});

