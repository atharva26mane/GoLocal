/** All stations he can meet, Thane to Panvel with Sanpada and Vashi. His way is coloured, his train stands where it was last seen. */
import { evaluate, fmt, isSure, mapStops, stationName, trackOf, wayName, wayOf, type MapStop, type Option, type StationCode, type Track } from '../../core/index.ts';
import { waysOf } from '../../state/now.ts';
import { ctxOf, prefs, tripOf, useApp, type State } from '../../state/store.ts';
import { lateText, reachOf } from '../text.ts';

type XY = readonly [number, number];
const G: Record<string, XY> = {
  TNA: [40, 30], DIGH: [92, 62], AIRL: [100, 97], RABE: [108, 131], GNSL: [116, 165], KPHN: [124, 199], TAPG: [134, 238], JNJ: [152, 298], SNPD: [104, 290], VSH: [48, 296],
  NEU: [152, 344], SWDV: [168, 384], BEPR: [212, 398], KHAG: [262, 380], MANR: [306, 412], KLMG: [328, 458], PNVL: [340, 500],
};
/** Where the name stands: beside its station, never on the line, on the train or on another name. */
const LB: Record<string, [number, number, 'start' | 'middle' | 'end']> = {
  TNA: [17, -3, 'start'], NEU: [17, 0, 'start'], SNPD: [36, 30, 'end'], VSH: [-44, -19, 'start'], SWDV: [-15, 16, 'end'], BEPR: [-11, 28, 'end'], KHAG: [4, -16, 'middle'], MANR: [-14, 34, 'end'], KLMG: [-17, 14, 'end'], PNVL: [-17, 8, 'end'],
};
const MAIN = ['TNA', 'DIGH', 'AIRL', 'RABE', 'GNSL', 'KPHN', 'TAPG', 'JNJ', 'NEU', 'SWDV', 'BEPR', 'KHAG', 'MANR', 'KLMG', 'PNVL'], SIDE = [['TAPG', 'SNPD', 'VSH'], ['JNJ', 'SNPD']];
const NEXT: Record<string, string[]> = {};
for (const l of [MAIN, ...SIDE]) l.forEach((c, i) => { if (i) { (NEXT[c] ??= []).push(l[i - 1]!); (NEXT[l[i - 1]!] ??= []).push(c); } });
/** The timetable has two codes for Sanpada. */
const on = (c: StationCode): string => (c === 'SNCR' ? 'SNPD' : c);
const line = (l: string[]) => 'M' + l.map((c) => G[c]!.join(' ')).join('L');
/** The stations between two others. There is one shortest way for every train here. */
function between(a: string, b: string): string[] {
  const from: Record<string, string> = { [a]: a }, todo = [a];
  for (let c = todo.shift(); c && c !== b; c = todo.shift()) for (const n of NEXT[c] ?? []) if (!from[n]) { from[n] = c; todo.push(n); }
  if (!from[b]) return [];
  const way = [b];
  while (way[0] !== a) way.unshift(from[way[0]!]!);
  return way;
}
const LEG = ['var(--leg1)', 'var(--leg2)', 'var(--leg3)'];

