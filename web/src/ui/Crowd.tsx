/** "Which train has a seat?" and his crowd record. Only what his own trips say. */
import '../styles/more.css';
import { bestMorning, crowdGrid, eveningOptions, fmt, forecast, lessons, MIN_TRIPS, morningOptions, stationName, usualPlan, type Forecast, type Option } from '../core/index.ts';
import { goBack } from '../state/actions.ts';
import { ctxOf, useApp, type State } from '../state/store.ts';
import { cx, Title } from './kit.tsx';
import { CROWD, crowdName } from './parts.tsx';
import { dirNow, queryOf, StandFacts, trainOf } from './more/Facts.tsx';
import { mainLeg, placeName, reachOf, seatTag } from './text.ts';

/** The next trains he would take: to office before noon, home after it. */
function nextWays(s: State): Option[] {
  const c = ctxOf(s), home = s.session && !s.session.done ? s.session.dir === 'home' : s.now >= 720;
  let list: (Option | null)[];
  if (home) { const r = eveningOptions({ ...c, leftAt: s.now }); list = [r.seat, r.direct, ...r.more]; }
  else {
    const at = s.now + c.settings.homeWalkMin, ways = morningOptions({ ...c, from: 'KLMG', at }), usual = usualPlan(c);
    list = [usual && usual.legs[0]!.dep >= s.now ? usual : bestMorning(ways, c.settings), ...ways];
  }
  const seen = new Set<string>();
  return list.filter((o): o is Option => !!o && !seen.has(mainLeg(o).tripId) && !!seen.add(mainLeg(o).tripId)).slice(0, 4);
}
const outs = (f: Forecast) => { const n = f.out.easy + f.out.push + f.out.stuck; return n ? `Easy, ${f.out.easy} of ${n}` : 'Not known'; };

function Pred({ o, f }: { o: Option; f: Forecast }) {
  const l = mainLeg(o), rows: [string, string][] = f.ready ? [
    ['Got a seat', f.seat.n ? `${f.seat.yes} of ${f.seat.n} trips` : 'Not known'], ...(f.seatAt ? [['Seat comes at', stationName(f.seatAt)] as [string, string]] : []),
    ...(f.peak ? [[`Crowd at ${stationName(f.peak.at)}`, crowdName(f.peak.level)] as [string, string]] : []), ['Getting down', outs(f)],
  ] : [];
  return (
    <section className={cx('opt', 'pred', f.ready && f.seat.n > 0 && f.seat.yes * 10 >= f.seat.n * 6 && 'likely')}>
      <div className="opt-top"><div><h2>{fmt(l.dep)} from {stationName(l.from)}</h2><div className="tag">{f.ready ? `${seatTag(f)}, from ${f.n} trips${f.sameDay ? ' on this weekday' : ''}` : `Not enough trips yet, ${f.n} of ${MIN_TRIPS}`}</div></div>
        <div className="big"><span>{placeName(o)}</span><b>{fmt(reachOf(o))}</b></div></div>
      {rows.length > 0 && <dl className="facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
    </section>
  );
}

export function CrowdPage() {
  const s = useApp((x) => x), ways = nextWays(s), of = (o: Option) => { const l = mainLeg(o); return forecast(s.trips, { dir: o.dir, mainFrom: l.from, tripId: l.tripId, mainDep: l.dep }, s.date); };
  const grid = crowdGrid(s.trips), learned = ways.flatMap((o) => lessons(of(o)).map((x) => ({ ...x, t: fmt(mainLeg(o).dep) })));
  return (
    <>
      <Title title="Seats and crowd" sub="From your own trips, nobody else’s" onBack={goBack} />
      <div className="pagebody"><StandFacts dir={dirNow(s)} train={trainOf(s)} next={ways[0] && queryOf(ways[0])} /></div>
      <h2 className="sec">Which train has a seat?</h2>
      {ways.map((o) => <Pred key={o.id} o={o} f={of(o)} />)}
      {!ways.length && <p className="note">No more trains today.</p>}
      <section className="card grid-card">
        <h2>Crowd record<small>{grid.length ? 'How full it usually gets' : 'Tap “Crowd now” in the train, and it fills up here'}</small></h2>
        {grid.length > 0 && (
          <table><thead><tr><th><span className="sr">Train</span></th>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d) => <th key={d}>{d}</th>)}</tr></thead>
            <tbody>{grid.map((r) => <tr key={r.mainFrom + r.mainDep}><th>{fmt(r.mainDep)}</th>{r.days.map((v, i) => <td key={i}><span className={v ? `lv l${v}` : 'lv'}>{v ? CROWD[v - 1]!.short : <span className="sr">No trip yet</span>}</span></td>)}</tr>)}</tbody></table>
        )}
      </section>
      {learned.length > 0 && (
        <section className="card learned"><h2>What it learned</h2>
          {learned.map((x) => <p key={x.t + x.kind}>{x.kind === 'seat' ? <>On the {x.t} your seat usually comes at <b>{stationName(x.at!)}</b>.</> : x.kind === 'peak' ? <>The {x.t} is fullest near <b>{stationName(x.at!)}</b>.</> : <>On the {x.t} you had to push out on {x.n} of {x.of} trips. Go to the door earlier.</>}</p>)}
        </section>
      )}
    </>
  );
}
