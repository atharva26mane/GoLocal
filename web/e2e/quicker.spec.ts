/** "Go quicker", the bag on the way, and what stays without net. The 6:15 home, and a CSMT train at Juinagar that is late. */
import type { Page } from '@playwright/test';
import { atPlatform, back, big, btn, buttonsInView, expect, go, liveAsked, nothingCut, open, screen, setLive, setOffline, stored, test, until, words, type Live } from './helpers.ts';
import { TRIPS } from './trips.ts';
import type { Session, TripRecord, WatchWeek } from '../src/core/index.ts';

const DAY = '2026-12-24', MINE = '99047', CSMT = '98185', LIVE: Live = { [MINE]: { delay: 0 }, [CSMT]: { delay: 11, at: 'VASHI' } };
async function in615(page: Page, live: Live = LIVE) {
  await open(page, '18:05', { live, storage: { trips: TRIPS } }, DAY);
  await btn(page, 'I’m at Digha Gaon').click();
  await go(page, 'Direct');
  await atPlatform(page);
  await until(page, '18:16', DAY);
  await btn(page, /^(Yes, I’m in it|I got on)$/).click();
  await btn(page, /^STANDING/).click();
  await btn(page, 'Yes, on the rack').click();
}
const today = async (p: Page) => (await stored<WatchWeek>(p, 'watch')).days[0]!;

test('the late CSMT train: list, plan, change, and the trip in the record', async ({ page }) => {
  await in615(page);
  await until(page, '18:29', DAY);
  expect(await liveAsked(page)).not.toContain(CSMT); // it costs nothing until he asks
  await btn(page, 'Go quicker').click();
  await page.clock.runFor(2000);
  expect(await liveAsked(page)).toContain(CSMT);
  const card = btn(page, /^Khandeshwar 6:59, 3 min later\. Get down at Juinagar 6:35\. Catch the 6:27 to Panvel, platform.3, 11.min late$/);
  await expect(card).toBeVisible();
  await expect(words(page)).toContainText('As planned: Khandeshwar 6:56');
  await nothingCut(page);
  // Any other station, with the trains from there.
  await btn(page, /^6:46 ?Belapur/).click();
  await expect(page.locator('.q-from .q-train').first()).toBeVisible();
  await nothingCut(page);
  await card.click();
  await screen(page, 'ride');
  await big(page, 'Juinagar');
  await page.waitForTimeout(500); // the new colour grows over the old one
  await nothingCut(page);
  await buttonsInView(page);
  expect(await today(page)).toMatchObject({ bag: MINE, gap: 2, hops: [{ tripId: MINE }], down: { station: 'KLMG', bag: false } });
  await until(page, '18:31', DAY);
  await btn(page, /^Take your bag/).click();
  await until(page, '18:33', DAY);
  await screen(page, 'hop');
  await expect(words(page)).toContainText('Then the 6:27 on platform 3, you have 3 min.');
  await btn(page, 'I got down').click();
  await screen(page, 'next');
  await btn(page, 'I got on').click();
  await screen(page, 'ask'); // another train: sitting or standing, and where the bag is
  await btn(page, /^STANDING/).click();
  await screen(page, 'bag');
  await btn(page, 'No').click();
  await until(page, '19:06', DAY);
  expect((await stored<TripRecord[]>(page, 'trips'))[0]).toMatchObject({ dir: 'home', trains: [{ tripId: MINE }, { tripId: CSMT }], reachedAt: 1144, delayMin: 11 });
});

test('he changes his mind, or the other train is gone: back to the old plan with everything he said', async ({ page }) => {
  await in615(page);
  await until(page, '18:29', DAY);
  const pick = async () => { await btn(page, 'Go quicker').click(); await page.clock.runFor(2000); await page.locator('.quick').first().click(); await screen(page, 'ride'); };
  await pick();
  await btn(page, 'No, I stay in this train').click();
  await screen(page, 'stand');
  expect(await stored<Session>(page, 'session')).toMatchObject({ seat: 'standing', bag: { trip: MINE, up: true }, option: { legs: [{ tripId: MINE, to: 'KLMG' }] } });
  await pick();
  await setLive(page, { ...LIVE, [CSMT]: { delay: 7, at: 'SANPADA' } });
  await until(page, '18:32', DAY);
  await screen(page, 'stand');
  await expect(words(page)).toContainText('You can’t catch the 6:27 any more. Stay in this train.');
  expect((await today(page)).hops).toEqual([]);
  await btn(page, 'Go quicker').click();
  await back(page);
  await screen(page, 'stand');
});

test('no net: the last known late time stays until the end, also after a restart', async ({ page }) => {
  await in615(page, { [MINE]: { delay: 9 } });
  await expect(words(page)).toContainText('Khandeshwar, 7:05');
  await setOffline(page, true);
  await until(page, '18:45', DAY);
  await expect(words(page)).toContainText('No net, last known time');
  await expect(words(page)).toContainText('Khandeshwar, 7:05');
  await page.reload();
  await setOffline(page, true);
  await expect(words(page)).toContainText('Khandeshwar, 7:05');
  await until(page, '18:58', DAY);
  await screen(page, 'stand'); // by the timetable he would be there
  await until(page, '19:03', DAY);
  await screen(page, 'down');
});
