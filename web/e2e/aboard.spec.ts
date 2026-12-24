import type { Page } from '@playwright/test';
import { expect, hero, liveAsked, nothingCut, open, screen, setLive, stored, test, until } from './helpers.ts';
import type { Session, TripRecord } from '../src/core/index.ts';

const btn = (p: Page, n: string | RegExp) => p.getByRole('button', { name: n }).first();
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
  await screen(page, 'train');
  await expect(hero(page)).toContainText('Khandeshwar');
  await expect(hero(page)).toContainText('7:00');
  await expect(page.locator('.step.end')).toContainText('7:05');
  await until(page, '19:06');
  await screen(page, 'reached');
  expect(await stored<TripRecord[]>(page, 'trips')).toMatchObject([{ dir: 'home', mainDep: 1095, delayMin: 4 }]);
});

test('no live report: his station says how late it is, also ten minutes later and after a restart', async ({ page }) => {
  await open(page, '18:39');
  await btn(page, 'I’m in a train').click();
  await btn(page, 'Next station').click();
  await btn(page, 'Turbhe').click();
  const row = rows(page).filter({ hasText: 'Thane to Panvel' }).first(), home = /Home (\d+:\d+)/.exec(await row.innerText())![1]!;
  await expect(row).toContainText('min late');
  await row.click();
  await screen(page, 'train');
  await expect(hero(page)).toContainText('By your station');
  await expect(page.locator('.step.end')).toContainText(home);
  await until(page, '18:51');
  await expect(page.locator('.step.end')).toContainText(home);
  await page.reload();
  await expect(page.locator('.step.end')).toContainText(home);
  // The first real report counts more.
  await setLive(page, { 99047: { delay: 2, at: 'NERUL', next: 'SEAWOODS' } });
  await until(page, '18:53');
  await expect(hero(page)).toContainText('2 min late');
  await expect(hero(page)).toContainText('Now between Nerul');
});

test('a train that ends early, and the wrong train', async ({ page }) => {
  await open(page, '18:35');
  await btn(page, 'I’m in a train').click();
  await btn(page, 'Rabale').click();
  const row = rows(page).filter({ hasText: 'Thane to Vashi' }).first();
  await expect(row).toContainText('Change at');
  await row.click();
  await screen(page, 'plan');
  await expect(hero(page)).toContainText('You are on the Vashi train');
  await btn(page, 'Not on this train?').click();
  await btn(page, 'In another train').click();
  await screen(page, 'aboard');
  await btn(page, 'Rabale').click();
  await expect(rows(page).first()).toBeVisible();
  await btn(page, 'Another station').click();
  await expect(btn(page, 'Rabale')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await screen(page, 'plan');
});

test('morning: in another train than the plan', async ({ page }) => {
  await open(page, '7:18');
  await btn(page, 'I’m in another train').click();
  await btn(page, 'Kharghar').click();
  await expect(rows(page).first()).toContainText('Office');
  await rows(page).first().click();
  const s = await stored<Session>(page, 'session');
  expect(s).toMatchObject({ dir: 'office', here: true });
  await btn(page, 'Undo').click();
  await screen(page, 'plan');
});
