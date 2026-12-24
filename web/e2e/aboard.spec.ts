/** "I'm in a train": he names a station, the app finds the train. */
import type { Page } from '@playwright/test';
import { back, big, btn, expect, liveAsked, more, nothingCut, open, screen, setLive, stored, test, until, words } from './helpers.ts';
import type { Session, TripRecord } from '../src/core/index.ts';

const rows = (p: Page) => p.locator('.card', { hasText: 'Which train are you in?' }).locator('.line');

test('in a train: last station, pick the train, time at home from the live report', async ({ page }) => {
  await open(page, '18:35', { live: { 99047: { delay: 4, at: 'KOPARKHAIRNE', next: 'TURBHE' } } });
  await btn(page, 'I’m in a train').click();
  await screen(page, 'aboard');
  await nothingCut(page);
  await btn(page, 'Koparkhairane').click();
  await expect(rows(page).first()).toHaveText(/Thane to PanvelLive: between Koparkhairane and Turbhe, 4.min.lateHome 7:05/);
  expect(await liveAsked(page)).toContain('99047');
  await nothingCut(page);
  await rows(page).first().click();
  await screen(page, 'ask'); // he is in it, so only the seat is a question
  await btn(page, /^STANDING/).click();
  await btn(page, 'No').click();
  await expect(words(page)).toContainText('Quiet now until Khandeshwar, 7:00');
  await until(page, '18:58');
  await screen(page, 'down');
  await until(page, '19:06');
  await screen(page, 'reached');
  expect(await stored<TripRecord[]>(page, 'trips')).toMatchObject([{ dir: 'home', mainDep: 1095, delayMin: 4, seat: 'standing' }]);
});

test('no live report: his station says how late it is, also ten minutes later and after a restart', async ({ page }) => {
  await open(page, '18:39');
  await btn(page, 'I’m in a train').click();
  await btn(page, 'Next station').click();
  await btn(page, 'Turbhe').click();
  const row = rows(page).filter({ hasText: 'Thane to Panvel' }).first(), home = /Home (\d+:\d+)/.exec(await row.innerText())![1]!;
  await expect(row).toContainText('min late');
  await row.click();
  await btn(page, /^SITTING/).click();
  const [h, m] = home.split(':').map(Number) as [number, number], at = `${h}:${String(m - 5).padStart(2, '0')}`; // 5 min walk
  await expect(words(page)).toContainText(`Khandeshwar, ${at}.`);
  await until(page, '18:51');
  await expect(words(page)).toContainText(`Khandeshwar, ${at}.`);
  await page.reload();
  await expect(words(page)).toContainText(`Khandeshwar, ${at}.`);
  // The first real report counts more.
  await setLive(page, { 99047: { delay: 2, at: 'NERUL', next: 'SEAWOODS' } });
  await until(page, '18:53');
  await expect(words(page)).toContainText('Khandeshwar, 6:58.');
});

test('a train that ends early on his way: he changes there', async ({ page }) => {
  await open(page, '18:35');
  await btn(page, 'I’m in a train').click();
  await btn(page, 'Rabale').click();
  const row = rows(page).filter({ hasText: 'Thane to Vashi' }).first();
  await expect(row).toContainText('Change at');
  await row.click();
  await screen(page, 'ride');
  await expect(words(page)).toContainText('Change at');
  await more(page, 'Help');
  await btn(page, 'I’m in another train').click();
  await screen(page, 'aboard');
  await btn(page, 'Rabale').click();
  await expect(rows(page).first()).toBeVisible();
  await btn(page, 'Another station').click();
  await expect(btn(page, 'Rabale')).toBeVisible();
  await back(page);
  await screen(page, 'ride');
});

test('morning: in another train than the plan', async ({ page }) => {
  await open(page, '7:24');
  await btn(page, 'I’m in another train').click();
  await btn(page, 'Kharghar').click();
  await expect(rows(page).first()).toContainText('Office');
  await rows(page).first().click();
  expect(await stored<Session>(page, 'session')).toMatchObject({ dir: 'office', here: true });
  await btn(page, 'Undo').click();
  await screen(page, 'unsure');
  await big(page, '7:23');
});
