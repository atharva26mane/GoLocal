/** Cards and questions during a trip, and the rule that nothing runs when nobody needs it. */
import type { Page } from '@playwright/test';
import type { PlaceCheck, Session, TripRecord } from '../src/core/index.ts';
import { back, big, btn, card, cards, event, expect, line, liveAsked, log, minute, more, NEWS, newsAsked, open, screen, setLive, sheet, stored, strip, tab, test, there, until, words, type Live } from './helpers.ts';
import { TRIPS } from './trips.ts';

const count = async (p: Page, what: string) => (await log(p)).filter((x) => x[0] === what).length;
/** All harbour trains send a report, except the 7:23. */
const OTHERS: Live = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [String(98001 + i), { delay: 1, at: 'NERUL' }]).filter(([id]) => id !== '98029'));
const HERE = { ok: true, lat: 19.00735, lng: 73.09528, acc: 30, at: 0 }, AWAY = { ok: true, lat: 18.98917, lng: 73.12122, acc: 30, at: 0 }, ON_THE_WAY = { ok: true, lat: 19.18031, lng: 72.99427, acc: 30, at: 0 };
const LOC = { storage: { settings: { location: 'open' } }, perms: { location: 'open' } };
const hide = (p: Page, hidden: boolean) => p.evaluate((h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);

test('no sign of the 7:23: other trains, and "It is coming"', async ({ page }) => {
  await open(page, '7:17', { live: OTHERS });
  await expect(line(page, 'sign')).toContainText('No sign of your 7:23');
  await cards(page);
  await expect(card(page, 'sign')).toContainText('Other trains are reporting, this one is not.');
  await expect(page.locator('.app')).not.toContainText(/cancelled/i);
  await btn(page, 'Show other trains').click();
  await screen(page, 'others');
  await expect(page.locator('.sub')).toHaveText('If the 7:23 to Panvel does not come');
  await expect(page.locator('.opt').first()).toContainText('No change');
  await back(page);
  await there(page);
  await big(page, '7:23'); // his plan stays until he picks
  await cards(page);
  await btn(page, 'It is coming').click();
  await expect(line(page, 'sign')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await minute(page, 2);
  await expect(line(page, 'sign')).toHaveCount(0);
  await page.reload();
  await expect(line(page, 'sign')).toHaveCount(0);
});

test('no sign: another train becomes the plan', async ({ page }) => {
  await open(page, '7:17', { live: OTHERS });
  await cards(page);
  await btn(page, 'Show other trains').click();
  await btn(page, 'Take the 7:27').click();
  await btn(page, 'I left').click();
  await screen(page, 'walk'); // he has picked already, so he is not asked again
  await big(page, '7:27');
  await expect(words(page)).toContainText('comes 7:28, 1 min late');
  await expect(line(page, 'sign')).toHaveCount(0);
  expect((await stored<Session>(page, 'session')).option!.legs[0]!.tripId).not.toBe('98029');
});

test('the trains around it are asked only when his own is silent, and only 15 min before', async ({ page }) => {
  await open(page, '7:05', { live: OTHERS });
  await page.clock.runFor(1000);
  expect(new Set(await liveAsked(page))).toEqual(new Set(['98029', '99018'])); // 18 min before
  await until(page, '7:10');
  const ids = new Set(await liveAsked(page));
  expect(ids.size).toBeGreaterThan(3);
  expect(ids.size).toBeLessThanOrEqual(6); // at most 4 more
  await setLive(page, { 98029: { delay: 0, at: 'NERUL' } });
  await minute(page);
  const n = (await liveAsked(page)).length;
  await minute(page);
  expect((await liveAsked(page)).slice(n)).toEqual(['98029', '99018']); // it speaks: only his own trains
});

test('line problem: quiet line, sheet, notice that can be hidden', async ({ page }) => {
  await open(page, '7:12', { news: NEWS('22min late', '18min late', '7:10 AM', { title: 'Harbour line mega block on 23.12.2026', content: 'Mega block between Panvel and Vashi on the Harbour line on 23.12.2026 from 11.05 am to 4.05 pm.' }) });
  await expect(line(page, 'notice')).toContainText('Block notice for your line');
  await cards(page);
  await expect(card(page, 'notice')).toContainText('mega block');
  await btn(page, 'Read it').click();
  const lines = page.getByRole('dialog', { name: 'Your lines now' });
  await expect(lines).toContainText('18 min late');
  await expect(lines).toContainText('Status of 7:10');
  await expect(lines).toContainText('11.05 am to 4.05 pm');
  await lines.getByRole('button', { name: 'Close' }).click();
  if (!await page.getByRole('dialog').count()) await cards(page);
  await btn(page, 'Hide').click();
  await expect(line(page, 'notice')).toHaveCount(0);
  expect(await stored(page, 'noticeSeen')).toHaveLength(1);
  // Without a card the slim line says how late the line is.
  await expect(strip(page)).toHaveText('Harbour line 22 min late');
  await strip(page).click();
  await expect(sheet(page)).toBeVisible();
});

test('a normal line says nothing, and the news are asked every 10 min at most', async ({ page }) => {
  await open(page, '7:12', { news: NEWS('4min late', '3min late') });
  await page.clock.runFor(500);
  await expect(strip(page)).toHaveCount(0);
  expect(await newsAsked(page)).toBe(1);
  await minute(page, 8);
  expect(await newsAsked(page)).toBe(1);
  await minute(page, 3);
  expect(await newsAsked(page)).toBe(2);
});

test('alert "Harbour line is 22 min late" opens the sheet', async ({ page }) => {
  await open(page, '7:12', { news: NEWS('22min late', '18min late') });
  await event(page, 'open', { screen: 'line' });
  await expect(page.getByRole('dialog', { name: 'Your lines now' })).toContainText('22 min late');
  await event(page, 'open', { screen: 'settings' });
  await screen(page, 'settings');
});

test('left home: no last call, and it is kept', async ({ page }) => {
  await open(page, '7:06');
  await btn(page, 'I left').click();
  expect(await count(page, 'leftHome')).toBe(1);
  await page.reload();
  await screen(page, 'ways');
  await until(page, '7:12');
  await screen(page, 'ways');
});

test('did you miss the 7:23: one look at 7:27, the answer decides', async ({ page }) => {
  await open(page, '7:17', { ...LOC, place: HERE });
  await until(page, '7:26');
  expect(await count(page, 'locate')).toBe(0);
  await until(page, '7:27');
  await page.clock.runFor(100);
  await expect(line(page, 'place')).toContainText('Did you miss the 7:23?');
  await cards(page);
  await expect(card(page, 'place')).toContainText('You still seem to be near Khandeshwar.');
  const saved = await stored<PlaceCheck[]>(page, 'places');
  expect(saved).toHaveLength(1);
  expect(Object.keys(saved[0]!).sort()).toEqual(['at', 'date', 'result', 'station', 'tripId']); // no coordinates
  await btn(page, 'I’m on it').click();
  await expect(line(page, 'place')).toHaveCount(0);
  expect((await stored<PlaceCheck[]>(page, 'places'))[0]).toMatchObject({ answer: 'on' });
  await minute(page, 3);
  expect(await count(page, 'locate')).toBe(1);
  await screen(page, 'look');
});

test('missed it after the clock has moved on: the plan starts again at Khandeshwar', async ({ page }) => {
  await open(page, '7:26', { ...LOC, place: HERE });
  await until(page, '7:30');
  await screen(page, 'look'); // the clock thinks he is at Panvel
  await cards(page);
  await card(page, 'place').getByRole('button', { name: 'Missed it' }).click();
  await expect(line(page, 'place')).toHaveCount(0);
  await screen(page, 'wait');
  await big(page, '7:32');
  const s = await stored<Session>(page, 'session');
  expect(s.missed).toEqual(['98029']);
  await btn(page, 'Undo').click();
  await screen(page, 'look');
});

test('he has left: no question. Location off: never a look', async ({ page }) => {
  await open(page, '7:17', { ...LOC, place: AWAY });
  await until(page, '7:28');
  await expect(line(page, 'place')).toHaveCount(0);
  expect(await count(page, 'locate')).toBe(1);
  await page.evaluate(() => localStorage.setItem('gl:settings', JSON.stringify({ location: 'off' })));
  await page.reload();
  await until(page, '7:50');
  expect(await count(page, 'locate')).toBe(0);
});

test('never left home: the trip is not saved', async ({ page }) => {
  await open(page, '7:17', { ...LOC, place: HERE });
  await until(page, '8:50');
  await screen(page, 'leave');
  expect(await stored(page, 'trips') ?? []).toEqual([]);
});

test('"Missed it" on an alert counts only for the train of this moment', async ({ page }) => {
  await open(page, '7:24');
  await event(page, 'open', { screen: 'main', do: 'missed', tripId: '99018' });
  await expect(words(page)).toContainText('It reaches Panvel at 7:28');
  await event(page, 'open', { screen: 'main', do: 'missed', tripId: '98029' });
  await big(page, '7:32');
  await event(page, 'open', { screen: 'main', do: 'missed', tripId: '98029' }); // tapped again later
  await big(page, '7:32');
  expect((await stored<Session>(page, 'session')).missed).toEqual(['98029']);
  await until(page, '7:45');
  await screen(page, 'unsure');
  await event(page, 'open', { screen: 'main', do: 'missed', tripId: '98031' });
  await big(page, '7:43');
});

test('live status broken, train pass, new version: two cards at most, in order', async ({ page }) => {
  await open(page, '7:17', {
    fresh: true, storage: { settings: { passUntil: '2026-12-25' }, health: { lastOkDay: '2026-12-18', badDays: ['2026-12-21', '2026-12-22'] } }, http: 500,
    update: { available: true, versionCode: 9, versionName: '2.0.9', notes: ['One', 'Two'], size: 3400000, error: null },
  });
  await page.clock.runFor(200);
  // The big step stays the only big thing: one slim line, the cards behind it.
  await expect(line(page, 'holiday')).toContainText('+1');
  const ids = async () => { if (!await page.getByRole('dialog').count()) await cards(page); return page.getByRole('dialog').locator('[data-card]').evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.card)); };
  expect(await ids()).toEqual(['holiday', 'live']);
  await card(page, 'holiday').getByRole('button', { name: 'Open' }).click();
  expect(await ids()).toEqual(['live', 'pass']);
  await page.evaluate(() => { (window as unknown as { __http: number }).__http = 200; });
  await setLive(page, { 98029: { delay: 0, at: 'NERUL' } });
  await btn(page, 'Try again').click();
  await expect(page.locator('.snack')).toHaveText('Live status works again');
  expect(await ids()).toEqual(['pass', 'update']);
  await btn(page, 'Renewed').click();
  await btn(page, /^1 month more/).click();
  expect(await stored(page, 'settings')).toMatchObject({ passUntil: '2027-01-25' });
  expect(await ids()).toEqual(['update']);
});

