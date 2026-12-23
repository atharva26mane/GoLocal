import { describe, expect, it } from 'vitest';
import real from './fixtures/news.json' with { type: 'json' };
import { lineLevel, lineSample, lineText, parseNews, withSample } from './news.ts';
import type { LineInfo, LiveTrain } from './types.ts';
import { seedTimetable } from './seed.ts';
import { addDays } from './time.ts';

const WED = '2026-12-23', THU = '2026-12-24', SAT = '2026-12-26', SUN = '2026-12-27', MON = '2026-12-28';
const ist = (date: string, hm: string) => Date.parse(`${date}T${hm}:00+05:30`);
const bold = (s: string) => [...s].map((c) => {
  const n = c.charCodeAt(0);
  return String.fromCodePoint(n >= 65 && n <= 90 ? n + 0x1d400 - 65 : n >= 97 && n <= 122 ? n + 0x1d41a - 97 : n >= 48 && n <= 57 ? n + 0x1d7ce - 48 : n);
}).join('');
type Art = Record<string, unknown>;
const get = (articles: unknown, date = WED, hm = '12:40') => parseNews(200, JSON.stringify({ source: 'x', articles }), ist(date, hm), date);
const status = (content: unknown, title = 'Mumbai Local Status: 23 Dec, 12:27 PM', date: unknown = WED): Art => ({ id: 's', title, content, date });
const note = (title: string, content: string, date: unknown = WED, more: Art = {}): Art => ({ id: 'n1', title, content, date, megablock: false, ...more });
const count = (a: Art, date: string, hm?: string) => get([a], date, hm).notices.length;

describe('the real answer', () => {
  it('reads the status and no notice', () => {
    expect(parseNews(200, JSON.stringify(real), ist(WED, '12:40'), WED)).toEqual({
      at: ist(WED, '12:27'), harbourUp: 4, harbourDown: 8, thane: null, level: 'ok', notices: [], fetchedAt: ist(WED, '12:40'),
    });
  });
  it('has no notice for him on any day around it', () => {
    for (let i = -3; i < 12; i++) expect(parseNews(200, JSON.stringify(real), ist(addDays(WED, i), '07:05'), addDays(WED, i)).notices).toEqual([]);
  });
  it('takes an object and a bare list too', () => {
    expect(parseNews(200, real, ist(WED, '12:40'), WED).harbourDown).toBe(8);
    expect(parseNews(200, real.articles, ist(WED, '12:40'), WED).harbourDown).toBe(8);
  });
});

describe('age of the status', () => {
  const at = (date: string, hm: string) => get([status('CSMT-PANVEL: 12min late')], date, hm);
  it('is usable for 60 minutes', () => {
    expect(at(WED, '13:27').harbourDown).toBe(12);
    expect(at(WED, '13:28')).toMatchObject({ harbourDown: null, at: 0, level: 'unknown' });
  });
  it('allows a clock that is a bit behind, not one that is wrong', () => {
    expect(at(WED, '12:20').harbourDown).toBe(12);
    expect(at(WED, '11:00').harbourDown).toBeNull();
    expect(at(THU, '12:40').harbourDown).toBeNull();
    expect(at('2025-12-23', '12:40').harbourDown).toBeNull();
    expect(at('2030-01-01', '12:40').harbourDown).toBeNull();
  });
  it('midnight', () => {
    const late = status('CSMT-PANVEL: 12min late', 'Mumbai Local Status: 23 Dec, 11:50 PM');
    const now = ist(THU, '00:10');
    const read = (date: string) => parseNews(200, { articles: [late] }, now, date).harbourDown;
    expect(read(WED)).toBe(12); // the evening trip still belongs to the 23rd
    expect(read(THU)).toBeNull(); // not from today
    expect(get([status('CSMT-PANVEL: 12min late', 'Mumbai Local Status: 24 Dec, 12:05 AM', THU)], THU, '00:10')).toMatchObject({ harbourDown: 12, at: ist(THU, '00:05') });
    expect(get([status('CSMT-PANVEL: 3min late', 'Mumbai Local Status: 1 Jan, 12:05 AM', '2027-01-01')], '2027-01-01', '00:10').harbourDown).toBe(3);
  });
  it.each(['Mumbai Local Status: 23 December, 12.27 pm', 'Mumbai Local Status: 23rd Dec 2026, 12:27 PM', 'MUMBAI LOCAL STATUS 23-12-2026 12:27', bold('Mumbai Local Status: 23 Dec, 12:27 PM'), 'Mumbai Local Live Status: Dec 23, 12:27 p.m.'])('title %s', (t) => {
    expect(get([status('CSMT-PANVEL: 12min late', t)])).toMatchObject({ harbourDown: 12, at: ist(WED, '12:27') });
  });
  it.each(['Mumbai Local Status', 'Mumbai Local Status: 23 Dec', 'Mumbai Local Status: 12:27 PM', 'Mumbai Local Status: 23 Dec, 25:99', 'Mumbai Local Status: 23 Dec, 13:27 PM', 'Mumbai Local Status: 31 Feb, 12:27 PM', 'Status', ''])('unusable title "%s"', (t) => {
    expect(get([status('CSMT-PANVEL: 12min late', t)]).at).toBe(0);
  });
  it('the newest usable one wins, in any order', () => {
    const a = status('CSMT-PANVEL: 5min late', 'Mumbai Local Status: 23 Dec, 11:57 AM'), b = status('CSMT-PANVEL: 25min late');
    expect(get([a, b]).harbourDown).toBe(25);
    expect(get([b, a])).toMatchObject({ harbourDown: 25, level: 'bad' });
  });
  it('an old one with the same day and month', () => {
    expect(get([status('CSMT-PANVEL: 5min late', undefined, '2025-12-23')]).at).toBe(0);
  });
});

