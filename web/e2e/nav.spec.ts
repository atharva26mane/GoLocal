/** One main screen, everything else lies on top of it, and one tap ends a trip. */
import type { Page } from '@playwright/test';
import { back, btn, buttonsInView, event, expect, go, log, minute, more, now, nothingCut, open, screen, stored, tab, test, there, until, words } from './helpers.ts';
import { TRIPS } from './trips.ts';
import type { TripRecord } from '../src/core/index.ts';

const DAY = '2026-12-24', bar = (p: Page) => p.getByRole('navigation', { name: 'Main' }), arrow = (p: Page) => btn(p, 'Back to the main screen');
const count = async (p: Page, what: string) => (await log(p)).filter((x) => x[0] === what).length;

test('from the trip to the main screen, around, and back into the trip', async ({ page }) => {
  await open(page, '7:18', { storage: { trips: TRIPS } }, DAY);
  await there(page);
  await expect(bar(page)).toHaveCount(0);
  await arrow(page).click();
  await screen(page, 'running');
  await expect(bar(page)).toBeVisible();
  await expect(words(page)).toContainText('On the way to office');
  await nothingCut(page);
  await page.waitForTimeout(500); // the new colour grows over the old one
  await buttonsInView(page);
  // Other pages: a slim bar leads back, and "Today" is the main screen, not the old step.
  await tab(page, 'Trips');
  await btn(page, /^Your trip: WAIT/).click();
  await screen(page, 'wait');
  await back(page);
  await screen(page, 'running');
  await tab(page, 'Settings');
  await btn(page, /^Alerts/).click();
  await tab(page, 'Today');
  await screen(page, 'running');
  await expect(page.getByText('How should it call you?')).toHaveCount(0);
  // The trip went on meanwhile.
  await until(page, '7:27', DAY);
  await btn(page, 'Open trip').click();
  await screen(page, 'unsure');
  expect(await count(page, 'exit')).toBe(0);
  await back(page);
  await back(page);
  expect(await count(page, 'exit')).toBe(1);
});

test('"Stop trip" ends it at once: nothing saved, nothing rings, and Undo brings it back', async ({ page }) => {
  await open(page, '7:18', { storage: { trips: TRIPS } }, DAY);
  await there(page);
  const before = (await stored<TripRecord[]>(page, 'trips')).length;
  await arrow(page).click();
  await btn(page, 'Stop trip').click();
  await screen(page, 'office');
  await expect(bar(page)).toBeVisible();
  expect(await count(page, 'forgetTrip')).toBe(1);
  await btn(page, 'Undo').click();
  expect(await now(page)).toMatch(/running|wait/);
  if (await now(page) === 'wait') await arrow(page).click();
  await btn(page, 'Stop trip').click();
  await minute(page, 30);
  await screen(page, 'office');
  expect((await stored<TripRecord[]>(page, 'trips')).length).toBe(before);
  await page.reload();
  await screen(page, 'office');
  await btn(page, 'Start again').click();
  expect(await now(page)).not.toBe('office');
});

test('Stop is in Help on every step too, and in the evening it leads to "Home?"', async ({ page }) => {
  await open(page, '18:05', {}, DAY);
  await btn(page, 'I’m at Digha Gaon').click();
  await back(page);
  await screen(page, 'leave'); // nothing was picked, so nothing runs
  await btn(page, 'I’m at Digha Gaon').click();
  await go(page, 'Direct');
  await until(page, '18:16', DAY);
  await btn(page, 'Yes, I’m in it').click();
  await btn(page, /^SITTING/).click();
  await more(page, 'Help');
  await btn(page, 'Stop trip').click();
  await screen(page, 'leave');
  await expect(words(page)).toContainText('HOME?');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('on the main screen, and now he must get down: the trip comes by itself', async ({ page }) => {
  await open(page, '18:05', {}, DAY);
  await btn(page, 'I’m at Digha Gaon').click();
  await go(page, 'Direct');
  await until(page, '18:16', DAY);
  await btn(page, 'Yes, I’m in it').click();
  await btn(page, /^SITTING/).click();
  await arrow(page).click();
  await tab(page, 'Settings');
  await until(page, '18:53', DAY);
  await screen(page, 'settings');
  await tab(page, 'Today');
  await until(page, '18:54', DAY);
  await screen(page, 'down');
});

test('a sheet on a main screen lies above the bar', async ({ page }) => {
  await open(page, '7:05', { perms: { notifications: false } }, DAY);
  await page.locator('.strip').click();
  await btn(page, /^Close$/).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await event(page, 'back');
  expect(await count(page, 'exit')).toBe(1);
});
