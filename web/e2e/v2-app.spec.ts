/** Settings of V2, backup, new version, battery, test mode, and a phone that comes from V1. */
import type { Page } from '@playwright/test';
import type { Backup, WatchWeek } from '../src/core/index.ts';
import { big, btn, card, cards, event, expect, line, log, open, openDays, screen, settings, stored, tab, test, until, words } from './helpers.ts';
import { TRIPS } from './trips.ts';

const back = (p: Page) => btn(p, 'Back').click();

test('a phone that comes from V1 opens with everything', async ({ page }) => {
  const v1 = { theme: 'dark', leaveLeadMin: 15, lateAlertMin: 10, officeBy: 540, digToOfficeMin: 12, homeWalkMin: 5, changeMin: 5, seatExtraMaxMin: 20, alerts: true, vibrate: false, officePlace: 'Airoli' };
  await open(page, '7:24', { fresh: true, storage: {
    settings: v1, trips: TRIPS, learn: { PNVL: { same: 4, changed: 2 } }, watch: { v: 1, dir: 'office', date: null, legs: [], changeMin: 5 },
    session: { date: '2026-12-23', dir: 'office', option: null, missed: ['98029'], startedAt: 430, seat: null, sameTrain: null, needChoice: 'missed', done: false, from: 'KLMG', missedLegs: [{ tripId: '98029', dep: 443, from: 'KLMG' }] },
  } });
  await screen(page, 'choose');
  await big(page, 'You missed the 7:23');
  await tab(page, 'Trips');
  await expect(page.locator('.trip')).toHaveCount(6);
  await tab(page, 'Settings');
  await expect(page.locator('.app')).not.toContainText(/NaN|undefined/);
  await btn(page, /^Alerts/).click();
  await expect(btn(page, /^Leave home/)).toContainText('7:08');
  await expect(page.getByRole('switch', { name: 'Lock screen step' })).toHaveAttribute('aria-checked', 'true');
  expect(await stored(page, 'watch')).toMatchObject({ v: 2, leaveLeadMin: 15, lastCallMin: 5, lockStep: true, location: 'off', walkEndMin: { office: 12, home: 5 }, sounds: { down: 'ring' }, downLead: { office: 2, home: 2 } });
});

test('new settings are saved and told to Android', async ({ page }) => {
  await open(page, '11:30');
  await settings(page, /^When GoLocal works/);
  await btn(page, /^Starts at/).click();
  for (let i = 0; i < 5; i++) await btn(page, '1 min earlier').click();
  await btn(page, 'Done').click();
  await btn(page, /^Stops at/).click();
  await btn(page, '10 min later').click();
  await btn(page, 'Done').click();
  await expect(btn(page, /^Starts at/)).toContainText('7:00');
  await expect(btn(page, /^Stops at/)).toContainText('9:40');
  await back(page);
  await btn(page, /^Alerts/).click();
  await page.getByRole('group', { name: 'Last call' }).getByRole('button', { name: 'Off' }).click();
  await page.getByRole('switch', { name: 'Lock screen step' }).click();
  await back(page);
  await btn(page, /^Messages/).click();
  await btn(page, /^Friend/).click();
  await page.getByLabel('Name').fill('Rahul');
  await page.getByLabel('WhatsApp number').fill('12345');
  await expect(btn(page, 'Save')).toBeDisabled();
  await page.getByLabel('WhatsApp number').fill('9820000001');
  await btn(page, 'Save').click();
  await expect(btn(page, /^Rahul/)).toContainText('9820000001');
  expect(await stored(page, 'settings')).toMatchObject({ wakeBeforeMin: 23, morningUntil: 580, lastCallMin: 0, lockStep: false });
  expect(await stored(page, 'contacts')).toEqual([{ id: 'friend', name: 'Rahul', phone: '9820000001' }]);
  const w = await stored<WatchWeek>(page, 'watch');
  expect(w).toMatchObject({ lastCallMin: 0, lockStep: false });
  expect(w.routine.windowFrom).toBe(420);
});

