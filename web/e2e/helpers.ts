import { existsSync } from 'node:fs';
import { expect, test as base, type Page } from '@playwright/test';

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
/** Settings, and one of its pages. */
export async function settings(page: Page, group?: RegExp) {
  await page.getByRole('navigation').getByRole('button', { name: 'Settings' }).click();
  if (group) await page.getByRole('button', { name: group }).first().click();
}
export const minute = (page: Page, n = 1) => page.clock.runFor(n * 60000);
export const screen = (page: Page, name: string) => expect(page.locator('.screen')).toHaveAttribute('data-screen', name);
export const hero = (page: Page) => page.locator('.hero');
/** He says that he left home and that he is at the station. */
export async function there(page: Page) { for (const n of [/^(Yes, I left|I left already)$/, 'I reached the station']) { const b = page.getByRole('button', { name: n }); if (await b.count()) await b.click(); } }
/** At Panvel or Thane: the time of his own train in "Where does your train go now?" */
export const own = (page: Page) => page.locator('.answer.hot b');
export const stored = <T,>(page: Page, key: string) => page.evaluate((k) => JSON.parse(localStorage.getItem('gl:' + k) ?? 'null'), key) as Promise<T>;
export const event = (page: Page, name: string, data: unknown = null) => page.evaluate(([n, d]) => window.__golocal!.event(n as 'back', d as string), [name, data ? JSON.stringify(data) : '']);
/** Trains he asked the live site for. News are counted apart. */
export const liveAsked = async (page: Page) => (await log(page)).filter((x) => x[0] === 'http' && (x[1] as string).includes('/api/live')).map((x) => new URL(x[1] as string).searchParams.get('train')!);
export const newsAsked = async (page: Page) => (await log(page)).filter((x) => x[0] === 'http' && (x[1] as string).includes('/api/news')).length;
export const log = (page: Page) => page.evaluate(() => window.__mock!.log as unknown[][]);
export const nothingCut = async (page: Page) => {
  const bad = await page.evaluate(() => {
    const out: string[] = [], w = document.documentElement.clientWidth;
    if (document.querySelector('.scroll')!.scrollWidth > document.querySelector('.scroll')!.clientWidth) out.push('scrolls sideways');
    for (const e of document.querySelectorAll<HTMLElement>('.app *')) {
      const r = e.getBoundingClientRect();
      if (!r.width || e.closest('.sr, svg')) continue;
      if (r.right > w + 0.5 || r.left < -0.5) out.push(`${e.className || e.tagName}: ${e.textContent?.slice(0, 40)}`);
    }
    for (const box of document.querySelectorAll<HTMLElement>('.hero, .opt, .card, .group')) {
      const b = box.getBoundingClientRect();
      for (const e of box.querySelectorAll<HTMLElement>('*')) if (!e.closest('.sr') && e.getBoundingClientRect().right > b.right - 3) out.push(`sticks out of ${box.className}: ${e.textContent?.slice(0, 40)}`);
    }
    // Easy to tap (44 px) and to read (13 px).
    for (const e of document.querySelectorAll<HTMLElement>('button, a, input, textarea')) { const r = e.getBoundingClientRect(); if (r.width && (r.height < 43.5 || r.width < 43.5)) out.push(`small target ${Math.round(r.width)}x${Math.round(r.height)}: ${e.textContent || e.className}`); }
    for (const e of document.querySelectorAll<HTMLElement>('.app *')) if ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) && parseFloat(getComputedStyle(e).fontSize) < 13) out.push(`small text: ${e.textContent}`);
    return out;
  });
  expect(bad).toEqual([]);
};
