/** Talks to Android. In a normal browser it falls back to localStorage and a scriptable mock. */
export interface Native {
  get(key: string): string | null; set(key: string, json: string): void;
  httpGet(reqId: string, url: string, timeoutMs: number): void;
  setWatch(json: string): void; setToday(json: string): void; syncTimetable(force: boolean): void;
  permissions(): string; request(which: 'notifications' | 'exactAlarms' | 'battery'): void;
  testAlert(): void; openUrl(url: string): void; systemBars(dark: boolean): void; vibrate(ms: number): void;
  version(): string; pinWidget(): boolean; exit(): void;
}
export type NativeEvent = 'resume' | 'today' | 'timetable' | 'permissions' | 'open' | 'back';
declare global {
  interface Window {
    GoLocalNative?: Native;
    __golocal?: { http(reqId: string, status: number, body: string): void; event(name: NativeEvent, json: string): void };
    __mock?: { http?: (url: string) => Promise<{ status: number; body: string }> | { status: number; body: string }; permissions?: Record<string, boolean>; log?: unknown[] };
  }
}
const pending = new Map<string, (r: { status: number; body: string }) => void>();
const listeners = new Set<(name: NativeEvent, data: unknown) => void>();
let seq = 0;
if (typeof window !== 'undefined') {
  window.__golocal = {
    http(id, status, body) { const f = pending.get(id); pending.delete(id); f?.({ status, body }); },
    event(name, json) { let d: unknown = null; try { d = json ? JSON.parse(json) : null; } catch { d = null; } listeners.forEach((l) => l(name, d)); },
  };
}
const log = (...a: unknown[]) => { window.__mock?.log?.push(a); };
const web: Native = {
  get: (k) => localStorage.getItem('gl:' + k), set: (k, v) => localStorage.setItem('gl:' + k, v),
  httpGet(id, url) {
    log('http', url);
    const h = window.__mock?.http;
    Promise.resolve(h ? h(url) : { status: 0, body: '' }).then((r) => window.__golocal!.http(id, r.status, r.body), () => window.__golocal!.http(id, 0, ''));
  },
  setWatch(j) { log('watch', j); localStorage.setItem('gl:watch', j); },
  setToday(j) { log('today', j); if (j) localStorage.setItem('gl:today', j); else localStorage.removeItem('gl:today'); },
  syncTimetable(f) { log('sync', f); setTimeout(() => window.__golocal!.event('timetable', '{"ok":false,"error":"offline"}'), 50); },
  permissions: () => JSON.stringify(window.__mock?.permissions ?? { notifications: true, exactAlarms: true, battery: true }),
  request: (w) => log('request', w), testAlert: () => log('testAlert'), openUrl: (u) => { log('openUrl', u); },
  systemBars: (d) => log('bars', d), vibrate: (m) => log('vibrate', m), version: () => 'web', pinWidget: () => false, exit: () => log('exit'),
};
export const isAndroid = () => typeof window !== 'undefined' && !!window.GoLocalNative;
export const native = (): Native => window.GoLocalNative ?? web;
export function load<T>(key: string, fallback: T): T { try { const s = native().get(key); return s ? (JSON.parse(s) as T) : fallback; } catch { return fallback; } }
export const save = (key: string, value: unknown) => native().set(key, JSON.stringify(value));
export function httpGet(url: string, timeoutMs = 12000): Promise<{ status: number; body: string }> {
  return new Promise((resolve) => {
    const id = 'r' + ++seq; pending.set(id, resolve);
    setTimeout(() => { if (pending.delete(id)) resolve({ status: 0, body: '' }); }, timeoutMs + 2000);
    try { native().httpGet(id, url, timeoutMs); } catch { pending.delete(id); resolve({ status: 0, body: '' }); }
  });
}
export function onNative(fn: (name: NativeEvent, data: unknown) => void) { listeners.add(fn); return () => void listeners.delete(fn); }
