/** Talks to Android. In a normal browser it falls back to localStorage and a scriptable mock. */
export interface Native {
  get(key: string): string | null; set(key: string, json: string): void;
  httpGet(reqId: string, url: string, timeoutMs: number): void;
  setWatch(json: string): void; setToday(json: string): void; syncTimetable(force: boolean): void;
  permissions(): string; request(which: 'notifications' | 'exactAlarms' | 'battery' | 'location' | 'locationAlways'): void;
  testAlert(id?: string): void; openUrl(url: string): void; systemBars(dark: boolean): void; vibrate(ms: number): void;
  version(): string; pinWidget(): boolean; exit(): void;
  locate(reqId: string): void; leftHome(): void; setReminder(json: string): void;
  /** The trip is stopped or begins again at home: its notifications go, and what he told about it is forgotten. */
  forgetTrip(): void;
  saveFile(name: string, json: string): void; openFile(): void; checkUpdate(): void; installUpdate(): void;
}
export type NativeEvent = 'resume' | 'today' | 'timetable' | 'permissions' | 'open' | 'back' | 'file' | 'update';
declare global {
  interface Window {
    GoLocalNative?: Native;
    __golocal?: { http(reqId: string, status: number, body: string): void; place(reqId: string, json: string): void; event(name: NativeEvent, json: string): void };
    __mock?: { http?: (url: string) => Promise<{ status: number; body: string }> | { status: number; body: string }; permissions?: Record<string, boolean | string>; place?: () => Place; file?: string; update?: unknown; log?: unknown[] };
  }
}
export interface Place { ok: boolean; lat?: number; lng?: number; acc?: number; at?: number; why?: string }
const places = new Map<string, (p: Place) => void>();
const pending = new Map<string, (r: { status: number; body: string }) => void>();
const listeners = new Set<(name: NativeEvent, data: unknown) => void>();
let seq = 0;
if (typeof window !== 'undefined') {
  window.__golocal = {
    http(id, status, body) { const f = pending.get(id); pending.delete(id); f?.({ status, body }); },
    place(id, json) { const f = places.get(id); places.delete(id); let p: Place = { ok: false, why: 'error' }; try { p = JSON.parse(json) as Place; } catch { /* unreadable */ } f?.(p); },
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
  request: (w) => log('request', w), testAlert: (id) => log("testAlert", id), openUrl: (u) => { log('openUrl', u); },
  systemBars: (d) => log('bars', d), vibrate: (m) => log('vibrate', m), version: () => 'web', pinWidget: () => false, exit: () => log('exit'),
  locate(id) { log('locate'); const p = window.__mock?.place?.() ?? { ok: false, why: 'off' }; setTimeout(() => window.__golocal!.place(id, JSON.stringify(p)), 10); },
  leftHome: () => log('leftHome'), forgetTrip: () => log('forgetTrip'), setReminder: (j) => { log('reminder', j); if (j) localStorage.setItem('gl:remind', j); else localStorage.removeItem('gl:remind'); },
  saveFile(name, j) { log('saveFile', name, j); setTimeout(() => window.__golocal!.event('file', '{"ok":true}'), 20); },
  openFile() { log('openFile'); const t = window.__mock?.file; setTimeout(() => window.__golocal!.event('file', JSON.stringify(t ? { ok: true, text: t } : { ok: false })), 20); },
  checkUpdate() { log('checkUpdate'); setTimeout(() => window.__golocal!.event('update', JSON.stringify(window.__mock?.update ?? { available: false, error: null })), 20); },
  installUpdate() { log('installUpdate'); setTimeout(() => window.__golocal!.event('update', '{"progress":100}'), 50); },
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
/** One position, only when he switched location on. Never kept or sent anywhere. */
export function locate(): Promise<Place> {
  return new Promise((resolve) => {
    const id = 'p' + ++seq; places.set(id, resolve);
    setTimeout(() => { if (places.delete(id)) resolve({ ok: false, why: 'timeout' }); }, 15000);
    try { native().locate(id); } catch { places.delete(id); resolve({ ok: false, why: 'error' }); }
  });
}
