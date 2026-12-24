/** Minutes he stands, where seats get free, seat now or seat later. Everything counted from his own trips, nothing guessed. */
import { useState } from 'react';
import { fmt, MIN_TRIPS, seatPattern, standGrid, stationName, type Dir, type Option, type SeatOrSoon, type SeatPattern, type TrainQuery } from '../../core/index.ts';
import { ctxOf, tripOf, useApp, type State } from '../../state/store.ts';
import { cx, Seg } from '../kit.tsx';
import { mainLeg, mins, NB, reachOf } from '../text.ts';

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
/** `day` of the tip: 1 = Monday, as in the timetable. */
const dayText = (d: number) => FULL[d - 1] ?? '';
const tone = (m: number) => (m <= 12 ? 'low' : m <= 25 ? 'mid' : 'high');
const same = (a: TrainQuery, b: { mainDep: number; mainFrom: string }) => a.mainDep === b.mainDep && a.mainFrom === b.mainFrom;
export const dirNow = (s: State): Dir => (s.session && !s.session.done ? s.session.dir : s.now >= 660 ? 'home' : 'office');
export const queryOf = (o: Option): TrainQuery => { const l = mainLeg(o); return { dir: o.dir, mainFrom: l.from, mainDep: l.dep, tripId: l.tripId }; };

/** Little chairs, one for each trip. More than eight get smaller, so they always fit. */
const Chairs = ({ n }: { n: number }) => <span className="chairs" aria-hidden="true" style={n > 7 ? { fontSize: `${7 / n}em` } : undefined}>{Array.from({ length: n }, (_, i) => <svg key={i} viewBox="0 0 18 22"><path d="M3 2v11h11M3 13v7M14 13v7" /></svg>)}</span>;

export function Pattern({ p, dep, from }: { p: SeatPattern; dep: number; from: string }) {
  const t = fmt(dep), place = p.best && stationName(p.best.at);
  if (!p.ready) return (
    <section className="m-box pattern"><h3>The {t} from {stationName(from)}</h3>
      <p>Still learning, {p.n} of {MIN_TRIPS} trips. Then it shows where you usually get a seat.</p>
      <div className="learnbar" aria-hidden="true">{Array.from({ length: MIN_TRIPS }, (_, i) => <i key={i} className={i < p.n ? 'on' : undefined} />)}</div>
    </section>
  );
  const start = !!p.best && p.best.at === from;
  return (
    <section className="m-box pattern"><h3>The {t} from {stationName(from)}</h3>
      <p>{p.best ? <>You usually get a seat {start ? 'at the start, in' : 'at'} <b>{place}</b>, {p.best.n} of {p.n} trips.</> : `No place stands out yet, from ${p.n} trips.`}{p.stood != null && p.stood > 0 && ` You stand about ${mins(p.stood)}.`}</p>
      <ul className="seatrows">
        {p.rows.map((r) => (
          <li key={r.at} className={cx(p.best?.at === r.at && 'best')}><span>{stationName(r.at)}{r.downs > 0 && <small>Many got down: {r.downs}</small>}</span><Chairs n={r.seats} /><b><span className="sr">Seats: </span>{r.seats}</b></li>
        ))}
        <li><span>No seat</span><span className="chairs" aria-hidden="true">{p.none > 0 && <svg viewBox="0 0 18 22" className="man"><circle cx="9" cy="4" r="3" /><path d="M9 8v7M9 15l-4 6M9 15l4 6" /></svg>}</span><b>{p.none}</b></li>
      </ul>
    </section>
  );
}

