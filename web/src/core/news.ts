/** The news of the site: how late the lines are, and notices about his line (feature 3). Better to miss a weak one than to nag. */
import type { LineInfo, LiveMap, LiveTrain, Timetable } from './types.ts';
import { runsOf } from './runs.ts';
import { mayNotRun } from './rules.ts';
import { addDays, daysBetween, weekday } from './time.ts';

const SLOW = 10, BAD = 20;
/** fewer minutes than this is a normal day */
const NORMAL = 5;
const MAX_LATE = 300;
const MAX_AGE_MS = 60 * 60000, AHEAD_MS = 10 * 60000;
const MAX_BODY = 4_000_000, MAX_ARTICLES = 300, MAX_TEXT = 20000, MAX_CLAUSES = 400, MAX_NOTICES = 5;

type Json = Record<string, unknown>;
const isObj = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);

/* ---------- text ---------- */

const ENTITY: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '-', mdash: '-', rsquo: "'", lsquo: "'" };

/** Plain text: bold Unicode letters become normal ones, HTML goes, one line per line. */
function plain(x: unknown): string {
  if (typeof x !== 'string') return '';
  return x.slice(0, MAX_TEXT).normalize('NFKC')
    .replace(/&(?:#(\d{1,6})|#x([0-9a-f]{1,5})|([a-z]{2,6}));/gi, (all, dec, hex, name) => {
      if (name) return ENTITY[name.toLowerCase()] ?? all;
      const n = dec ? Number(dec) : parseInt(hex, 16);
      return n > 31 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
    })
    .replace(/<(script|style)\b[^<>]{0,300}>[^<]{0,5000}<\/\1>/gi, ' ')
    .replace(/<(?:br|\/p|\/div|\/li|\/h\d|\/tr)\b[^<>]{0,300}>/gi, '\n').replace(/<\/?[a-z][^<>]{0,1000}>/gi, ' ')
    .replace(/[\u200B-\u200F\u2060\uFEFF\u00AD]/g, '').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u2018\u2019]/g, "'")
    .replace(/\b([ap])\.\s?m\b\.?/gi, '$1m')
    .replace(/[^\S\n]+/g, ' ').replace(/ ?\n[ \n]*/g, '\n').trim();
}

/* ---------- days named in a text ---------- */

const MON = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthOf = (s: string) => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1;
const WEEK = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const ORD = '(?:st|nd|rd|th)?';
const LIST = `((?:\\d{1,2}${ORD} ?(?:/|&|,|and|-|to) ?){0,9})`;
const NUMERIC = new RegExp(`(?<![\\d.:/-])${LIST}(\\d{1,2})([./-])(\\d{1,2})\\3(20\\d\\d|\\d\\d)(?![\\d:]|\\.\\d)`, 'gi');
const ISO = /(?<!\d)(20\d\d)-(\d\d)-(\d\d)(?!\d)/g;
const DAY_MONTH = new RegExp(`(?<![\\d.:])${LIST}(\\d{1,2})${ORD}(?: of)?[ -]?(${MON})\\b[.,]?(?:[ -]?(20\\d\\d))?`, 'gi');
const MONTH_DAY = new RegExp(`\\b(${MON})\\b\\.? (\\d{1,2})${ORD}(?![\\d.:])(?: ?(/|&|,|and|-|to) ?(\\d{1,2})${ORD}(?![\\d.:]))?(?:,? (20\\d\\d))?`, 'gi');

function make(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 ? t.toISOString().slice(0, 10) : null;
}
/** the year is often left out: the nearest one */
function near(m: number, d: number, ref: string): string | null {
  const y = Number(ref.slice(0, 4));
  let best: string | null = null;
  for (const c of [make(y - 1, m, d), make(y, m, d), make(y + 1, m, d)]) {
    if (c && (!best || Math.abs(daysBetween(ref, c)) < Math.abs(daysBetween(ref, best)))) best = c;
  }
  return best;
}
type Span = [from: string, to: string];
interface Found { at: number; end: number; spans: Span[]; first: string; last: string }

