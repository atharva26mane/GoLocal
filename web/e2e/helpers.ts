import { existsSync } from 'node:fs';
import { expect, test as base, type Page } from '@playwright/test';
import type { Answer } from '../src/core/index.ts';

/** On this build machine Chromium is already installed under a fixed name. Anywhere else Playwright finds its own. */
const HERE = '/opt/pw-browsers/chromium_headless_shell';
export const test = base.extend<object, object>({
  launchOptions: [async ({}, use) => { await use(existsSync(HERE) ? { executablePath: HERE } : {}); }, { scope: 'worker' }],
});
export { expect };

export interface Live { [tripId: string]: { delay: number; at?: string; next?: string; kind?: 'at-station' | 'after-station' } | 'none' | 'old' }
export interface Setup {
  live?: Live; offline?: boolean; http?: number; storage?: Record<string, unknown>; perms?: Record<string, boolean | string>; dark?: boolean;
  /** the answer of the news page, where the phone is, the new version, the picked backup file */
  news?: unknown; place?: unknown; update?: unknown; file?: string;
  /** nothing at all is answered yet: also the question about Christmas comes (it would stand on every screen of these days) */
  fresh?: boolean;
  /** Taps count with their real speed. Without it every tap of a test is a calm one, however fast the machine is. */
  fast?: boolean;
}
/** Status of the lines and one notice, as the site sends them. */
export const NEWS = (up: string, down: string, time = '7:10 AM', notice?: { title: string; content: string }) => ({ source: 'm-Indicator', fetchedAt: '2026-12-23T01:40:00.000Z', articles: [
  { id: 's1', title: `Mumbai Local Status: 23 Dec, ${time}`, content: `CSMT-PANVEL: ${down}\nPANVEL-CSMT ${up}`, richContent: '', date: '2026-12-23', image: null, megablock: false },
  ...(notice ? [{ id: 'n1', ...notice, richContent: '', date: '2026-12-23', image: null, megablock: true }] : []),
] });
/** Wednesday 23 Dec 2026, 7:17 -> at('7:17'). Evening with 24 hours: at('18:00') */
export const at = (hm: string, date = '2026-12-23') => new Date(`${date}T${hm.padStart(5, '0')}:00+05:30`);

/** Opens the app at a pretended time with a scripted live site. The clock then only moves when the test moves it. */
export async function open(page: Page, hm: string, o: Setup = {}, date?: string) {
  await page.clock.install({ time: at(hm, date) });
  if (o.dark) await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript((cfg) => {
    const w = window as unknown as { __mock: Record<string, unknown>; __live: Record<string, unknown>; __offline: boolean; __http: number };
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      for (const [k, v] of Object.entries({ ...(cfg.fresh ? {} : { asked: { '2026-12-25': true } }), ...cfg.storage })) localStorage.setItem('gl:' + k, JSON.stringify(v));
    }
    const saved = sessionStorage.getItem('live');
    w.__live = saved ? JSON.parse(saved) : cfg.live ?? {};
    let taps = 0;
    if (!cfg.fast) window.addEventListener('click', (e) => Object.defineProperty(e, 'timeStamp', { value: ++taps * 1000 }), true);
    w.__offline = !!cfg.offline; w.__http = cfg.http ?? 200;
    w.__mock = {
      log: [], update: cfg.update, file: cfg.file, place: cfg.place === undefined ? undefined : () => cfg.place, permissions: { notifications: true, exactAlarms: true, battery: true, ...cfg.perms },
      http: (url: string) => {
        if (w.__offline) return { status: 0, body: '' };
        if (w.__http !== 200) return { status: w.__http, body: '{"message":"no"}' };
        if (url.includes('/api/news')) return cfg.news ? { status: 200, body: JSON.stringify(cfg.news) } : { status: 404, body: '{"message":"no"}' };
        const id = new URL(url).searchParams.get('train')!, r = w.__live[id] as { delay: number; at?: string; next?: string; kind?: string } | string | undefined;
        if (!r || r === 'none') return { status: 404, body: '{"message":"The provider has no real-time report for this train."}' };
        const old = r === 'old', x = typeof r === 'string' ? { delay: 9 } as { delay: number; at?: string; next?: string; kind?: string } : r;
        const kind = x.kind ?? (x.next ? 'after-station' : 'at-station');
        return { status: 200, body: JSON.stringify({ source: 'Mobond m-Tracker', updatedAt: new Date(Date.now() - (old ? 9 : 1) * 60000).toISOString(),
          trains: [{ id, line: 'x', lastStop: x.at ?? null, status: x.at ? (x.next ? `Between ${x.at} - ${x.next}` : `At ${x.at}`) : null, delayMinutes: x.delay, positionKind: kind, nextStop: null, nextArrival: null }] }) };
      },
    };
  }, { live: o.live, offline: o.offline, http: o.http, storage: o.storage, perms: o.perms, fast: o.fast, news: o.news, place: o.place, update: o.update, file: o.file, fresh: o.fresh });
  await page.goto('/');
  await expect(page.locator('.screen')).toBeVisible();
}
/** Changes what the live site says from now on (also after a restart). */
export const setLive = (page: Page, live: Live) => page.evaluate((l) => { (window as unknown as { __live: unknown }).__live = l; sessionStorage.setItem('live', JSON.stringify(l)); }, live);
export const setOffline = (page: Page, off: boolean) => page.evaluate((v) => { (window as unknown as { __offline: boolean }).__offline = v; }, off);

