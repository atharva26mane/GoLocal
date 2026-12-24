import type { AlertId, Settings, Sound } from './types.ts';

export const defaultSettings: Settings = {
  theme: 'phone',
  leaveLeadMin: 13, lateAlertMin: 5,
  officeBy: 540, digToOfficeMin: 10, homeWalkMin: 5, changeMin: 5, seatExtraMaxMin: 20,
  alerts: true, vibrate: true,
  officePlace: 'Digha Gaon railway station, Navi Mumbai',
  wakeBeforeMin: 18, morningUntil: 570, lastCallMin: 5, lockStep: true, location: 'off', passUntil: '', autoUpdate: true,
  sounds: { leave: 'vibrate', board: 'vibrate', bag: 'ring', down: 'ring', late: 'vibrate', ask: 'silent' }, downLead: { office: 2, home: 2 },
};

export function mapsUrl(settings: Settings): string {
  const place = settings.officePlace?.trim() || defaultSettings.officePlace;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place)}&travelmode=driving`;
}

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
/** "Get down" can call him so many minutes before his station. */
export const DOWN_LEAD = { min: 2, max: 10 } as const;
/**
 * How each alert calls him. An alert that is not in it gets its usual sound (an older backup). A value that makes no sense:
 * the usual one too, or null for the whole thing when it must be right (`strict`, for a backup).
 */
export function soundsOf(x: unknown, strict = false): Settings['sounds'] | null {
  if (!isObj(x)) return strict ? null : { ...defaultSettings.sounds };
  const out = { ...defaultSettings.sounds };
  for (const k of Object.keys(out) as AlertId[]) if (x[k] === 'ring' || x[k] === 'vibrate' || x[k] === 'silent') out[k] = x[k] as Sound; else if (strict && x[k] !== undefined) return null;
  return out;
}
export function downLeadOf(x: unknown, strict = false): Settings['downLead'] | null {
  if (!isObj(x)) return strict ? null : { ...defaultSettings.downLead };
  const out = { ...defaultSettings.downLead };
  for (const k of ['office', 'home'] as const) { const n = x[k]; if (Number.isInteger(n) && (n as number) >= DOWN_LEAD.min && (n as number) <= DOWN_LEAD.max) out[k] = n as number; else if (strict && n !== undefined) return null; }
  return out;
}