/** Table and pattern. A tap on a train shows its stations. */
export function StandFacts({ dir: first, train, next }: { dir: Dir; /** the train of now */ train: TrainQuery | null; /** shown while there is no trip at all */ next?: TrainQuery | null }) {
  const s = useApp((x) => x), [dir, setDir] = useState(first), [picked, setPicked] = useState<TrainQuery | null>(train);
  const grid = standGrid(s.trips, dir), tip = grid.tip, known = (r: (typeof grid.rows)[number]) => r.days.filter((d) => d != null).length, often = [...grid.rows].sort((a, b) => known(b) - known(a))[0];
  const q = picked?.dir === dir ? picked : often ? { dir, mainFrom: often.mainFrom, mainDep: often.mainDep } : next?.dir === dir ? next : null;
  return (
    <>
      <h2 className="m-head">Minutes you stand</h2>
      <Seg<Dir> label="Which way" value={dir} onChange={setDir} options={[{ v: 'office', n: 'To office' }, { v: 'home', n: 'Going home' }]} />
      {tip && <p className="m-tip num"><b>{dayText(tip.day)}:</b> take the {fmt(tip.dep)}. You stand {mins(tip.stood)}, in the {fmt(tip.than)} it is {tip.thanStood}.</p>}
      {grid.rows.length > 0 ? (
        <>
          <table className="standgrid num"><thead><tr><th><span className="sr">Train</span></th>{WEEK.map((d) => <th key={d} scope="col">{d}</th>)}</tr></thead>
            <tbody>{grid.rows.map((r) => (
              <tr key={r.mainFrom + r.mainDep}><th scope="row"><button type="button" aria-pressed={!!q && same(q, r)} aria-label={`The ${fmt(r.mainDep)} from ${stationName(r.mainFrom)}`} onClick={() => setPicked({ dir, mainFrom: r.mainFrom, mainDep: r.mainDep })}>{fmt(r.mainDep)}</button></th>
                {r.days.map((v, i) => <td key={i}><span className={v == null ? 'none' : tone(v)}>{v == null ? '?' : Math.round(v)}</span></td>)}</tr>
            ))}</tbody></table>
          <ul className="m-legend"><li><i className="low" />up to 12</li><li><i className="mid" />up to 25</li><li><i className="high" />more</li></ul>
          <p className="m-note">“?” means you never took that train on that day. It does not guess. Tap a train to see its stations.</p>
        </>
      ) : <p className="m-note">Nothing here yet. After a trip it shows how many minutes you stood.</p>}
      {q && <Pattern p={seatPattern(s.trips, q, ctxOf(s))} dep={q.mainDep!} from={q.mainFrom} />}
    </>
  );
}
/** The train he is about to take, or sits in. */
export const trainOf = (s: State): TrainQuery | null => { const t = tripOf(s); return t ? queryOf(t.option) : null; };

const Bar = ({ parts }: { parts: [number, 'high' | 'mid' | 'low', string][] }) => (
  <span className="bars num">{parts.filter(([n]) => n > 0).map(([n, c, w]) => <span key={w} className={c} style={{ flexGrow: n }}>{w}{NB}{n}</span>)}</span>
);
/** Stand in the direct train, or go back to Thane for a seat. It never decides for him. */
export function SeatChoice({ c, onTake }: { c: SeatOrSoon; onTake?: (o: Option) => void }) {
  const limit = useApp((s) => s.settings.seatExtraMaxMin), a = c.soon, b = c.seat, first = b.option.legs[0]!, change = b.option.legs.length > 1;
  const card = (o: Option, title: string, bar: Parameters<typeof Bar>[0]['parts'], text: string) => (
    <li><button type="button" className="waycard" disabled={!onTake} onClick={() => onTake?.(o)}><span className="top"><b className="num">{title}</b><b className="fin num">{fmt(reachOf(o))}</b></span><Bar parts={bar} /><span>{text}</span></button></li>
  );
  return (
    <section className="seatchoice">
      <h3 className="m-head">Stand a bit, or a seat later?</h3>
      <ul className="waycards">
        {card(a.option, `Take the ${fmt(a.option.legs[0]!.dep)}`, [[a.stand, 'high', 'stand'], [a.sit, 'low', 'sit']], a.at ? `You usually get a seat at ${stationName(a.at)}.` : 'You usually stand all the way.')}
        {card(b.option, `${fmt(first.dep)} ${change ? `to ${stationName(first.to)} first` : `from ${stationName(first.from)}`}`, [[b.ride, 'high', 'ride'], [b.wait, 'mid', 'wait'], [b.sit, 'low', 'sit']],
          c.later > 0 ? `Seat from the start, but home ${mins(c.later)} later.${c.later > limit ? ` Your limit is ${limit}.` : ''}` : 'Seat from the start, and home at the same time.')}
      </ul>
      {onTake && <p className="m-note">Tap the one you take.</p>}
    </section>
  );
}
