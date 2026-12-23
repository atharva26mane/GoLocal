import type { StationCode } from './types.ts';

/** code -> [name, texts the live feed may use (letters only)] */
const STATIONS: Record<string, [string, ...string[]]> = {
  PNVL: ['Panvel', 'PANVEL'],
  KLMG: ['Khandeshwar', 'KHANDESHWAR', 'KHANDESHVAR'],
  MANR: ['Mansarovar', 'MANSAROVAR', 'MANSROVAR'],
  KHAG: ['Kharghar', 'KHARGHAR', 'KHARGAR'],
  BEPR: ['Belapur', 'CBDBELAPUR', 'BELAPUR'],
  SWDV: ['Seawoods', 'SEAWOOD', 'DARAVE'],
  NEU: ['Nerul', 'NERUL'],
  JNJ: ['Juinagar', 'JUINAGAR'],
  TAPG: ['Turbhe', 'TURBHE'],
  KPHN: ['Koparkhairane', 'KOPARKHAIR', 'KOPERKHAIR', 'KOPARKHER'],
  GNSL: ['Ghansoli', 'GHANSOLI', 'GANSOLI'],
  RABE: ['Rabale', 'RABALE', 'RABADE'],
  AIRL: ['Airoli', 'AIROLI'],
  DIGH: ['Digha Gaon', 'DIGHAGAON', 'DIGHEGAON', 'DIGHA', 'DIGHE'],
  TNA: ['Thane', 'THANE', 'THANA'],
  SNCR: ['Sanpada', 'SANPADA'],
  VSH: ['Vashi', 'VASHI'],
  MNKD: ['Mankhurd', 'MANKHURD'],
  GV: ['Govandi', 'GOVANDI'],
  CMBR: ['Chembur', 'CHEMBUR'],
  TKNG: ['Tilak Nagar', 'TILAKNAGAR'],
  CLA: ['Kurla', 'KURLA'],
  CHF: ['Chunabhatti', 'CHUNABHATTI', 'CHUNNABHATTI'],
  GTBN: ['GTB Nagar', 'GTBNAGAR', 'GURUTEGBAHADUR'],
  VDLR: ['Wadala Road', 'WADALA', 'VADALA'],
  SVE: ['Sewri', 'SEWRI', 'SEWREE'],
  CTGN: ['Cotton Green', 'COTTONGREEN'],
  RRD: ['Reay Road', 'REAYROAD', 'REYROAD'],
  DKRD: ['Dockyard Road', 'DOCKYARD'],
  SNRD: ['Sandhurst Road', 'SANDHURST'],
  MSD: ['Masjid', 'MASJID'],
  CSMT: ['CSMT', 'CSMT', 'CHHATRAPATISHIVAJI'],
  KCE: ["King's Circle", 'KINGSCIRCLE', 'KINGCIRCLE'],
  MM: ['Mahim', 'MAHIM'],
  BA: ['Bandra', 'BANDRA'],
  ADH: ['Andheri', 'ANDHERI'],
  GMN: ['Goregaon', 'GOREGAON'],
  RMAR: ['Ram Mandir', 'RAMMANDIR'],
  JOS: ['Jogeshwari', 'JOGESHWARI'],
  VLP: ['Vile Parle', 'VILEPARLE'],
  STC: ['Santacruz', 'SANTACRUZ'],
  KHAR: ['Khar Road', 'KHARROAD'],
};
/** other codes seen for the same station */
const ALIAS: Record<string, string> = { SNPD: 'SNCR', TUH: 'TAPG', CSTM: 'CSMT', THN: 'TNA', WDL: 'VDLR' };

export function stationName(code: StationCode): string {
  return (STATIONS[code] ?? STATIONS[ALIAS[code] ?? ''])?.[0] ?? code;
}

export const sameStation = (a: StationCode, b: StationCode): boolean => a === b || stationName(a) === stationName(b);

/** "KHARGHAR - BELPADA" -> KHAG. With several names in the text the first one wins. */
export function matchStation(liveText: string | null | undefined): StationCode | null {
  if (typeof liveText !== 'string') return null;
  const code = liveText.trim();
  if (STATIONS[code]) return code;
  const t = liveText.toUpperCase().replace(/[^A-Z]/g, '');
  let best: StationCode | null = null, at = Infinity;
  for (const [c, [, ...keys]] of Object.entries(STATIONS)) for (const k of keys) {
    const i = t.indexOf(k);
    if (i >= 0 && i < at) { at = i; best = c; }
  }
  return best;
}