/** Lets the time run, second by second, until hm. */
export async function until(page: Page, hm: string, date?: string) {
  const now = await page.evaluate(() => Date.now()), ms = at(hm, date).getTime() - now;
  if (ms > 0) await page.clock.runFor(ms);
}
export const minute = (page: Page, n = 1) => page.clock.runFor(n * 60000);
/** Which screen he sees: "wait", "look", "stand"... (`data-screen`, the number of the train behind it is left out). */
export const now = async (page: Page) => (await page.locator('.screen').getAttribute('data-screen'))!.replace(/\d+$/, '');
export const screen = (page: Page, name: string) => expect(page.locator('.screen')).toHaveAttribute('data-screen', new RegExp(`^${name}\\d?$`));
export const btn = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).first();
/** The huge word, time or question of the screen. */
export const big = (page: Page, name: string | RegExp) => expect(page.locator('.screen').getByRole('heading', { level: 1 }).first()).toHaveAccessibleName(name);
export const words = (page: Page) => page.locator('.screen');
/** The sheet that lies on top. */
export const sheet = (page: Page) => page.getByRole('dialog').last();
/** "Which way today?": the card of one way, and the button that takes it. */
export const way = (page: Page, name: string) => page.locator('.screen').getByRole('button', { name: new RegExp(`^${name}[,.]`) });
export async function go(page: Page, name: string) { await way(page, name).click(); await btn(page, /^Go (direct|via|another)/i).click(); }
/** He leaves home, takes that way and says that he is at the station. */
export async function there(page: Page, name = 'Via Panvel') { await btn(page, 'I left').click(); await go(page, name); await atPlatform(page); }
/** The walk ends by itself when the train comes. */
export async function atPlatform(page: Page) { if (await now(page) === 'walk') await btn(page, 'I’m at the station').click(); await screen(page, 'wait'); }
/** "More" on the photo, and one of its tabs. */
export async function more(page: Page, tab?: 'Map' | 'Trains' | 'Crowd' | 'Help') {
  await page.locator('.screen').getByRole('button', { name: 'More', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'More' })).toBeVisible();
  if (tab) await page.getByRole('tab', { name: tab }).click();
}
/** What stands in the slim line: opened, with the whole cards in it. */
export const strip = (page: Page) => page.locator('.screen .strip');
export async function cards(page: Page) { await strip(page).click(); await expect(sheet(page)).toBeVisible(); }
/** A trip hides Trips and Settings behind More > Help. */
export async function tab(page: Page, name: 'Today' | 'Trips' | 'Settings') {
  const nav = page.getByRole('navigation').getByRole('button', { name });
  if (await nav.count()) { await nav.click(); return; }
  await more(page, 'Help');
  await sheet(page).getByRole('button', { name, exact: true }).click();
}
/** His days: the date on the photo when no trip runs, else More > Help. */
export async function openDays(page: Page) {
  const date = page.getByRole('button', { name: /Open your days$/ });
  if (await date.count()) { await date.click(); return; }
  await more(page, 'Help');
  await sheet(page).getByRole('button', { name: 'Days', exact: true }).click();
}
/** One of the small cards: the slim line that stands for it, and the whole card in the opened sheet. */
export const line = (page: Page, id: string) => page.locator(`.strip[data-card=${id}]`);
export const card = (page: Page, id: string) => page.getByRole('dialog').locator(`[data-card=${id}]`);
/** Settings, and one of its pages. */
export async function settings(page: Page, group?: RegExp) { await tab(page, 'Settings'); if (group) await btn(page, group).click(); }
export const stored = <T,>(page: Page, key: string) => page.evaluate((k) => JSON.parse(localStorage.getItem('gl:' + k) ?? 'null'), key) as Promise<T>;
export const event = (page: Page, name: string, data: unknown = null) => page.evaluate(([n, d]) => window.__golocal!.event(n as 'back', d as string), [name, data ? JSON.stringify(data) : '']);
/** Trains he asked the live site for. News are counted apart. */
export const liveAsked = async (page: Page) => (await log(page)).filter((x) => x[0] === 'http' && (x[1] as string).includes('/api/live')).map((x) => new URL(x[1] as string).searchParams.get('train')!);
export const newsAsked = async (page: Page) => (await log(page)).filter((x) => x[0] === 'http' && (x[1] as string).includes('/api/news')).length;
export const log = (page: Page) => page.evaluate(() => window.__mock!.log as unknown[][]);
/** Android's back button. */
export const back = (page: Page) => event(page, 'back');
/** What he tapped on notifications while the app was closed: [time, what, train]. */
export const answers = (page: Page, list: [string, Answer['what'], string?][], date = '2026-12-23') => page.evaluate((l) => localStorage.setItem('gl:answers', JSON.stringify(l)),
  list.map(([hm, what, tripId]) => ({ date, at: Number(hm.split(':')[0]) * 60 + Number(hm.split(':')[1]), what, ...(tripId ? { tripId } : {}) })));