/** "23/24", "25, 26 and 27", "25-27" in front of the last day. A bigger number belongs to the month before. */
function spansOf(list: string, last: string): Span[] {
  const items = [...list.matchAll(/(\d{1,2})[a-z]{0,2} ?(\/|&|,|and|-|to)/gi)];
  const spans: Span[] = [];
  let toRange: string | null = null;
  for (const [, n, sep] of items) {
    const day = Number(n), base = day > Number(last.slice(8)) ? addDays(`${last.slice(0, 7)}-01`, -1) : last;
    const d = make(Number(base.slice(0, 4)), Number(base.slice(5, 7)), day);
    if (!d) continue;
    spans.push([toRange ?? d, d]);
    toRange = sep === '-' || sep!.toLowerCase() === 'to' ? d : null;
  }
  spans.push([toRange ?? last, last]);
  return spans;
}

/** Days this text is about. Weekday names and "tomorrow" count from the day of the article. */
function daysIn(text: string, article: string | null, ref: string): Span[] {
  const found: Found[] = [];
  const add = (m: RegExpMatchArray, list: string, last: string | null) => {
    if (!last) return;
    const spans = spansOf(list, last), at = m.index!, end = at + m[0].length;
    if (!found.some((f) => at < f.end && end > f.at)) found.push({ at, end, spans, first: spans[0]![0], last });
  };
  const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
  const base = article ?? ref;
  for (const m of text.matchAll(ISO)) add(m, '', make(Number(m[1]), Number(m[2]), Number(m[3])));
  for (const m of text.matchAll(NUMERIC)) add(m, m[1]!, make(year(m[5]!), Number(m[4]), Number(m[2])));
  for (const m of text.matchAll(DAY_MONTH)) add(m, m[1]!, m[4] ? make(Number(m[4]), monthOf(m[3]!), Number(m[2])) : near(monthOf(m[3]!), Number(m[2]), base));
  for (const m of text.matchAll(MONTH_DAY)) {
    if (/^may$/i.test(m[1]!) && !m[5]) continue; // "may 2 trains ..."
    const mon = monthOf(m[1]!), on = (d: string) => (m[5] ? make(Number(m[5]), mon, Number(d)) : near(mon, Number(d), base));
    if (m[4]) add(m, `${m[2]}${m[3]}`, on(m[4])); else add(m, '', on(m[2]!));
  }
  if (found.length) {
    found.sort((a, b) => a.at - b.at);
    const out: Span[] = found.flatMap((f) => f.spans);
    found.forEach((f, i) => {
      const before = found[i - 1], gap = text.slice(before?.end ?? Math.max(0, f.at - 12), f.at);
      if (before && /^[\s,]*(?:\([a-z ]{0,12}\))?\s*(?:to|till|until|up ?to|through|-)\s*(?:[a-z]+day,?)?\s*$/i.test(gap) && before.last <= f.last) out.push([before.last, f.last]);
      else if (/\b(?:till|until|up ?to)\s*$/i.test(gap)) out.push([base < f.first ? base : f.first, f.first]);
    });
    return out;
  }
  if (!article) return [];
  const t = text.replace(/\bsundays?(?: |-)(?:time ?table|schedule)/gi, ''), out: Span[] = [];
  const one = (d: string) => { out.push([d, d]); };
  if (/\b(?:today|tonight)\b/i.test(t)) one(article);
  if (/\btomorrow\b/i.test(t)) one(addDays(article, 1));
  WEEK.forEach((w, i) => { if (new RegExp(`\\b${w}s?\\b`, 'i').test(t)) one(addDays(article, (i - weekday(article) + 7) % 7)); });
  return out;
}

/* ---------- status article ---------- */

const IST = 330 * 60000;
const istDate = (ms: number) => new Date(ms + IST).toISOString().slice(0, 10);

function articleDate(x: unknown): string | null {
  const s = typeof x === 'string' ? x.trim() : '';
  const a = /^(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/.exec(s), b = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?!\d)/.exec(s);
  return a ? make(Number(a[1]), Number(a[2]), Number(a[3])) : b ? make(Number(b[3]), Number(b[2]), Number(b[1])) : null;
}

