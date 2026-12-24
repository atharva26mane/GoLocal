/**
 * Every screen in the sizes that count: nothing cut, every button easy to tap and in view, words big enough, also with the big text of the phone.
 * SHOTS=/some/folder also puts pictures of them there.
 */
import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { atPlatform, back, btn, buttonsInView, cards, event, expect, go, more, NEWS, nothingCut, open, openDays, screen, settings, setLive, tab, test, there, until, way, type Live } from './helpers.ts';
import { TOLD, TRIPS } from './trips.ts';

const SHOTS = process.env.SHOTS, DIR = `${SHOTS}/`, DAY = '2026-12-24';
if (SHOTS) mkdirSync(DIR, { recursive: true });
/** width, height, text in % */
type Size = readonly [number, number, number];
const PHONES: Size[] = [[390, 844, 100], [360, 780, 100]], ALL: Size[] = [...PHONES, [360, 780, 130], [320, 640, 100], [430, 932, 200], [780, 360, 100]];
async function check(p: Page, name: string, sizes: Size[] = [...PHONES, [360, 780, 130]], inView = true) {
  for (const [width, height, text] of sizes) {
    await p.setViewportSize({ width, height });
    await p.evaluate((v) => { document.documentElement.style.fontSize = v === 100 ? '' : v + '%'; }, text);
    await test.step(`${name} ${width}x${height} ${text}%`, async () => {
      await nothingCut(p);
      if (inView && height >= 780 && text === 100) await buttonsInView(p);
      if (SHOTS) await p.screenshot({ path: `${DIR}${name}-${width}-${text}.png`, animations: 'disabled' });
    });
  }
  if (SHOTS) { await p.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' }); await p.screenshot({ path: `${DIR}${name}-dark.png`, animations: 'disabled' }); await p.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' }); }
  await p.evaluate(() => { document.documentElement.style.fontSize = ''; });
  await p.setViewportSize({ width: 390, height: 844 });
}
const calm = (p: Page) => p.emulateMedia({ reducedMotion: 'reduce' });
const LIVE: Live = { 98029: { delay: 2, at: 'KHARGHAR' }, 99018: { delay: 0, at: 'PANVEL' } };
const BLOCK = { title: 'Harbour line mega block on 24.12.2026', content: 'Mega block between Panvel and Vashi on the Harbour line on 24.12.2026 from 11.05 am to 4.05 pm. Trains between Panvel and Vashi are cancelled in this time.' };