describe('lines of the status', () => {
  it.each<[string, number | null, number | null]>([
    ['CSMT-PANVEL: 8min late\nPANVEL-CSMT 4min late', 4, 8],
    ['CSMT-PANVEL: 8min late PANVEL-CSMT 4min late', 4, 8],
    ['CSMT - PANVEL : 8 mins late<br>PANVEL \u2013 CSMT : On time', 0, 8],
    ['csmt-panvel: Running normal\npanvel to csmt: 1 hr 5 min late', 65, 0],
    ['CSMT-PANVEL: Fast 7min, Slow 16min late', null, 16],
    ['CSMT-PANVEL: 10-15 min late', null, 15],
    ['CSMT-PANVEL: 3min early\nPANVEL-CSMT: -2min', 0, 0],
    ['PANVEL-CSMT - 8min late', 8, null],
    ['CSMT-PANVEL: 9999min late\nPANVEL-CSMT: ', null, null],
    ['CSMT-PANVEL: not on time\nPANVEL-CSMT: delayed', null, null],
    ['Harbour line: 11 min late', 11, 11],
    [bold('CSMT-PANVEL: 8min late'), null, 8],
    ['CSMT-KALYAN: 40min late', null, null],
    ['', null, null],
  ])('%s', (text, up, down) => {
    expect(get([status(text)])).toMatchObject({ harbourUp: up, harbourDown: down });
  });
  it('level', () => {
    const level = (t: string) => get([status(t)]).level;
    expect(level('CSMT-PANVEL: 9min late')).toBe('ok');
    expect(level('CSMT-PANVEL: 10min late')).toBe('slow');
    expect(level('PANVEL-CSMT: 19min late')).toBe('slow');
    expect(level('PANVEL-CSMT: 20min late')).toBe('bad');
    expect(level('CSMT-KALYAN: 90min late')).toBe('unknown');
    expect(level('CSMT-PANVEL: services suspended')).toBe('bad');
    expect(level('CSMT-PANVEL: not running')).toBe('bad');
    expect(level('CSMT-KALYAN: suspended\nCSMT-PANVEL: 2min late')).toBe('ok');
    expect(level('CSMT-PANVEL: services resumed after being stopped, 12min late')).toBe('slow');
  });
  it('Thane line and rich text only', () => {
    expect(get([status('THANE-PANVEL: 12min late\nVASHI-THANE: 3min late')])).toMatchObject({ thane: 12, level: 'slow' });
    expect(get([{ ...status(null), richContent: '<b>CSMT-PANVEL</b>: 21min late<br/><i>PANVEL-CSMT</i>: On time' }])).toMatchObject({ harbourDown: 21, harbourUp: 0, level: 'bad' });
  });
});