test('tell someone: text, number, and only WhatsApp is opened', async ({ page }) => {
  await open(page, '7:10', { live: { 98029: { delay: 15, at: 'BELAPUR' } }, storage: { contacts: [{ id: 'office', name: 'Office', phone: '98200 00000' }] } });
  await more(page, 'Help');
  await btn(page, 'Tell someone').click();
  await expect(page.getByLabel('Message')).toHaveValue(/office at about 8:17/);
  await page.getByLabel('Message').fill('Late by 5 min & sorry');
  await btn(page, 'Open Office in WhatsApp').click();
  expect((await log(page)).filter((x) => x[0] === 'openUrl')).toEqual([['openUrl', 'https://wa.me/919820000000?text=Late%20by%205%20min%20%26%20sorry']]);
  await more(page, 'Help');
  await btn(page, 'Tell someone').click();
  await btn(page, 'Friend').click();
  await btn(page, 'Choose in WhatsApp').click();
  expect((await log(page)).filter((x) => x[0] === 'openUrl').at(-1)![1]).toMatch(/^https:\/\/wa\.me\/\?text=/);
});

test('his own record in More and in Trips', async ({ page }) => {
  const trips = Array.from({ length: 10 }, (_, i) => ({ ...TRIPS[1]!, id: `t${i}`, date: `2026-12-${22 - i}`, seat: i === 4 ? 'standing' : 'seat', delayMin: 3 }));
  await open(page, '7:17', { storage: { trips } });
  await more(page, 'Crowd');
  await expect(sheet(page)).toContainText(/You usually get a seat|No place stands out yet/);
  await expect(sheet(page)).toContainText('No seat1');
  await btn(page, /^Close$/).click();
  await tab(page, 'Trips');
  await expect(page.locator('.trainrow').first()).toHaveText('7:43 from PanvelSeat 9 of 10, usually 3 min late10 trips');
});

