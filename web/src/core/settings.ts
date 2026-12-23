import type { Settings } from './types.ts';

export const defaultSettings: Settings = {
  theme: 'phone',
  leaveLeadMin: 13, lateAlertMin: 5,
  officeBy: 540, digToOfficeMin: 10, homeWalkMin: 5, changeMin: 5, seatExtraMaxMin: 20,
  alerts: true, vibrate: true,
  officePlace: 'Digha Gaon railway station, Navi Mumbai',
  wakeBeforeMin: 18, morningUntil: 570, lastCallMin: 5, lockStep: true, location: 'off', passUntil: '', autoUpdate: true,
};

export function mapsUrl(settings: Settings): string {
  const place = settings.officePlace?.trim() || defaultSettings.officePlace;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place)}&travelmode=driving`;
}