/** "Mumbai Local Status: 23 Dec, 12:27 PM" -> real time of that moment, null when it is no status title or not from today */
function statusTime(title: string, article: string | null, nowMs: number, date: string): number | null {
  if (!/\blocals?\b.{0,20}\bstatus\b/i.test(title)) return null;
  const t = /(\d{1,2})[:.](\d{2})\s*([ap]m)?/i.exec(title);
  const today = istDate(nowMs), days = daysIn(title, article, today);
  if (!t || days.length !== 1) return null;
  const day = days[0]![1];
  if ((day !== date && day !== today) || (article && Math.abs(daysBetween(article, day)) > 1)) return null;
  let h = Number(t[1]);
  const m = Number(t[2]), half = t[3]?.toLowerCase();
  if (m > 59 || h > 23 || (half && (h < 1 || h > 12))) return null;
  if (half) h = (h % 12) + (half === 'pm' ? 12 : 0);
  return Date.parse(`${day}T00:00:00Z`) + (h * 60 + m) * 60000 - IST;
}

const STOPPED = /\b(?:stopped|suspended|cancell?ed|halted|not (?:running|operating|available)|no (?:trains?|services?|locals?)|standstill|closed|shut)\b/i;
const RESUMED = /\b(?:resum\w+|restored|normali[sz]ed|cleared|back (?:to normal|on track))\b/i;

/** "Fast 7min, Slow 16min late" -> 16: only slow trains go on his lines. null = the text says nothing */
function lateness(text: string): number | null {
  const slow = /\bslow\b(.*)$/i.exec(text)?.[1], t = slow && /\d|time|normal/i.test(slow) ? slow : text;
  let max: number | null = null;
  for (const m of t.matchAll(/(-(?=\d))?(?:(\d{1,2}) ?(?:h|hrs?|hours?)\b ?(?:and )?)?(?:(\d{1,4}) ?(?:m|mins?|minutes?)\b)?/gi)) {
    if (m[2] == null && m[3] == null) continue;
    const rest = t.slice(m.index + m[0].length);
    const early = (m[1] && !/\d$/.test(t.slice(0, m.index)) && !/^\s*late/i.test(rest)) || /^\s*(?:early|before)\b/i.test(rest);
    const n = early ? 0 : Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
    if (n <= MAX_LATE) max = Math.max(max ?? 0, n);
  }
  if (max != null) return max;
  if (/\bnot\b|\babnormal/i.test(t)) return null;
  return /\bon[ -]?time\b|\bnormal(?:ly)?\b|\bright time\b|\bno delays?\b|\bregular\b|\bas per (?:schedule|time ?table)\b/i.test(t) ? 0 : null;
}

const PLACE = 'csmt|cstm|cst|panvel|thane|vashi|nerul|belapur|kalyan|chg|ccg|churchgate|virar|goregaon|andheri|bandra|kurla|wadala|vadala|karjat|kasara|khopoli|uran|borivali|dahanu|dadar';
const ROUTE = new RegExp(`\\b(${PLACE})\\b ?(?:-+>?|>|\\u2192|/|to) ?\\b(${PLACE})\\b|\\b(trans[ -]?harbou?r|harbou?r)(?: line)?\\b`, 'gi');
type Lines = Pick<LineInfo, 'harbourUp' | 'harbourDown' | 'thane'> & { stopped: boolean };

function readLines(text: string): Lines {
  const out: Lines = { harbourUp: null, harbourDown: null, thane: null, stopped: false };
  for (const line of text.split(/[\n|;]/)) {
    const hits = [...line.matchAll(ROUTE)];
    hits.forEach((m, i) => {
      const value = line.slice(m.index + m[0].length, hits[i + 1]?.index ?? line.length);
      const a = m[1]?.toLowerCase(), b = m[2]?.toLowerCase(), name = m[3]?.toLowerCase();
      const csmt = (x?: string) => !!x && /^cs/.test(x), navi = (x?: string) => !!x && /^(?:panvel|vashi|nerul|belapur)$/.test(x);
      const keys: ('harbourUp' | 'harbourDown' | 'thane')[] = name ? (name.startsWith('t') ? ['thane'] : ['harbourUp', 'harbourDown'])
        : csmt(a) && b === 'panvel' ? ['harbourDown'] : a === 'panvel' && csmt(b) ? ['harbourUp']
          : (a === 'thane' && navi(b)) || (navi(a) && b === 'thane') ? ['thane'] : [];
      if (!keys.length) return;
      if (STOPPED.test(value) && !RESUMED.test(value)) out.stopped = true;
      const n = lateness(value);
      if (n != null) for (const k of keys) out[k] = Math.max(out[k] ?? 0, n);
    });
  }
  return out;
}