/* ---------- the power rule ---------- */
const busy = async (p: Page) => (await log(p)).filter((x) => ['http', 'locate', 'sync'].includes(x[0] as string)).length;

test('hidden: no request, no look, no clock', async ({ page }) => {
  await open(page, '7:17', { ...LOC, place: HERE, live: { 98029: { delay: 0, at: 'NERUL' } }, news: NEWS('4min late', '3min late') });
  await minute(page);
  expect(await busy(page)).toBeGreaterThan(2);
  await hide(page, true);
  await page.clock.runFor(100);
  const n = await busy(page), all = (await log(page)).length;
  await page.evaluate(() => {
    const w = window as unknown as { __timers: number };
    w.__timers = 0;
    for (const k of ['setTimeout', 'setInterval'] as const) { const old = window[k] as typeof setTimeout; (window as unknown as Record<string, unknown>)[k] = ((...a: Parameters<typeof setTimeout>) => { w.__timers++; return old(...a); }) as typeof setTimeout; }
  });
  await minute(page, 40);
  expect(await busy(page)).toBe(n);
  expect((await log(page)).length).toBe(all);
  expect(await page.evaluate(() => (window as unknown as { __timers: number }).__timers)).toBe(0);
  await expect(words(page)).toContainText('7:18 now'); // the clock stood still
  await expect(page.locator('.film')).toHaveCount(0); // and so does the film
  await hide(page, false);
  await screen(page, 'unsure');
  expect(await busy(page)).toBeGreaterThan(n);
});

