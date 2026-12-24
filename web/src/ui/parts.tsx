/** Pieces shared by More and the older pages. */
import { effectiveDelay, fmt, stationName, type CrowdLevel, type Evaluation, type Option, type Settings } from '../core/index.ts';
import { tellCrowd } from '../state/actions.ts';
import { Line } from './kit.tsx';
import { stationNow, useApp, type Trip } from '../state/store.ts';
import { cardText, lateBy, NB, placeName, reachOf, seatRecord, wayText } from './text.ts';

/** One train he can switch to, as a line. */
export function WayLine({ o, settings, full, plan, onTake }: { o: Option; settings: Settings; full: boolean; plan?: Option | null; onTake: (o: Option) => void }) {
  const st = useApp((s) => s), d = effectiveDelay(o.legs[0]!, st.live, st.tt, st.date, st.now).delay;
  const late = lateBy(o, settings), text = wayText(o, full, plan) + (d > 0 ? `. Comes ${fmt(o.legs[0]!.dep + d)}, ${d}${NB}min${NB}late` : ''), t = fmt(o.legs[0]!.dep), place = `${placeName(o)} ${fmt(reachOf(o))}`;
  return (
    <li>
      <Line t={t} text={text} late={late > 0} right={<>{place}{late > 0 && <><br />{late} min late</>}</>}
        onClick={() => onTake(o)} aria={`Take the ${t}. ${text}. ${place}${late ? `, ${late} min late` : ''}`} />
    </li>
  );
}

/** A big choice: No change, Via Nerul, Seat chance, Fastest train... */
export function OptionCard({ o, ev, settings, title, tag, onTake }: { o: Option; ev: Evaluation; settings: Settings; title?: string; tag?: string; onTake: (o: Option) => void }) {
  const c = cardText(o, ev), late = lateBy(o, settings), seats = seatRecord(useApp((s) => s.trips), o);
  return (
    <section className="opt">
      <div className="opt-top">
        <div><h2>{title ?? c.title}</h2><div className="tag">{tag ?? c.tag}</div>{seats && <div className="tag seats">{seats}</div>}</div>
        <div className="big"><span className={late ? 'late' : undefined}>{late ? `${late} min late` : placeName(o)}</span><b>{fmt(reachOf(o))}</b></div>
      </div>
      <ul className="legs">{c.legs.map((l, i) => <li key={i}><b>{l.t}</b><span>{l.text}</span></li>)}</ul>
      <button type="button" className="btn solid" onClick={() => onTake(o)}>Take the {fmt(o.legs[0]!.dep)}</button>
    </section>
  );
}

/* ---------- crowd ---------- */
export const CROWD: { v: CrowdLevel; n: string; short: string }[] = [{ v: 1, n: 'Empty', short: 'Empty' }, { v: 2, n: 'Some standing', short: 'Some' }, { v: 3, n: 'Full', short: 'Full' }, { v: 4, n: 'Packed', short: 'Pack' }];
export const crowdName = (l: CrowdLevel) => CROWD[l - 1]!.n;
/** One tap says how full it is. It counts for the station he is at. */
export function CrowdCard({ trip }: { trip: Trip }) {
  const s = useApp((x) => x), at = stationNow(s, trip), notes = trip.session.crowd ?? [], now = notes.find((c) => c.at === at)?.level;
  return (
    <section className="card crowd">
      <h2>Crowd now<small>{notes.length ? `Near ${stationName(at)}` : `Near ${stationName(at)}. One tap, whenever you like`}</small></h2>
      <div className="levels" role="group" aria-label="How crowded is it?">
        {CROWD.map((c) => (
          <button key={c.v} type="button" aria-pressed={now === c.v} onClick={() => tellCrowd(c.v)}><span className="heads" aria-hidden="true">{[1, 2, 3, 4].map((k) => <i key={k} className={k <= c.v ? 'on' : undefined} />)}</span>{c.n}</button>
        ))}
      </div>
    </section>
  );
}