const SUNDAY = note('Mega Block on Sunday, 27.12.2026', `Central Railway, Mumbai Division will operate mega block on its suburban sections.
Matunga - Mulund Up and Down fast lines from 11.05 am to 3.55 pm
Fast services leaving CSMT will be diverted on the slow line.
Kurla - Vashi Up and Down Harbour lines from 11.10 am to 4.10 pm
Harbour line services between CSMT and Vashi/Belapur/Panvel will remain cancelled during the block.
Special suburban trains will run between CSMT and Kurla.
Trans-Harbour line services will be available between Thane and Vashi/Nerul.`);

describe('notices that matter', () => {
  it('Sunday mega block: only on Saturday and Sunday', () => {
    for (const [d, n] of [['2026-12-20', 0], [WED, 0], ['2026-12-25', 0], [SAT, 1], [SUN, 1], [MON, 0], ['2027-12-27', 0]] as const) expect([d, count(SUNDAY, d)]).toEqual([d, n]);
    const n = get([SUNDAY], SAT).notices[0]!;
    expect(n.id).toBe('n1');
    expect(n.text).toContain('Kurla - Vashi');
    expect(n.text).not.toContain('Matunga');
    expect(get([SUNDAY], SUN).level).toBe('unknown'); // planned work does not say how late trains are
  });
  it.each<[string, Art, string[], string[]]>([
    ['trans-harbour block', note('Trans-harbour block on 24 December', 'Up and Down Trans-harbour lines between Thane and Vashi/Nerul from 11.10 am to 4.10 pm. Services from Thane will not run.'), [WED, THU], ['2026-12-22', '2026-12-25']],
    ['bold letters', note(bold('Mega Block on Harbour Line'), bold('Date: 27.12.2026. Kurla - Vashi from 11.10 am to 4.10 pm')), [SAT, SUN], [WED, MON]],
    ['Panvel-Belapur night block', note('Night Block between Panvel and Belapur', 'On 23/24.12.2026 from 11.30 pm to 4.30 am. The last local for Panvel will run up to Belapur.'), ['2026-12-22', WED], ['2026-12-21', '2026-12-25']],
    ['weekday from the day of the article', note('Sunday mega block', 'Harbour line: Kurla - Vashi, 11.10 to 16.10', '21-12-2026'), [SAT, SUN], [WED, MON, '2026-12-20', '2027-01-03']],
    ['heading, then the hours', note('Mega block this Sunday', 'Main line\nMatunga - Mulund from 11.05 am to 3.55 pm\nHarbour line:\nNo trains from 11.10 am to 4.10 pm'), [SAT, SUN], [WED]],
    ['range', note('Harbour line block', 'Work from 22.12.2026 to 26.12.2026 between Vashi and Nerul. Some locals will be cancelled.'), ['2026-12-21', WED, SAT], ['2026-12-20', SUN]],
    ['days with and', note('Power block on Harbour line', 'Chembur - Vashi, on 24, 25 and 27 Dec from 00.30 to 04.30'), [WED, THU, '2026-12-25', SAT, SUN], [MON, '2026-12-22']],
    ['until', note('Special block at Nerul, Harbour line', 'Every night until 26 December from 1.00 am to 4.00 am', '2026-12-20'), ['2026-12-20', WED, SAT], [SUN]],
    ['new year', note('Mega block on Harbour line on 3 January', 'Kurla - Vashi from 11.10 am to 4.10 pm', '2026-12-30'), ['2027-01-02', '2027-01-03'], ['2026-12-31', '2026-01-03', '2027-01-04']],
    ['month change', note('Harbour night block 31/1.1.2027', 'Vashi - Panvel 00.30 to 04.30'), ['2026-12-30', '2026-12-31'], ['2026-12-28', '2027-01-03']],
    ['today, no date', note('Emergency block on Harbour line', 'Block between Vashi and Mankhurd from 13.10 to 14.10'), [WED], [THU, '2026-12-22']],
    ['tomorrow', note('Block tomorrow', 'Trans harbour line block tomorrow from 11.10 am to 4.10 pm'), [WED, THU], ['2026-12-22', '2026-12-25']],
    ['no block on one, block on the other', note('Sunday 27.12.2026', 'No mega block on Main line, mega block on Harbour line'), [SUN], [WED]],
    ['iso date', note('Mega block 2026-12-27', 'Kurla-Vashi Harbour line 11.10 to 16.10'), [SUN], [WED]],
    ['one station, local block', note('Block at Khandeshwar', 'Local trains will not stop because of a power block at Khandeshwar on 24.12.2026'), [WED, THU], [SAT]],
    ['day, line and hours on their own lines', note('Mega Block', 'Sunday, 27th December 2026\nUp and Down Harbour line: Kurla to Vashi\nTime: 11.10 to 16.10'), [SAT, SUN], [WED, MON]],
    ['HTML', note('<b>Mega&nbsp;Block</b>', '<p>27.12.2026</p><p><b>Harbour</b> line, Kurla &ndash; Vashi, 11.10 am to 4.10 pm</p><script>alert(1)</script>'), [SAT, SUN], [WED]],
  ])('%s', (_n, a, yes, no) => {
    expect(yes.filter((d) => !count(a, d))).toEqual([]);
    expect(no.filter((d) => count(a, d))).toEqual([]);
    for (const d of yes) { const n = get([a], d).notices[0]!; expect(`${n.title}${n.text}`).not.toMatch(/[<>]|alert|&nbsp;/); }
  });
  it('a night block is over in the morning', () => {
    const a = note('Harbour line night block', 'Vashi - Panvel on 22/23.12.2026 from 23.30 to 04.30');
    expect(count(a, WED, '01:00')).toBe(1);
    expect(count(a, WED, '07:05')).toBe(0);
  });
  it('Harbour line block among others with its own day', () => {
    const a = note('Blocks this week', 'Main line on 23.12.2026 from 00.30 am to 4.00 am\nHarbour line on 27.12.2026 from 11.10 am to 4.10 pm');
    expect(count(a, WED)).toBe(0);
    expect(count(a, SUN)).toBe(1);
  });
});