test('location: two steps, plain words, off again', async ({ page }) => {
  await open(page, '11:30');
  const asks = async () => (await log(page)).filter((x) => x[0] === 'request').map((x) => x[1]);
  await settings(page, /^Location/);
  await page.getByRole('radio', { name: /^Also when closed/ }).click();
  expect(await asks()).toEqual(['location']);
  await expect(page.locator('[data-card=place-1]')).toContainText('Step 1 of 2');
  await page.evaluate(() => { window.__mock!.permissions = { notifications: true, exactAlarms: true, battery: true, location: 'open' }; window.__golocal!.event('permissions', ''); });
  await expect(page.locator('[data-card=place-2]')).toContainText('Allow all the time');
  await page.locator('[data-card=place-2]').getByRole('button', { name: 'Open' }).click();
  expect(await asks()).toEqual(['location', 'locationAlways']);
  await page.evaluate(() => { window.__mock!.permissions = { notifications: true, exactAlarms: true, battery: true, location: 'always' }; window.__golocal!.event('permissions', ''); });
  await expect(page.locator('[data-card]')).toHaveCount(0);
  await expect(page.locator('.app')).toContainText('not sent to anyone');
  expect(await stored(page, 'watch')).toMatchObject({ location: 'always' });
  await page.getByRole('radio', { name: 'Off' }).click();
  expect(await stored(page, 'settings')).toMatchObject({ location: 'off' });
});