for (const [name, hm, date, storage] of [
  ['weekend', '7:15', '2026-12-26', {}], ['leave', '7:15', '2026-12-23', { days: { '2026-12-23': { kind: 'leave' } } }], ['in office', '11:00', '2026-12-23', {}],
  ['reached at home', '20:00', '2026-12-23', { session: { date: '2026-12-23', dir: 'home', option: null, missed: [], startedAt: 1080, seat: null, sameTrain: null, needChoice: null, done: true } }],
] as const) test(`no trip (${name}): the open app asks nothing for an hour`, async ({ page }) => {
  await open(page, hm, { storage: { settings: { location: 'open' }, ...storage }, perms: { location: 'open' }, place: HERE, news: NEWS('22min late', '18min late') }, date);
  await minute(page, 60);
  expect(await busy(page)).toBe(0);
});

test('opened at 5:50 pm without a trip: the lines once, then nothing until he leaves', async ({ page }) => {
  await open(page, '17:50', { news: NEWS('4min late', '3min late', '5:45 PM') });
  await page.clock.runFor(500);
  expect(await newsAsked(page)).toBe(1);
  const n = await busy(page); // the news, and at most 3 trains of the Thane line
  expect(n).toBeLessThanOrEqual(4);
  await minute(page, 45);
  expect(await busy(page)).toBe(n);
});

test('after reaching the office nothing is asked any more', async ({ page }) => {
  await open(page, '8:25', { ...LOC, place: ON_THE_WAY, live: { 99018: { delay: 0, at: 'AIROLI' } }, news: NEWS('4min late', '3min late', '8:20 AM') });
  await until(page, '8:42');
  await screen(page, 'reached');
  expect(await stored<TripRecord[]>(page, 'trips')).toHaveLength(1);
  const n = await busy(page);
  await minute(page, 90);
  await event(page, 'resume');
  await minute(page, 5);
  expect(await busy(page)).toBe(n);
});