test('the way to office, screen by screen', async ({ page: p }) => {
  test.setTimeout(120000);
  await calm(p);
  await open(p, '7:16', { live: LIVE, news: NEWS('22min late', '18min late'), storage: { trips: TOLD } }, DAY);
  await check(p, 'leave');
  await btn(p, 'I left').click();
  await check(p, 'ways', undefined, false); // four cards: they may scroll, the button stays
  await expect(btn(p, /^Go /)).toBeInViewport();
  await go(p, 'Via Panvel');
  await check(p, 'walk');
  await atPlatform(p);
  await check(p, 'wait');
  await until(p, '7:26', DAY);
  await check(p, 'unsure');
  await btn(p, 'Yes, I’m in it').click();
  await check(p, 'look');
  await btn(p, 'No, something else').click();
  await check(p, 'next');
  await btn(p, 'I got on').click();
  await check(p, 'platform');
  await btn(p, 'Skip').click();
  await check(p, 'ask');
  await btn(p, /^STANDING/).click();
  await check(p, 'bag');
  await btn(p, 'Yes, on the rack').click();
  await check(p, 'stand');
  await setLive(p, { 99018: { delay: 0, at: 'JUINAGAR', next: 'TURBHE' } });
  await until(p, '8:12', DAY);
  await screen(p, 'near');
  await check(p, 'near');
  await btn(p, 'I got a seat').click();
  await check(p, 'seat');
  await btn(p, 'Other station').click();
  await check(p, 'seat-list', undefined, false);
  await btn(p, 'Save').click();
  await check(p, 'sit');
  await until(p, '8:29', DAY);
  await check(p, 'down');
  await btn(p, 'Could not').click();
  await check(p, 'stuck');
  await btn(p, /^I’m out at/).click();
  await check(p, 'back');
  await until(p, '8:46', DAY);
  await screen(p, 'down');
  await btn(p, 'I got down').click();
  await check(p, 'done-earlier');
});
test('a change at Nerul, and the end of the trip', async ({ page: p }) => {
  test.setTimeout(90000);
  await calm(p);
  await open(p, '7:18', {}, DAY);
  await there(p, 'Via Nerul');
  await btn(p, 'I got on').click();
  await check(p, 'ride');
  await until(p, '7:51', DAY);
  await check(p, 'hop');
  await btn(p, 'I got down').click();
  await check(p, 'next-nerul');
  await btn(p, 'I got on').click();
  await btn(p, 'Skip').click();
  await btn(p, /^SITTING/).click();
  await until(p, '8:26', DAY);
  await btn(p, 'I got down').click();
  await check(p, 'done');
  await btn(p, 'Easy').click();
  await check(p, 'downs', undefined, false);
  await btn(p, 'Didn’t see').click();
  await until(p, '8:37', DAY);
  await screen(p, 'reached');
  await check(p, 'reached');
});
test('the way home and the days without a trip', async ({ page: p }) => {
  test.setTimeout(90000);
  await calm(p);
  await open(p, '17:50', { storage: { trips: TRIPS } }, DAY);
  await check(p, 'home', undefined, false);
  await expect(btn(p, 'I’m leaving')).toBeInViewport();
  await btn(p, 'I’m leaving').click();
  await check(p, 'ways-home', undefined, false);
  await go(p, 'Via Thane');
  await check(p, 'walk-home');
  await until(p, '18:20', DAY);
  await check(p, 'look-thane');
  await until(p, '18:36', DAY);
  await check(p, 'unsure-thane');
  await btn(p, 'Yes, I’m in it').click();
  await btn(p, 'Skip').click();
  await btn(p, /^SITTING/).click();
  await check(p, 'sit-home');
  await until(p, '19:19', DAY);
  await check(p, 'down-home');
  await until(p, '0:30', '2026-12-25');
  await check(p, 'night');
  await until(p, '9:00', '2026-12-26');
  await check(p, 'off');
});
test('what goes wrong: late, missed, no net, cards, late for office', async ({ page: p }) => {
  test.setTimeout(90000);
  await calm(p);
  await open(p, '7:16', { fresh: true, live: { 98029: { delay: 15, at: 'CBD BELAPUR' } }, news: NEWS('22min late', '18min late', '7:10 AM', BLOCK), perms: { notifications: false } }, DAY);
  await p.clock.runFor(500);
  await check(p, 'late', undefined, false);
  await cards(p);
  await check(p, 'cards', undefined, false);
  await btn(p, /^Close$/).click();
  await btn(p, 'Stay on the 7:23 plan').click();
  await setLive(p, { 98029: { delay: 9, at: 'CBD BELAPUR' } });
  await until(p, '7:18', DAY);
  await check(p, 'leave-strip');
  await btn(p, 'I left').click();
  await atPlatform(p); // he stays on his plan, so he is not asked for the way
  await check(p, 'wait-strip');
  await btn(p, 'Missed it').click();
  if (await btn(p, 'Missed it').count()) await btn(p, 'Missed it').click();
  await until(p, '8:16', DAY);
  await expect(way(p, 'Direct')).toBeVisible();
  await check(p, 'late-office', undefined, false);
});
test('no net: the small word covers nothing', async ({ page: p }) => {
  await calm(p);
  await open(p, '7:16', { offline: true }, DAY);
  await there(p);
  await check(p, 'offline');
  await btn(p, 'I got on').click();
  await check(p, 'offline-look');
});
test('More: four tabs and the problems', async ({ page: p }) => {
  test.setTimeout(90000);
  await calm(p);
  await open(p, '7:18', { live: LIVE, storage: { trips: [...TOLD, ...TRIPS] } }, DAY);
  await there(p);
  for (const t of ['Map', 'Trains', 'Crowd', 'Help'] as const) { await more(p, t); await check(p, `more-${t.toLowerCase()}`, [...PHONES, [360, 780, 130]], false); await back(p); }
  for (const t of ['It is an AC train', 'Platform changed', 'Line stopped']) { await more(p, 'Help'); await btn(p, t).click(); await check(p, `help-${t.split(' ').at(-1)}`, undefined, false); await back(p); await back(p); }
});
test('older pages, very narrow, wide, low and with big text', async ({ page: p }) => {
  test.setTimeout(120000);
  await calm(p);
  await open(p, '11:30', { storage: { trips: [...TOLD, ...TRIPS], days: { '2026-12-28': { kind: 'leave' } }, contacts: [{ id: 'friend', name: 'Rahul', phone: '+91 98200 00001' }] } }, DAY);
  const page = async (name: string, go: () => Promise<unknown>) => { await go(); await check(p, `page-${name}`, ALL, false); };
  await page('trips', () => tab(p, 'Trips'));
  await page('trip', () => p.locator('.trip').first().click());
  await back(p);
  await page('crowd', () => btn(p, 'Which train has a seat?').click());
  await page('settings', () => tab(p, 'Settings'));
  for (const g of ['When GoLocal works', 'Alerts', 'My rules', 'Location', 'Messages', 'Timetable', 'Backup', 'App update', 'Battery', 'Check the app']) await page(g.toLowerCase().replaceAll(' ', '-'), () => settings(p, new RegExp(`^${g}`)));
  await page('test', () => btn(p, /^Try another time/).click());
  await tab(p, 'Today');
  await page('days', () => openDays(p));
  await page('day', () => btn(p, /^Monday, 28 Dec/).click());
  await back(p);
  await tab(p, 'Settings');
  await page('pass', () => btn(p, /^Train pass/).click());
  await event(p, 'open', { screen: 'main' });
  await page('aboard', () => btn(p, 'I’m in a train').click());
});