describe('disruptions', () => {
  it.each<[string, Art, boolean]>([
    ['waterlogging', note('Services on Harbour line disrupted due to waterlogging', 'Trains are running 25 min late.'), false],
    ['suspended', note('Rain hits Mumbai locals', 'Harbour line services are suspended between Vashi and Mankhurd.'), true],
    ['trans', note('Trans-Harbour locals stopped after overhead wire snag', ''), true],
    ['people block the tracks', note('Protesters block tracks at Vashi', 'Harbour line services stopped since 8 am.'), true],
    ['still being repaired', note('Signal failure on Harbour line', 'Services will be restored by 11 am.'), false],
  ])('%s', (_n, a, stopped) => {
    const i = get([a]);
    expect(i.notices).toHaveLength(1);
    expect(!!i.stopped).toBe(stopped);
    expect(i.level).toBe(stopped ? 'bad' : 'unknown');
    expect(count(a, THU)).toBe(0);
    expect(count({ ...a, date: undefined }, WED)).toBe(0);
  });
});

describe('near misses', () => {
  const dates = [WED, THU, SAT, SUN];
  it.each<[string, Art]>([
    ['no block on Harbour', note('Mega block on Main line on Sunday 27.12.2026', 'Thane - Kalyan from 11 am to 4 pm. There will be no block on Harbour line.')],
    ['only another way', note('Main line mega block 27.12.2026', 'Harbour line passengers are permitted to travel via Kurla from 10.00 am to 5.00 pm. Trans-Harbour line services will remain available between Thane and Vashi.')],
    ['block called off', note('Harbour line mega block cancelled', 'The mega block on Harbour line on 27.12.2026 has been postponed.')],
    ['the bridge', note('Mumbai Trans Harbour Link closed on 27 December', 'Traffic block on the Trans Harbour Link from 5.00 am to 11.00 am')],
    ['the road', note('Traffic block on 24.12.2026', 'Thane-Belapur Road will be closed from 11.00 pm to 5.00 am. Trains are normal.')],
    ['express trains', note('Power block at Karjat on 24.12.2026', '12123 Deccan Queen Express will be diverted between Panvel and Thane from 1.00 am to 5.00 am, with a halt at Panvel')],
    ['Panvel-Karjat', note('Block between Panvel and Karjat', 'On 24.12.2026 from 11.10 am to 4.10 pm, for passenger trains')],
    ['Uran', note('Port line block 27.12.2026', 'Harbour services between Nerul and Uran will be cancelled'.replace('between Nerul and Uran', 'to Uran'))],
    ['far end', note('Western Railway jumbo block on 27.12.2026', 'Santacruz - Goregaon from 10 am to 3 pm. Harbour line trains to Goregaon will be cancelled.')],
    ['CSMT-Thane main', note('Mega block 27.12.2026', 'CSMT - Thane slow lines from 11.10 am to 4.10 pm')],
    ['quiz', note('Quiz: which line has a mega block on Sunday?', 'Harbour line, Kurla - Vashi, 27.12.2026, 11.10 am to 4.10 pm')],
    ['question', note('What is a mega block?', 'Harbour line services are cancelled on 27.12.2026')],
    ['signalling', note('Harbour line gets new block signalling', 'Automatic block system between Vashi and Panvel, work done on 23.12.2026')],
    ['resumed', note('Harbour line services resumed', 'Trains were stopped at Vashi due to a snag. Services are restored.')],
    ['not affected', note('Rain in Mumbai', 'Harbour line services are not affected.')],
    ['history', note('Rain in Mumbai', 'Last year Harbour line services were suspended for two days.')],
    ['plan without a day', note('Longer trains', 'Harbour line services will be suspended for work in the new year.')],
    ['metro', note('Metro block 27.12.2026', 'Services between Belapur and Kharghar will be stopped on the metro')],
    ['no day', note('Mega block on Harbour line', 'Some services cancelled')],
    ['ticket news', note('AI ticket fraud on Harbour line', 'Services of a checker were stopped')],
    ['times only', note('Harbour line block', 'From 11.10 to 16.10', '2026-12-10')],
    ['complaints', note('Commuters protest', 'Harbour line commuters said trains are always delayed and crowded')],
    ['another line, then buses', note('Mega block 27.12.2026', 'Local trains between Thane and Kalyan suspended 11.00 to 16.00. NMMT will run extra buses from Vashi to Thane.')],
    ['nothing', note('', '')],
  ])('%s', (_n, a) => { for (const d of dates) expect([d, get([a], d).notices, get([a], d).stopped]).toEqual([d, [], undefined]); });
});

