/** Buttons on notifications and on the widget while the app was closed (key 'answers'): put in at their own minute, in order, once. */
import type { Page } from '@playwright/test';
import { answers, atPlatform, big, btn, event, expect, go, log, open, screen, stored, test, there, until, words } from './helpers.ts';
import type { Session, TripRecord, WatchWeek } from '../src/core/index.ts';

const session = (p: Page) => stored<Session>(p, 'session');
const ids = async (p: Page) => (await session(p)).option!.legs.map((l) => l.tripId);
/** The app wakes up again: Android tells it. */
const wake = (p: Page) => event(p, 'resume');

test('a whole trip answered on the lock screen', async ({ page }) => {
  await open(page, '7:08');
  await btn(page, 'I left').click();
  await go(page, 'Via Panvel');
  const [a, z] = await ids(page) as [string, string];
  await until(page, '8:31');
  await answers(page, [['7:24', 'on', a], ['7:28', 'elsewhere', a], ['7:44', 'on', z], ['8:07', 'seat', z], ['8:30', 'off', z]]);
  await wake(page);
  await screen(page, 'done');
  expect(await stored(page, 'answers')).toEqual([]);
  expect(await session(page)).toMatchObject({ seat: 'seat', seatAt: 'NEU', seatT: 487, sameTrain: 'changed' }); // the station of 8:07, not of now
  expect((await session(page)).said).toEqual(expect.arrayContaining([`on:${a}`, `on:${z}`, `off:${z}`]));
  await expect(page.locator('.snack')).toHaveCount(0); // nothing to undo, he did it long ago
  await answers(page, [['8:31', 'push', z]]);
  await wake(page);
  await big(page, 'Where did many people get down?');
  await until(page, '8:42');
  await screen(page, 'reached');
  expect(await stored<TripRecord[]>(page, 'trips')).toMatchObject([{ seat: 'seat', seatAt: 'NEU', stood: 24, out: 'push', sameTrain: 'changed' }]);
  expect(await stored(page, 'learn')).toEqual({ PNVL: { same: 0, changed: 1 } });
});

test('applied once: not again at the next resume or after a restart', async ({ page }) => {
  await open(page, '7:20');
  await there(page);
  const [a] = await ids(page) as [string];
  await until(page, '7:29');
  await answers(page, [['7:28', 'thane', a]]);
  await wake(page);
  await screen(page, 'ask');
  await wake(page);
  await page.reload();
  await screen(page, 'ask');
  expect(await stored(page, 'learn')).toEqual({ PNVL: { same: 1, changed: 0 } });
});

test('"I left" at the start of the app, before the clock moves on', async ({ page }) => {
  await open(page, '7:13', { storage: { answers: [{ date: '2026-12-23', at: 431, what: 'left' }] } });
  await screen(page, 'ways');
  expect(await session(page)).toMatchObject({ leftAt: 431 });
  expect((await log(page)).filter((x) => x[0] === 'vibrate')).toEqual([]);
});

test('"Could not" on the alert: the way back stands there, and Android gets the new trains', async ({ page }) => {
  await open(page, '7:50');
  await btn(page, 'Yes, I’m in it').click();
  await btn(page, 'Skip').click();
  await btn(page, /^STANDING/).click();
  const z = (await ids(page))[1]!;
  await until(page, '8:32');
  await answers(page, [['8:31', 'stuck', z]]);
  await wake(page);
  await screen(page, 'stuck');
  await expect(words(page)).toContainText('Thane is next, 8:36.');
  await btn(page, 'I’m out at Thane').click();
  await atPlatform(page);
  await expect.poll(async () => (await stored<WatchWeek>(page, 'watch')).days[0]!.legs.map((l) => l.dep)).toEqual([521]);
});

test('old, unknown, future and foreign answers change nothing', async ({ page }) => {
  await open(page, '7:18');
  await there(page);
  const was = await session(page);
  await page.evaluate(() => localStorage.setItem('gl:answers', JSON.stringify([null, 5, { date: '2026-12-22', at: 435, what: 'off' }, { date: '2026-12-23', at: 436, what: 'dance' }, { date: '2026-12-23', at: 900, what: 'on' }, { date: '2026-12-23', at: 437, what: 'on', tripId: 'nothing' }])));
  await wake(page);
  await screen(page, 'wait');
  expect((await session(page)).said).toEqual(was.said);
  for (const bad of ['{', '"x"', '{"a":1}']) {
    await page.evaluate((v) => localStorage.setItem('gl:answers', v), bad);
    await wake(page);
    await page.reload();
    await screen(page, 'wait');
  }
});

test('what he said goes to Android: no "Get down" after he is out, no question after he answered', async ({ page }) => {
  const today = async () => (await stored<WatchWeek>(page, 'watch')).days[0]!;
  await open(page, '8:20');
  await btn(page, 'Yes, I’m in it').click();
  await btn(page, 'Skip').click();
  await btn(page, /^SITTING/).click();
  expect(await today()).toMatchObject({ ask: true, down: { station: 'DIGH', bag: false } });
  expect((await today()).down!.stuck).toBe('Get down at Thane 8:36. The 8:41 brings you back to Digha Gaon, 8:46.');
  await until(page, '8:30');
  await btn(page, 'I got down').click();
  expect((await today()).down).toBeNull();
  await btn(page, 'Easy').click();
  expect((await today()).ask).toBe(false);
});