/* ---------- notices ---------- */

/** harbour as a railway, not the bridge "Trans Harbour Link" or the harbour police */
const HARBOUR = /\bharbou?r\b(?! (?:link|sea|police|bridge|view|authority|road|front)\b)/i;
/** stations only on his lines */
const OWN = 'panvel|khandeshwar|mansarovar|kharghar|(?:cbd )?belapur|seawoods?(?: darave)?|nerul|juinagar|sanpada|vashi|mankhurd|govandi|chembur|wadala(?: road)?|vadala(?: road)?|turbhe|kopar ?khairane|ghansoli|rabale|airoli|digha(?: gaon)?';
const ANY = `${OWN}|csmt|kurla|thane`;
const PAIR = new RegExp(`\\b(${ANY})\\b(?: stations?)?(?: ?- ?| to )(${ANY})\\b(?![ -]?(?:road|highway|expressway|link))|\\bbetween (${ANY})(?: stations?)? and (${ANY})\\b(?![ -]?(?:road|highway|expressway|link))`, 'gi');
const OWN_ONLY = new RegExp(`^(?:${OWN})$`, 'i'), AT_OWN = new RegExp(`\\b(?:at|in|near) (?:${OWN})\\b`, 'i');
const NAVI = /\b(?:panvel|vashi|kurla|thane|belapur|mankhurd|chembur|wadala|vadala|csmt|trans[ -]?harbou?r)\b/i;