describe('odd input', () => {
  it.each<[string, number, unknown]>([
    ['empty', 200, ''], ['html', 200, '<!doctype html><h1>502</h1>'], ['null', 200, 'null'], ['number', 200, '5'], ['no list', 200, '{"articles":{}}'],
    ['undefined', 200, undefined], ['error', 503, JSON.stringify(real)], ['offline', 0, ''], ['refused', 403, JSON.stringify(real)], ['NaN', NaN, JSON.stringify(real)],
    ['cut off', 200, JSON.stringify(real).slice(0, 900)], ['strange articles', 200, { articles: [null, 1, 'x', [], {}, { title: 5, content: {}, date: 7 }, { title: null, content: ['a'] }] }],
  ])('%s', (_n, s, b) => {
    expect(parseNews(s, b, ist(WED, '12:40'), WED)).toEqual({ at: 0, harbourUp: null, harbourDown: null, thane: null, level: 'unknown', notices: [], fetchedAt: ist(WED, '12:40') });
  });
  it('wrong clocks and dates', () => {
    for (const now of [NaN, Infinity, 1e20, -1, 0]) for (const d of ['', 'today', '2026-13-45', WED]) expect(() => parseNews(200, real, now, d)).not.toThrow();
    for (const d of [null, undefined, 'x', '99-99-9999', 20261227, '27-12-2026T10:00']) expect(() => count({ ...SUNDAY, date: d }, SUN)).not.toThrow();
  });
  it('huge text stays fast', () => {
    const evil = ['Harbour line block '.repeat(30000), '-'.repeat(400000), '1/'.repeat(200000), '<'.repeat(300000), 'between panvel '.repeat(30000), ' '.repeat(400000), '27.'.repeat(130000), '&#'.repeat(150000), 'no harbour line '.repeat(25000)];
    const t0 = Date.now();
    for (const e of evil) get([note(e, e), status(e)], SUN);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(get([note('Mega block 27.12.2026', `Harbour line 11.10 am to 4.10 pm. ${'x '.repeat(20000)}`)], SUN).notices[0]!.text.length).toBeLessThan(520);
  });
  it('same notice twice, many notices, no id', () => {
    expect(get([SUNDAY, SUNDAY, { ...SUNDAY, id: 'n2' }], SUN).notices).toHaveLength(1);
    expect(get(Array.from({ length: 50 }, (_, i) => ({ ...SUNDAY, id: i, title: `Mega block ${i + 100} on 27.12.2026` })), SUN).notices.length).toBeLessThanOrEqual(5);
    const id = () => get([{ ...SUNDAY, id: undefined }], SUN).notices[0]!.id;
    expect(id()).toMatch(/^n\w+/);
    expect(id()).toBe(id());
  });
});