/** Nothing sticks out, everything can be read and tapped. Films are bigger than their place, so what is hidden from a screen reader does not count. */
export const nothingCut = async (page: Page) => {
  const bad = await page.evaluate(() => {
    const out: string[] = [], w = document.documentElement.clientWidth, deco = (e: Element) => !!e.closest('.sr, svg, [aria-hidden=true]'), box = document.querySelector('.scroll')!;
    if (box.scrollWidth > box.clientWidth) out.push(`scrolls sideways: ${[...box.querySelectorAll<HTMLElement>('*')].filter((e) => (e.getBoundingClientRect().right > w + 0.5 || e.getBoundingClientRect().left + e.scrollWidth > w + 0.5) && !e.closest('.ph')).map((e) => `${e.tagName}.${e.className} ${e.textContent?.slice(0, 20)}`).slice(0, 4).join(' | ')}`);
    for (const e of document.querySelectorAll<HTMLElement>('.app *')) {
      const r = e.getBoundingClientRect();
      if (!r.width || deco(e)) continue;
      if (r.right > w + 0.5 || r.left < -0.5) out.push(`${e.className || e.tagName}: ${e.textContent?.slice(0, 40)}`);
      if ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) && parseFloat(getComputedStyle(e).fontSize) < 13) out.push(`small text: ${e.textContent}`);
    }
    for (const b of document.querySelectorAll<HTMLElement>('.pan, .waybtn, .card, .group, .more, .sheet')) {
      const r = b.getBoundingClientRect();
      if (r.width) for (const e of b.querySelectorAll<HTMLElement>('*')) if (!deco(e) && e.getBoundingClientRect().right > r.right - (b.matches('.more, .sheet, .pan') ? -0.5 : 3)) out.push(`sticks out of ${b.className}: ${e.textContent?.slice(0, 40)}`);
    }
    for (const e of document.querySelectorAll<HTMLElement>('button, a, input, textarea')) {
      const r = e.getBoundingClientRect(), min = e.closest('.stoplist') ? 37.5 : e.closest('.tp, .more') ? 47.5 : 43.5; // the list of all stops fits on one screen, so its rows are lower
      if (r.width && (r.height < min || r.width < min)) out.push(`small target ${Math.round(r.width)}x${Math.round(r.height)}: ${e.textContent || e.className}`);
      if (e.tagName === 'BUTTON' && e.scrollWidth > e.clientWidth + 1) out.push(`words cut in the button: ${e.textContent}`);
    }
    return out;
  });
  expect.soft(bad).toEqual([]);
};
/** Every big button of a trip screen is on the screen without scrolling, and nothing lies on it. */
export const buttonsInView = async (page: Page) => {
  const bad = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.tacts button, .pftiles button, .halves .pan > button, .chips button')].flatMap((b) => {
    const r = b.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return r.top < 0 || r.bottom > innerHeight + 0.5 ? [`out of the screen by ${Math.round(r.bottom - innerHeight)}: ${b.textContent}`] : top && (b === top || b.contains(top)) ? [] : [`covered by ${top?.className}: ${b.textContent}`];
  }));
  expect.soft(bad).toEqual([]);
};