test('backup: save, bring back, undo, and a wrong file', async ({ page }) => {
  const days = { '2026-12-28': { kind: 'leave' } };
  await open(page, '11:30', { storage: { trips: TRIPS, days, contacts: [{ id: 'home', name: 'Aai', phone: '' }] } });
  await settings(page, /^Backup/);
  await btn(page, /^Save a backup/).click();
  await page.clock.runFor(100);
  await expect(page.locator('.snack')).toHaveText('Backup saved');
  const [, name, json] = (await log(page)).find((x) => x[0] === 'saveFile')! as string[];
  expect(name).toBe('golocal-backup-2026-12-23.json');
  expect(JSON.parse(json!) as Backup).toMatchObject({ app: 'GoLocal', v: 1, trips: TRIPS, days });
  await btn(page, 'Trips').click();
  await page.locator('.trip').first().click();
  await btn(page, 'Delete trip').click();
  await btn(page, 'Yes, delete').click();
  await settings(page, /^Backup/);
  await page.evaluate((t) => { window.__mock!.file = t; }, json!);
  await btn(page, /^Bring back/).click();
  await page.clock.runFor(100);
  await expect(page.getByRole('dialog')).toContainText(/6.trips, settings and 1.marked day, saved on 23 Dec 2026/);
  await btn(page, 'Replace').click();
  expect(await stored(page, 'trips')).toHaveLength(6);
  await btn(page, 'Undo').click();
  expect(await stored(page, 'trips')).toHaveLength(5);
  for (const bad of ['hello', '{"app":"Other"}', '{"app":"GoLocal","v":1}']) {
    await page.evaluate((t) => { window.__mock!.file = t; }, bad);
    await btn(page, /^Bring back/).click();
    await page.clock.runFor(100);
    await expect(page.locator('.snack')).toHaveText('This file is not a GoLocal backup');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
});

test('new version: looked for once a day, download with progress, error, installer', async ({ page }) => {
  await open(page, '11:30', { update: { available: true, versionCode: 9, versionName: '2.0.9', notes: ['Calmer text'], size: 3400000, error: null } });
  await page.clock.runFor(100);
  const looked = async () => (await log(page)).filter((x) => x[0] === 'checkUpdate').length;
  expect(await looked()).toBe(1);
  await cards(page);
  await btn(page, 'See').click();
  const sheet = page.getByRole('dialog', { name: 'GoLocal 2.0.9' });
  await expect(sheet).toContainText('Calmer text');
  await sheet.getByRole('button', { name: 'Update' }).click();
  expect((await log(page)).at(-1)).toEqual(['installUpdate']);
  await page.clock.runFor(100); // the browser stands in for the phone and is ready at once
  await event(page, 'update', { progress: 42 });
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42');
  await event(page, 'update', { error: 'offline' });
  await expect(sheet).toContainText('No internet');
  await sheet.getByRole('button', { name: 'Update' }).click();
  await event(page, 'update', { progress: 0 });
  await expect(sheet.getByRole('button', { name: 'Update' })).toBeDisabled();
  await event(page, 'update', { progress: 100 });
  await expect(sheet).toContainText('If Android asks, say yes');
  await page.reload();
  await expect(line(page, 'update')).toContainText('GoLocal 2.0.9 is ready'); // remembered
  await page.clock.runFor(100);
  expect(await looked()).toBe(0); // not again today
  await settings(page, /^App update/);
  await page.evaluate(() => { window.__mock!.update = { available: false, error: null }; });
  await btn(page, /^Check for update/).click();
  await page.clock.runFor(100);
  await expect(page.locator('.app')).toContainText('You have the newest version');
});

test('battery in plain words', async ({ page }) => {
  const w = (hm: string, why: string, ms: number, day = '23') => ({ at: Date.parse(`2026-12-${day}T0${hm}:00+05:30`), why, net: 1, ms });
  await open(page, '11:30', { storage: { wakes: [w('7:46', 'step', 1000), w('7:20', 'check', 12000), w('7:10', 'leave', 8000), w('7:43', 'step', 500, '22')] } });
  await settings(page, /^Battery/);
  await expect(page.locator('.offcard')).toContainText('Woke up 3 times today');
  await expect(page.locator('.offcard')).toContainText('21 seconds in total. Asleep since 7:46.');
  await expect(page.locator('.card .line')).toHaveCount(4);
});

test('train pass: every way to set and remove it', async ({ page }) => {
  await open(page, '11:30');
  await btn(page, 'Settings').click();
  await btn(page, /^Train pass/).click();
  await btn(page, /^3 months more/).click();
  await expect(btn(page, /^Train pass/)).toContainText('23 Mar 2027');
  await btn(page, /^Train pass/).click();
  await btn(page, /^1 month more/).click(); // counted from the old end
  await expect(btn(page, /^Train pass/)).toContainText('23 Apr 2027');
  await btn(page, /^Train pass/).click();
  await page.getByLabel('Or valid until').fill('2026-12-24');
  await btn(page, 'Save 24 Dec 2026').click();
  await btn(page, 'Today').click();
  await expect(line(page, 'pass')).toContainText('Your train pass ends tomorrow');
  await cards(page);
  await btn(page, 'Renewed').click();
  await btn(page, 'I have no pass now').click();
  await expect(line(page, 'pass')).toHaveCount(0);
});

test('test mode shows every card of the special days and keeps the phone as it was', async ({ page }) => {
  await open(page, '21:00', { fresh: true, storage: { settings: { passUntil: '2027-05-01' } } });
  const phone = () => page.evaluate(() => Object.fromEntries(['session', 'trips', 'watch', 'today', 'days', 'asked', 'places', 'health', 'noticeSeen', 'remind', 'settings'].map((k) => [k, localStorage.getItem('gl:' + k)])));
  const start = async (row: RegExp) => { await page.clock.runFor(6100); await settings(page, /^Check the app/); await btn(page, /^Try another time/).click(); await btn(page, row).click(); };
  await settings(page);
  const before = await phone(), n = (await log(page)).length;
  for (const [row, id, text, tap] of [
    [/^Last call/, 'call', /Last call for the 7:23.*Leave now, or take the 7:32/, 'I left'], [/^No sign/, 'sign', /No sign of your 7:23/, 'It is coming'],
    [/^Did I miss it/, 'place', /Did you miss the 7:23/, 'Missed it'], [/^Problem on the line/, 'notice', /Block notice/, 'Hide'],
    [/^Is the office closed/, 'holiday', /is Christmas/, 'Closed'], [/^Train pass ends/, 'pass', /ends on/, 'Renewed'],
  ] as const) {
    await start(row);
    await cards(page);
    await expect(card(page, id)).toHaveText(text);
    if (id === 'call') await btn(page, /^Close$/).click();
    await (id === 'call' ? btn(page, tap) : page.getByRole('dialog').getByRole('button', { name: tap }).first()).click();
    if (id === 'pass') await btn(page, /^6 months more/).click();
    if (id !== 'call') await expect(line(page, id)).toHaveCount(0);
    if (await page.getByRole('dialog').count()) await btn(page, /^Close$/).click(); // the next card stands there
    expect(await phone()).toEqual(before);
  }
  expect((await log(page)).slice(n).filter((x) => !['vibrate', 'bars'].includes(x[0] as string))).toEqual([]);
  await btn(page, 'End test').click();
  expect(await phone()).toEqual(before);
});

test('damaged V2 files never stop the app', async ({ page }) => {
  const bad: string[] = [];
  page.on('pageerror', (e) => bad.push(e.message));
  await open(page, '7:30');
  for (const [k, x] of [['days', '{"2026-12-23":{"kind":"party"},"x":5}'], ['days', '['], ['health', '{"badDays":"x"}'], ['places', '[null,{"date":5}]'], ['contacts', '{"a":1}'], ['remind', '{"date":"2026-12-23"}'], ['asked', '3'], ['noticeSeen', '{}'], ['wakes', '[1,null]'], ['update', '{"day":5}'], ['settings', '{"location":"moon","passUntil":"soon","lastCallMin":99,"wakeBeforeMin":"x"}']]) {
    await page.evaluate(([key, v]) => { localStorage.clear(); localStorage.setItem('gl:' + key, v!); }, [k, x]);
    await page.reload();
    await screen(page, 'look');
    await settings(page, /^Battery/);
    await tab(page, 'Today');
    await openDays(page);
    await screen(page, 'days');
    await expect(page.locator('.app')).not.toContainText(/NaN|undefined/);
  }
  expect(bad).toEqual([]);
});

test('how each alert calls him is saved, sent to Android and can be tried', async ({ page }) => {
  await open(page, '11:30');
  await settings(page, /^Alerts/);
  const of = (name: string) => page.getByRole('group', { name, exact: true });
  const names = ['Get down', 'Leave home', 'Read the board', 'Your train is late', 'Was it easy?'];
  for (const n of names) await expect(of(n).getByRole('button')).toHaveText(['Ring', 'Vibrate', 'Silent']);
  await expect(of('Get down').getByRole('button', { name: 'Ring' })).toHaveAttribute('aria-pressed', 'true');
  await of('Get down').getByRole('button', { name: 'Vibrate' }).click();
  await of('Leave home').getByRole('button', { name: 'Ring' }).click();
  await of('Read the board').getByRole('button', { name: 'Silent' }).click();
  for (let i = 0; i < 3; i++) await btn(page, 'More, Digha Gaon').click();
  for (let i = 0; i < 12; i++) if (await btn(page, 'More, Khandeshwar').isEnabled()) await btn(page, 'More, Khandeshwar').click();
  await expect(btn(page, 'More, Khandeshwar')).toBeDisabled(); // 10 min at most
  const want = { sounds: { down: 'vibrate', leave: 'ring', board: 'silent' }, downLead: { office: 5, home: 10 } };
  expect(await stored(page, 'settings')).toMatchObject(want);
  expect(await stored(page, 'watch')).toMatchObject(want);
  for (const n of names) await btn(page, `Try: ${n}`).click();
  expect((await log(page)).filter((x) => x[0] === 'testAlert').map((x) => x[1])).toEqual(['down', 'leave', 'board', 'late', 'ask']);
  await page.reload();
  await settings(page, /^Alerts/);
  await expect(of('Read the board').getByRole('button', { name: 'Silent' })).toHaveAttribute('aria-pressed', 'true');
  // "Get down" comes as early as he wants.
  await until(page, '18:05');
  await tab(page, 'Today');
  await btn(page, 'I’m at Digha Gaon').click();
  await btn(page, 'Go direct').click();
  await until(page, '18:46');
  await screen(page, 'down');
  await expect(words(page)).toContainText('Khandeshwar is next, in 10 min.');
});