describe('Thane line', () => {
  const info: LineInfo = { at: 1, harbourUp: 4, harbourDown: 8, thane: null, level: 'ok', notices: [], fetchedAt: 1 };
  const l = (tripId: string, delayMin?: number, ok = true): LiveTrain => ({ tripId, ok, fetchedAt: 1, ...(delayMin == null ? {} : { delayMin }) });
  it('sample: up to 3 trains on the way, both directions', () => {
    for (const [now, n] of [[425, 3], [483, 3], [1085, 3], [150, 0], [NaN, 0], [Infinity, 0]] as const) {
      const s = lineSample(seedTimetable, WED, now);
      expect([now, s.length]).toEqual([now, n]);
      expect(new Set(s.map((x) => x.tripId)).size).toBe(n);
      const trips = s.map((x) => seedTimetable.trips.find((t) => t.id === x.tripId)!);
      for (const t of trips) { expect(t.line).toBe('trans'); expect(t.stops[0]![1]).toBeLessThanOrEqual(now - 6); expect(t.stops.at(-1)![1]).toBeGreaterThanOrEqual(now + 3); }
      if (n) expect(new Set(trips.map((t) => t.direction)).size).toBe(2);
    }
    expect(lineSample(null as never, WED, 425)).toEqual([]);
    expect(lineSample(seedTimetable, 'x', 425)).toEqual([]);
  });
  it('median of at least 2 reports', () => {
    expect(withSample(info, [l('a', 12)])).toBe(info);
    expect(withSample(info, [l('a', 12), l('b', 30, false), l('c')])).toBe(info);
    expect(withSample(info, null)).toBe(info);
    expect(withSample(info, [null, undefined])).toBe(info);
    expect(withSample(info, [l('a', 12), l('b', 0), l('c', 14)])).toMatchObject({ thane: 12, level: 'slow' });
    expect(withSample(info, { a: l('a', 25), b: l('b', 20), c: undefined })).toMatchObject({ thane: 23, level: 'bad' });
    expect(withSample(info, [l('a', -3), l('b', NaN), l('c', 1)])).toMatchObject({ thane: 1, level: 'ok' });
    expect(info.thane).toBeNull();
  });
  it('text', () => {
    const t = (x: Partial<LineInfo>) => { const i = { ...info, ...x }; return lineText({ ...i, level: lineLevel(i) }); };
    expect(t({})).toBeNull();
    expect(lineText(null)).toBeNull();
    expect(t({ harbourUp: null, harbourDown: null })).toBeNull();
    expect(t({ harbourDown: 12, thane: 2 })).toBe('Harbour line 12 min late, Thane line normal');
    expect(t({ thane: 12 })).toBe('Harbour line 8 min late, Thane line about 12 min late');
    expect(t({ thane: 12, harbourUp: null, harbourDown: null })).toBe('Thane line about 12 min late');
    expect(t({ stopped: true, harbourUp: null, harbourDown: null })).toBe('Trains may not be running on your line');
  });
});