const BLOCK = /\b(?:mega|jumbo|night|power|traffic|special|maintenance)[ -]?blocks?\b|\bblocks?\b(?! ?(?:signal\w*|system|sections? working|hut|the|tracks?|trains?|rail\w*|roads?|harbou?r|traffic|services?|locals?)\b)/i;
const CLOCK = String.raw`\d{1,2}(?:[:.]\d{2})? ?(?:am|pm|hrs?|hours)?`;
const HOURS = new RegExp(`\\b\\d{1,2}[:.]\\d{2} ?(?:am|pm|hrs?|hours)? ?(?:to|till|until|-|and) ?${CLOCK}\\b`, 'i');
const EFFECT = /\b(?:disrupted|disruptions?|suspended|stopped|halted|cancell?ed|delayed|affected|held up|crippled|paraly[sz]ed|standstill|waterlogg(?:ed|ing)|derail\w*|snag|(?:running|run) (?:very |about )?(?:\d+[ -]*(?:\d+ )?(?:min\w*|hours?) )?(?:late|behind)|(?:not|won't) (?:be )?(?:run|running|operate|available)|no (?:local |suburban |train |harbour |trans[ -]?harbour |line )*(?:trains?|services?|locals?)|(?:signal|technical|wire|ohe|track|rail|power|points?) (?:failure|fault|fracture|problem|glitch))\b/i;
const HALT = /\b(?:suspended|stopped|halted|cancell?ed|standstill|not (?:be )?running|not running)\b/i;
/** says that his line is fine, or only offers it as another way */
const FINE = /\bno (?:\w+ ){0,3}?blocks?\b|\bwithout (?:any )?(?:mega )?blocks?\b|\bnot (?:be )?(?:\w+ )?(?:affected|disrupted|cancelled|suspended)\b|\bunaffected\b|\b(?:run|running|operate|remain|continue) (?:as )?(?:normal(?:ly)?|usual|on time)\b|\bas per (?:normal|usual|regular|the regular|schedule|sunday)\b|\b(?:remain|be|are) available\b|\b(?:permitted|allowed) to travel\b|\bcan (?:travel|use|take)\b|\bblocks? .{0,60}\b(?:cancell?ed|postponed|called off|deferred|withdrawn)\b|\b(?:cancels?|postpones?|defers?|calls off) .{0,60}\bblocks?\b/i;
const LONG_DISTANCE = /\b(?:express|exp|mail|diverted|diversion|divert|long[ -]distance|outstation|superfast|rajdhani|vande bharat|halts?|goods|freight)\b/i;
const NOT_RAIL = /\b(?:metro|bus|buses|flights?|airport|ferry|water supply|road|highway)\b/i;
const RAIL = /\b(?:locals?|trains?|railway|suburban|services?|lines?|mega)\b/i;
const FAR_END = /\b(?:andheri|goregaon|bandra|churchgate|borivali|virar|mahim|santacruz)\b/i;
const STORY = /\b(?:quiz|puzzle|riddle|guess|trivia|fraud|fake|ai[ -]generated|clash|fight|brawl|arrest\w*|murder\w*|robbery|robbed|thief|theft|stolen|molest\w*|assault\w*|viral|video|history|explained|explainer|opinion|recruit\w*|inaugurat\w*|anniversary|revenue)\b/i;
const QUESTION = /^(?:what|why|how|who|which|when|where|can|do|did|does|is|are)\b|\?\s*$/i;
const PAST = /\b(?:last (?:week|month|year|night|sunday|monsoon)|yesterday|ago|earlier this|in (?:19|20)\d\d|every monsoon|survey|demand(?:s|ed)?|proposal|proposed|plans? to|was|were being|always|often|daily|every day)\b/i;
const PLANNED = /\b(?:will|would|to be|shall|may)\b/i;
const NOT_YET = /\b(?:yet to|not yet|will be|to be|until|till|efforts?|trying)\b/i;

/** sentences and halves of sentences, so "no block on the Main line, but ..." is judged part by part */
function clauses(text: string): string[] {
  return text.split(/\n|[;•*]|(?<=[a-z\d)])[.!?](?=\s|$)|,?\s(?=(?:but|however|whereas|while)\b)|,\s(?=(?:no|mega|jumbo|night) )/i)
    .map((s) => s.trim().slice(0, 700)).filter((s) => /[a-z\d]/i.test(s)).slice(0, MAX_CLAUSES);
}

function hasPair(c: string): boolean {
  for (const m of c.matchAll(PAIR)) if ([m[1] ?? m[3]!, m[2] ?? m[4]!].some((s) => OWN_ONLY.test(s))) return true;
  return false;
}

/** This part names his line as a railway line. */
function hisLine(c: string): boolean {
  if (LONG_DISTANCE.test(c)) return false;
  if (HARBOUR.test(c)) return !((FAR_END.test(c) || /\buran\b|\bport line\b/i.test(c)) && !NAVI.test(c));
  return hasPair(c) && !NOT_RAIL.test(c) && !/\bmain line\b/i.test(c);
}

/** What this article says about his line today or tomorrow. null = nothing. */
function judgeNotice(title: string, content: string, article: string | null, megablock: boolean, date: string, nowMin: number): { parts: string[]; stopped: boolean } | null {
  if (STORY.test(title) || QUESTION.test(title)) return null;
  if (/\bwestern (?:railway|line)\b/i.test(title) && !HARBOUR.test(title)) return null;
  const all = [...clauses(title), ...clauses(content)], next = addDays(date, 1);
  const spans = all.map((c) => daysIn(c, article, date));
  /** days for one part: its own, else the nearest ones above it (a heading, the title) */
  const above = (i: number): Span[] => {
    for (let k = i; k >= 0; k--) if (spans[k]!.length && (k === i || !/\b(?:press|issued|dated|release)\b|^mumbai\b/i.test(all[k]!))) return spans[k]!;
    return [];
  };
  const onDay = (list: Span[], c: string, days: string[]) => list.some(([a, b]) => days.some((d) => a <= d && d <= b
    // the night of 22/23 is over on the morning of the 23rd
    && !(d === date && d === b && nowMin >= 360 && /\bnight|\bmidnight/i.test(`${title} ${c}`) && list.some(([x]) => x === addDays(b, -1)) && !list.some(([, y]) => y > b))));

  const parts = new Set<string>();
  if (megablock || all.some((c) => BLOCK.test(c) && !FINE.test(c))) {
    let heading = false;
    all.forEach((c, i) => {
      const his = hisLine(c), effect = BLOCK.test(c) || HOURS.test(c) || EFFECT.test(c);
      if (his && !effect && !FINE.test(c) && c.split(' ').length <= 12) { heading = true; return; } // "Harbour line:"
      if (!his && /\b(?:main|western|central|port|uran|fast|express)\b.*\b(?:lines?|railway|trains?|section)\b/i.test(c)) heading = false;
      const station = AT_OWN.test(c) && BLOCK.test(c) && /\b(?:locals?|suburban)\b/i.test(c) && !NOT_RAIL.test(c) && !LONG_DISTANCE.test(c) && !/\bvia\b/i.test(c);
      if (!(his || station || (heading && !LONG_DISTANCE.test(c))) || !effect || FINE.test(c)) return;
      if (!HARBOUR.test(c) && !RAIL.test(`${title} ${content.slice(0, 2000)}`)) return;
      let when = above(i);
      if (!when.length) when = spans.slice(i + 1).find((s) => s.length) ?? [];
      // no day anywhere: only a real notice of today
      if (when.length ? onDay(when, c, [date, next]) : article === date && (megablock || HOURS.test(c))) parts.add(c);
    });
    return parts.size ? { parts: [...parts], stopped: false } : null;
  }

  if (all.some((c) => RESUMED.test(c) && !NOT_YET.test(c))) return null;
  let stopped = false;
  all.forEach((c, i) => {
    if (!hisLine(c) || !EFFECT.test(c) || FINE.test(c) || PAST.test(c) || PLANNED.test(c)) return;
    const when = above(i);
    if (when.length ? !onDay(when, c, [date]) : article !== date) return;
    if (article && Math.abs(daysBetween(article, date)) > 1) return;
    parts.add(c);
    if (HALT.test(c)) stopped = true;
  });
  return parts.size ? { parts: [...parts], stopped } : null;
}

const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, '')} ...`);

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `n${h.toString(36)}`;
}

/* ---------- public ---------- */

/** ok: normal, slow: 10 min or more, bad: 20 min or more or not running, unknown: nobody says anything */
export function lineLevel(info: Pick<LineInfo, 'harbourUp' | 'harbourDown' | 'thane' | 'stopped'>): LineInfo['level'] {
  const known = [info.harbourUp, info.harbourDown, info.thane].filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  if (info.stopped) return 'bad';
  if (!known.length) return 'unknown';
  const max = Math.max(...known);
  return max >= BAD ? 'bad' : max >= SLOW ? 'slow' : 'ok';
}

/** The answer of /api/news. Never throws: without a usable answer the level is 'unknown'. date = today, 'YYYY-MM-DD'. */
export function parseNews(status: number, body: unknown, nowMs: number, date: string): LineInfo {
  const info: LineInfo = { at: 0, harbourUp: null, harbourDown: null, thane: null, level: 'unknown', notices: [], fetchedAt: nowMs };
  if (!(status >= 200 && status <= 299) || !Number.isFinite(nowMs) || Math.abs(nowMs) > 8e15 || !articleDate(date)) return info;
  let json: unknown = body;
  if (typeof body === 'string') {
    if (body.length > MAX_BODY) return info;
    try { json = JSON.parse(body); } catch { return info; }
  }
  const list = isObj(json) ? json.articles : json;
  if (!Array.isArray(list)) return info;

  const nowMin = Math.floor(((nowMs + IST) % 86400000) / 60000), titles = new Set<string>();
  let stopped = false;
  for (const a of list.slice(0, MAX_ARTICLES)) {
    if (!isObj(a)) continue;
    try {
      const title = plain(a.title).replace(/\n/g, ' '), content = plain(a.content) || plain(a.richContent), day = articleDate(a.date);
      if (/\blocals?\b.{0,20}\bstatus\b/i.test(title)) {
        const at = statusTime(title, day, nowMs, date);
        if (at == null || nowMs - at > MAX_AGE_MS || at - nowMs > AHEAD_MS || at <= info.at) continue;
        const { stopped: s, ...lines } = readLines(content);
        Object.assign(info, lines, { at });
        stopped = s;
        continue;
      }
      if (info.notices.length >= MAX_NOTICES || !(title || content)) continue;
      const hit = judgeNotice(title, content, day, a.megablock === true, date, nowMin);
      const id = typeof a.id === 'string' && a.id ? a.id : typeof a.id === 'number' ? String(a.id) : hash(title + content);
      if (!hit) continue;
      if (hit.stopped) info.stopped = true;
      const name = cut(title || hit.parts[0]!, 140), key = name.toLowerCase();
      if (titles.has(key) || info.notices.some((n) => n.id === id)) continue;
      titles.add(key);
      const parts = hit.parts.filter((p) => !title.includes(p));
      info.notices.push({ id, title: name, text: content.length <= 500 ? content : cut((parts.length ? parts : [content]).join('\n'), 500) });
    } catch { /* one strange article must not hide the others */ }
  }
  if (stopped) info.stopped = true;
  info.level = lineLevel(info);
  return info;
}

/** Up to 3 trains on the Thane line that are well under way now, both directions: they tell how late that line is. */
export function lineSample(tt: Timetable, date: string, now: number): { tripId: string; line: string }[] {
  if (!Number.isFinite(now) || !articleDate(date) || !Array.isArray(tt?.trips)) return [];
  const list = runsOf(tt, date).filter((r) => r.trip.line === 'trans' && !mayNotRun(r.trip))
    .map((r) => ({ r, gone: now - r.stops[0]!.dep, left: r.stops[r.stops.length - 1]!.arr - now }))
    .filter((x) => x.gone >= 6 && x.left >= 3)
    .sort((a, b) => Math.min(b.gone, b.left) - Math.min(a.gone, a.left) || (a.r.trip.id < b.r.trip.id ? -1 : 1));
  const first = list[0], other = list.find((x) => x.r.trip.direction !== first?.r.trip.direction);
  const pick = [first, other, ...list].filter((x) => !!x);
  return [...new Set(pick.map((x) => x.r.trip.id))].slice(0, 3).map((tripId) => ({ tripId, line: 'trans' }));
}

/** Adds the Thane line, from the answers for the trains of lineSample (only those). Needs 2 reports. */
export function withSample(info: LineInfo, live: LiveMap | readonly (LiveTrain | undefined | null)[] | null | undefined): LineInfo {
  const late = Object.values(live ?? {}).filter((l): l is LiveTrain => !!l && l.ok === true && Number.isFinite(l.delayMin))
    .map((l) => Math.min(MAX_LATE, Math.max(0, Math.round(l.delayMin!)))).sort((a, b) => a - b);
  if (late.length < 2) return info;
  const mid = late.length >> 1, thane = late.length % 2 ? late[mid]! : Math.round((late[mid - 1]! + late[mid]!) / 2);
  const out = { ...info, thane };
  return { ...out, level: lineLevel(out) };
}

/** "Harbour line 12 min late, Thane line normal". null when there is nothing worth saying. */
export function lineText(info: LineInfo | null | undefined): string | null {
  if (!info || (info.level !== 'slow' && info.level !== 'bad')) return null;
  const harbour = [info.harbourUp, info.harbourDown].filter((x): x is number => x != null), out: string[] = [];
  if (info.stopped) out.push('Trains may not be running on your line');
  const say = (name: string, n: number, about = '') => out.push(`${name} line ${n < NORMAL ? 'normal' : `${about}${n} min late`}`);
  if (harbour.length) say('Harbour', Math.max(...harbour));
  if (info.thane != null) say('Thane', info.thane, 'about ');
  return out.join(', ') || null;
}
