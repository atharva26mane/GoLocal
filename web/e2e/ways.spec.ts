/** "Which way today?": the four ways of Thursday 24 Dec 2026, morning and evening, with the reference times of SPEC3. */
import type { Page } from '@playwright/test';
import { atPlatform, big, btn, expect, go, liveAsked, minute, more, open, screen, sheet, stored, test, until, way, words } from './helpers.ts';
import type { Session, WatchWeek } from '../src/core/index.ts';

const DAY = '2026-12-24';
type Ref = { name: string; says: RegExp; map: [string, string][]; off: string[] };
const MORNING: Ref[] = [
  { name: 'Direct', says: /^Direct\. 7:23 from Khandeshwar\. At office 8:17\. No change/, map: [['KLMG', '7:23'], ['DIGH', '8:07']], off: ['PNVL', 'VSH', 'SNPD', 'TNA'] },
  { name: 'Via Panvel', says: /^Via Panvel, your usual\. 7:23 from Khandeshwar, then 7:43 from Panvel\. At office 8:41\. 15 min to change\. Seat/, map: [['KLMG', '7:23'], ['PNVL', '7:28'], ['DIGH', '8:31']], off: ['VSH', 'SNPD', 'TNA'] },
  { name: 'Via Nerul', says: /^Via Nerul\. 7:36 from Khandeshwar, then 8:01 from Nerul\. At office 8:36\. 8 min to change\. Good seat chance/, map: [['KLMG', '7:36'], ['NEU', '7:53'], ['DIGH', '8:26']], off: ['PNVL', 'VSH', 'SNPD', 'TNA'] },
  { name: 'Via Vashi', says: /^Via Vashi\. 7:36 from Khandeshwar, then 8:12 from Vashi\. At office 8:46\. 11 min to change\. Good seat chance/, map: [['KLMG', '7:36'], ['NEU', '7:53'], ['VSH', '8:01'], ['DIGH', '8:36']], off: ['PNVL', 'TNA'] },
];
const EVENING: Ref[] = [
  { name: 'Direct', says: /^Direct, your usual\. 6:15 from Digha Gaon\. At Khandeshwar 6:56\. No change/, map: [['DIGH', '6:15'], ['KLMG', '6:56']], off: ['TNA', 'VSH', 'SNPD', 'PNVL'] },
  { name: 'Via Thane', says: /^Via Thane\. 6:12 from Digha Gaon, then 6:34 from Thane\. At Khandeshwar 7:21\. 17 min to change\. Seat/, map: [['DIGH', '6:12'], ['TNA', '6:17'], ['KLMG', '7:21']], off: ['VSH', 'SNPD', 'PNVL'] },
  { name: 'Via Nerul', says: /^Via Nerul\. 6:22 from Digha Gaon, then 6:56 from Nerul\. At Khandeshwar 7:13\. 9 min to change/, map: [['DIGH', '6:22'], ['NEU', '6:47'], ['KLMG', '7:13']], off: ['TNA', 'VSH', 'SNPD', 'PNVL'] },
  { name: 'Via Vashi', says: /^Via Vashi\. 6:29 from Digha Gaon, then 7:01 from Vashi\. At Khandeshwar 7:29\. 8 min to change/, map: [['DIGH', '6:29'], ['VSH', '6:53'], ['KLMG', '7:29']], off: ['TNA', 'PNVL'] },
];
const cards = (p: Page) => p.locator('.screen').getByRole('button', { name: /^(Direct|Via \w+)[,.]/ });
/** All 17 stations with a time or without one, the change marked, and the same way in the head. */
async function map(page: Page, w: Ref) {
  await more(page, 'Map');
  const at = (code: string) => sheet(page).locator(`[data-code=${code}] text`);
  await expect(sheet(page).locator('[data-code]')).toHaveCount(17);
  await expect(sheet(page).getByRole('heading').first()).toContainText(w.name);
  for (const [code, t] of w.map) await expect(at(code)).toContainText(` ${t}`);
  for (const code of w.off) await expect(at(code)).not.toContainText(/\d/);
  await expect(sheet(page).locator('.st.change')).toHaveCount(w.name === 'Direct' ? 0 : 1);
  await expect(sheet(page).locator('.way path')).toHaveCount(w.name === 'Direct' ? 1 : 2);
  // Every station has its name, and no two names lie on each other.
  const hits = await sheet(page).locator('[data-code] text').evaluateAll((l) => l.flatMap((a, i) => l.slice(i + 1).flatMap((b) => { const p = a.getBoundingClientRect(), q = b.getBoundingClientRect(); return Math.min(p.right, q.right) - Math.max(p.left, q.left) > 3 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 5 ? [`${a.textContent} on ${b.textContent}`] : []; })));
  expect(hits).toEqual([]);
  await btn(page, /^Close$/).click();
}

