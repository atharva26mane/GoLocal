/** Pictures of every screen into docs/built, to look at next to docs/shots. Also checks that nothing is cut off. */
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { minute, nothingCut, open, screen, test, until, type Setup } from './helpers.ts';

const DIR = new URL('../../docs/built/', import.meta.url).pathname;
mkdirSync(DIR, { recursive: true });
const trip = (date: string, dir: 'office' | 'home', dep: number, from: string, reachedAt: number, delayMin: number, seat: 'seat' | 'standing' | null, kind = 'seat') =>
  ({ id: `${date}-${dir}`, date, dir, kind, trains: [{ tripId: 'x' + dep, dep: dep - 20, from: dir === 'office' ? 'KLMG' : 'DIGH' }, { tripId: 'y' + dep, dep, from }], mainDep: dep, mainFrom: from, reachedAt, delayMin, seat, sameTrain: 'same' });
export const TRIPS = [
  trip('2026-12-22', 'home', 1114, 'TNA', 1168, 2, 'seat'), trip('2026-12-22', 'office', 463, 'PNVL', 523, 2, 'seat'),
  trip('2026-12-21', 'home', 1095, 'DIGH', 1147, 6, 'standing', 'direct'), trip('2026-12-21', 'office', 463, 'PNVL', 521, 0, 'seat'),
  trip('2026-12-18', 'home', 1090, 'TNA', 1141, 0, 'seat'), trip('2026-12-18', 'office', 481, 'NEU', 519, 3, 'standing', 'nerul'),
];
const ON = { 98029: { delay: 0, at: 'CBD BELAPUR' } };
type Shot = { name: string; at: string; date?: string; o?: Setup; do?: (p: Page) => Promise<unknown>; view: string; small?: boolean };
const tab = (n: string) => (p: Page) => p.getByRole('navigation').getByRole('button', { name: n }).click();
const btn = (n: string | RegExp) => (p: Page) => p.getByRole('button', { name: n }).first().click();
export const missedTwice = async (p: Page) => { await btn('Missed it')(p); await btn('Missed it')(p); };
const SHOTS: Shot[] = [
  { name: '01-main', at: '7:17', o: { live: ON }, view: 'plan', small: true },
  { name: '02-before-leaving', at: '7:05', view: 'plan', small: true },
  { name: '03-missed-once', at: '7:24', do: async (p) => { await btn('Missed it')(p); }, view: 'plan', small: true },
  { name: '04-to-panvel', at: '7:25', o: { live: { 98029: { delay: 0, at: 'KHANDESHWAR', next: 'PANVEL' } } }, view: 'plan' },
  { name: '05-at-panvel', at: '7:28', view: 'plan', small: true },
  { name: '06-at-panvel-hint', at: '7:28', o: { storage: { learn: { PNVL: { same: 4, changed: 2 } } } }, view: 'plan' },
  { name: '07-at-panvel-answered', at: '7:28', do: btn('Same train'), view: 'plan' },
  { name: '08-on-train', at: '8:07', o: { live: { 99018: { delay: 4, at: 'CBD BELAPUR', next: 'SEAWOODS' } } }, do: btn('Seat'), view: 'train', small: true },
  { name: '09-on-train-timetable-only', at: '7:50', view: 'train' },
  { name: '10-walk', at: '8:33', view: 'plan' },
  { name: '11-late-15', at: '7:10', o: { live: { 98029: { delay: 15, at: 'BELAPUR' } } }, view: 'choose', small: true },
  { name: '12-missed-twice', at: '7:24', do: missedTwice, view: 'choose', small: true },
  { name: '13-late-for-office', at: '7:24', do: async (p) => { await missedTwice(p); await until(p, '8:16'); }, view: 'choose', small: true },
  { name: '14-reached-office', at: '8:39', do: async (p) => { await minute(p, 3); }, view: 'reached', small: true },
  { name: '15-leaving-office', at: '17:52', view: 'leave', small: true },
  { name: '16-way-home', at: '18:00', do: btn('I’m leaving'), view: 'pickhome', small: true },
  { name: '17-going-home', at: '18:00', o: { live: { 99250: { delay: 0 } } }, do: async (p) => { await btn('I’m leaving')(p); await btn('Take the 6:19')(p); await until(p, '18:11'); }, view: 'plan', small: true },
  { name: '18-at-thane', at: '18:00', do: async (p) => { await btn('I’m leaving')(p); await btn('Take the 6:19')(p); await until(p, '18:26'); }, view: 'plan', small: true },
  { name: '19-home-train', at: '18:00', do: async (p) => { await btn('I’m leaving')(p); await btn('Take the 6:19')(p); await until(p, '18:45'); }, view: 'train' },
  { name: '20-home-reached', at: '18:00', do: async (p) => { await btn('I’m leaving')(p); await btn('Take the 6:15')(p); await until(p, '19:02'); }, view: 'reached' },
  { name: '21-home-missed', at: '18:00', do: async (p) => { await btn('I’m leaving')(p); await btn('Take the 6:19')(p); await until(p, '18:25'); await btn('Not at Thane?')(p); await btn('At Thane station')(p); }, view: 'plan' },
  { name: '22-platforms', at: '7:17', do: btn('Platform map'), view: 'platforms', small: true },
  { name: '23-platforms-thane', at: '7:17', do: async (p) => { await btn('Platform map')(p); await btn('Thane')(p); }, view: 'platforms' },
  { name: '24-trips', at: '11:30', o: { storage: { trips: TRIPS } }, do: tab('Trips'), view: 'trips', small: true },
  { name: '25-trips-empty', at: '11:30', do: tab('Trips'), view: 'trips' },
  { name: '26-trip-details', at: '11:30', o: { storage: { trips: TRIPS } }, do: async (p) => { await tab('Trips')(p); await btn(/7:43 from Panvel/)(p); }, view: 'trips' },
  { name: '27-settings', at: '11:30', do: tab('Settings'), view: 'settings', small: true },
  { name: '28-settings-end', at: '11:30', o: { perms: { battery: false, exactAlarms: false } }, do: async (p) => { await tab('Settings')(p); await p.locator('.scroll').evaluate((e) => { e.scrollTop = 9999; }); }, view: 'settings' },
  { name: '29-setting-leave', at: '11:30', do: async (p) => { await tab('Settings')(p); await btn(/^Leave home/)(p); }, view: 'settings', small: true },
  { name: '30-setting-place', at: '11:30', do: async (p) => { await tab('Settings')(p); await btn(/^Office place/)(p); }, view: 'settings' },
  { name: '31-leave-today', at: '7:12', do: async (p) => { await p.getByRole('switch').click(); }, view: 'off', small: true },
  { name: '32-weekend', at: '10:00', date: '2026-12-26', view: 'off' },
  { name: '33-alerts-not-allowed', at: '7:17', o: { perms: { notifications: false } }, view: 'plan', small: true },
  { name: '34-live-check', at: '8:05', o: { live: { 99018: { delay: 6, at: 'KHARGHAR - BELPADA' }, 99020: { delay: 0, at: 'PANVEL' } } }, do: async (p) => { await tab('Settings')(p); await btn(/^Check live trains/)(p); await btn(/Check the 7:43/)(p); await btn(/Check the 8:0/)(p); }, view: 'live' },
  { name: '35-try-another-time', at: '21:00', do: async (p) => { await tab('Settings')(p); await btn(/^Try another time/)(p); }, view: 'test' },
  { name: '36-test-mode', at: '21:00', do: async (p) => { await tab('Settings')(p); await btn(/^Try another time/)(p); await btn(/^At Khandeshwar station/)(p); }, view: 'plan', small: true },
  { name: '37-early', at: '3:00', view: 'early' },
  { name: '38-not-on-train', at: '7:50', do: btn('Not on this train?'), view: 'train' },
  { name: '39-changes', at: '11:30', o: { storage: { sync: { lastOkAt: 1798000000000, changes: [{ tripId: '99018', from: 'PNVL', oldDep: 463, newDep: 460, at: 1798000000000 }, { tripId: '98029', from: 'KLMG', oldDep: 443, newDep: null, at: 1797900000000 }] } } }, do: async (p) => { await tab('Settings')(p); await btn(/^Changes to my trains/)(p); }, view: 'changes' },
];
for (const x of SHOTS) test(`shot ${x.name}`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, x.at, x.o, x.date);
  await x.do?.(page);
  await screen(page, x.view);
  await minute(page, 0.01);
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.screenshot({ path: `${DIR}${x.name}-${theme}.png`, animations: 'disabled' });
    await nothingCut(page);
  }
  if (x.small) {
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 360, height: 740 });
    await page.screenshot({ path: `${DIR}${x.name}-small.png`, animations: 'disabled' });
    await nothingCut(page);
    await page.addStyleTag({ content: 'html{font-size:130%}' });
    await page.screenshot({ path: `${DIR}${x.name}-bigtext.png`, animations: 'disabled' });
    await nothingCut(page);
    await page.setViewportSize({ width: 412, height: 915 });
    await nothingCut(page);
  }
});