export function LineMap({ option, stops, train, label }: { option: Option | null; stops: MapStop[]; train: XY | null; label: string }) {
  const at = new Map(stops.map((x) => [on(x.code), x])), legs = option?.legs ?? [], one = legs.length < 2;
  // Bigger stations are drawn last, so no line or small dot lies on them.
  const order = Object.keys(G).sort((a, b) => Number(big(at.get(a))) - Number(big(at.get(b))));
  return (
    <svg className="linemap" viewBox="0 6 358 510" role="img" aria-label={label}>
      <rect width="358" height="520" className="land" />
      <path className="water" d="M0 60Q30 74 40 130T64 262Q70 330 34 344T0 330zM0 344Q60 350 96 372T150 430 250 452 300 520H0z" />
      <path className="hills" d="M212 0h146v336q-40-24-64-4t-62-14-26-92 6-226z" />
      <text x="6" y="182" className="creek">Creek</text>
      <g className="rails">{[MAIN, ...SIDE].map((l) => <path key={l.join()} d={line(l)} />)}</g>
      <g className="way">{legs.map((l, i) => { const p = between(on(l.from), on(l.to)); return p.length > 1 && <path key={l.tripId + l.from} d={line(p)} stroke={one ? LEG[1] : LEG[i] ?? LEG[2]} strokeWidth={i || one ? 7 : 11} />; })}</g>
      {order.map((c) => {
        const x = at.get(c), role = x?.role ?? 'off', b = big(x), [px, py] = G[c]!, [dx, dy, anchor] = LB[c] ?? [17, 5, 'start' as const];
        return (
          <g key={c} className={`st ${role}`} data-code={c}>
            <circle cx={px} cy={py} r={b ? 9 : role === 'off' ? 4.5 : 5.5} strokeWidth={b ? 4 : 3} />
            <text x={px + dx} y={py + dy} textAnchor={anchor} fontSize={b ? 17 : 15}>{stationName(c)}{x?.time != null && <tspan> {fmt(x.time)}</tspan>}</text>
          </g>
        );
      })}
      {train && <g className="mytrain" style={{ transform: `translate(${train[0]}px, ${train[1]}px)` }}><circle r="12" /><path d="M-5-5h10v7h-10zM-3 5l-2 3M3 5l2 3" /></g>}
    </svg>
  );
}
const big = (x: MapStop | undefined) => !!x && (x.role === 'from' || x.role === 'change' || x.role === 'to');

/** Between two stations of the picture, or null when it is still outside of it (a train from CSMT). */
function trainAt(t: Track): XY | null {
  if (t.train == null || (t.starts && t.guess)) return null;
  const a = G[on(t.nodes[Math.floor(t.train)]!.code)], b = G[on(t.nodes[Math.ceil(t.train)]!.code)], f = t.train % 1;
  return a && b ? [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f] : null;
}
/** `sure`: he said that he is in it. Else only the train has moved. */
function trainText(t: Track, delay: number, sure: boolean): string {
  const name = `The ${fmt(t.leg.dep)}`;
  if (t.starts && t.guess) return `${name} starts at ${stationName(t.leg.from)}.`;
  // A name that is not on the picture says enough: the train is still far away.
  const at = t.train ?? t.you, stop = t.nodes[Math.floor(at)]!.name, by = t.guess ? 'by the clock' : lateText(delay);
  return at % 1 ? `${t.together && sure ? 'You have' : `${name} has`} left ${stop}, ${by}.` : `${t.together && sure ? 'You are' : `${name} is`} at ${stop}, ${by}.`;
}

/** The way the map shows: his plan, else the one he usually takes. */
export function wayShown(s: State): Option | null {
  const t = tripOf(s);
  if (t && !t.session.done) return t.option;
  const ways = waysOf(s);
  return (ways.find((w) => w.usual) ?? ways[0])?.option ?? null;
}
export function MapTab() {
  const s = useApp((x) => x), o = wayShown(s), t = tripOf(s), c = ctxOf(s);
  if (!o) return <><h2 className="m-head">Your line</h2><LineMap option={null} stops={[]} train={null} label="Map of your line" /><p className="m-note">No trip now, so no way is marked.</p></>;
  const mine = t?.option === o && !t.session.done, ev = mine ? t.ev : evaluate(o, s.live, s.tt, s.date, s.now, prefs(s));
  const track = mine ? trackOf({ session: t.session, option: o, ev, tt: s.tt, live: s.live, now: s.now, stage: t.stage }) : null;
  const head = `${wayName(wayOf(o), o)}, ${fmt(o.legs[0]!.dep)}, ${o.dir === 'office' ? 'at office' : 'home'} ${fmt(mine ? ev.reachPlace : reachOf(o))}`;
  return (
    <>
      <h2 className="m-head num">{head}</h2>
      <LineMap option={o} stops={mapStops(o, ev, c)} train={track && trainAt(track)} label={`Map. ${head}. Every station with its time.`} />
      {track && <p className="m-note num">{trainText(track, ev.legs[o.legs.indexOf(track.leg)]?.delay ?? 0, isSure(t!.session, track.leg.tripId))}</p>}
    </>
  );
}