test('morning at 7:18: four ways, their times, and each one on the map', async ({ page }) => {
  await open(page, '7:18', {}, DAY);
  await btn(page, 'I left').click();
  await expect(cards(page)).toHaveCount(4);
  for (const [i, w] of MORNING.entries()) await expect(cards(page).nth(i)).toHaveAccessibleName(w.says);
  await expect(way(page, 'Via Panvel')).toHaveAttribute('aria-pressed', 'true'); // his usual one
  for (const w of MORNING) {
    await go(page, w.name);
    await screen(page, 'walk');
    await big(page, w.map[0]![1]);
    await map(page, w);
    if (w.name !== 'Direct') await expect(words(page)).toContainText(/The board says /);
    await btn(page, 'Undo').click();
    await screen(page, 'ways');
  }
  // The other ways stay one tap away while he walks.
  await go(page, 'Direct');
  await more(page, 'Trains');
  await sheet(page).getByRole('button', { name: /^Via Nerul/ }).click();
  await big(page, '7:36');
  expect((await stored<Session>(page, 'session')).option).toMatchObject({ kind: 'nerul' });
});

test('evening at 5:59: four ways, their times, and each one on the map', async ({ page }) => {
  await open(page, '17:59', {}, DAY);
  await btn(page, 'I’m leaving').click();
  await expect(cards(page)).toHaveCount(4);
  for (const [i, w] of EVENING.entries()) await expect(cards(page).nth(i)).toHaveAccessibleName(w.says);
  for (const w of EVENING) {
    await go(page, w.name);
    await big(page, w.map[0]![1]);
    await map(page, w);
    const day = (await stored<WatchWeek>(page, 'watch')).days[0]!;
    expect(day.legs.map((l) => l.from)).toEqual(w.name === 'Direct' ? ['DIGH'] : ['DIGH', w.map[1]![0]]);
    await btn(page, 'Undo').click();
    await screen(page, 'pickhome');
  }
});

test('trains in More: what happens when he misses it, and a later one with a tap', async ({ page }) => {
  await open(page, '7:18', {}, DAY);
  await btn(page, 'I left').click();
  await go(page, 'Via Panvel');
  await more(page, 'Trains');
  const card = (n: string) => sheet(page).getByRole('button', { name: new RegExp(`^${n}`) });
  await expect(card('Via Panvel')).toHaveAttribute('aria-pressed', 'true');
  await expect(card('Via Panvel')).toContainText('If you miss it: take the 7:32 and the 7:43, there at 8:41');
  await sheet(page).getByRole('button', { name: /^Take the/ }).first().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(btn(page, 'Undo')).toBeVisible();
});

test('he leaves the question open: all ways are asked for, then the clock goes on with his usual one', async ({ page }) => {
  await open(page, '7:18', { live: { 98029: { delay: 0 } } }, DAY);
  await btn(page, 'I left').click();
  await minute(page);
  // While the question is open the first train of every way is asked for.
  expect(new Set(await liveAsked(page)).size).toBeGreaterThanOrEqual(4);
  await until(page, '7:24', DAY); // he never picked one: by the clock he is in his usual train now
  await screen(page, 'unsure');
  await btn(page, 'Missed it').click();
  await big(page, '7:32');
});

test('via Vashi to office: the change is at Vashi, with its own platform tiles', async ({ page }) => {
  await open(page, '7:18', {}, DAY);
  await btn(page, 'I left').click();
  await go(page, 'Via Vashi');
  await until(page, '7:34', DAY);
  await atPlatform(page);
  await btn(page, 'I got on').click();
  await screen(page, 'ride');
  await big(page, 'Vashi');
  await until(page, '7:59', DAY);
  await screen(page, 'hop');
  await btn(page, 'I got down').click();
  await big(page, '8:12');
  await expect(words(page)).toContainText('The board says Thane. It starts here.');
  await btn(page, 'I got on').click();
  await screen(page, 'platform');
  await btn(page, 'Skip').click();
  await screen(page, 'ask');
});
