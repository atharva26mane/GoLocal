/** Pieces shared by the Today screens. */
import type { ReactNode } from 'react';
import { effectiveDelay, fmt, stationName, type CrowdLevel, type Evaluation, type Option, type Settings, type Step } from '../core/index.ts';
import { answerSeat, openPage, tellCrowd } from '../state/actions.ts';
import { Icon, type IconName } from './icons.tsx';
import { cx, Line } from './kit.tsx';
import { orList, platformsOf, PLACES } from './platforms.ts';
import { stationNow, useApp, type Trip } from '../state/store.ts';
import { cardText, lateBy, NB, placeName, reachOf, seatRecord, wayText } from './text.ts';

const STEP_ICON: Record<Step['id'], IconName> = { leave: 'home', station: 'walk', board: 'train', reach: 'man', getdown: 'man', place: 'office' };
/** `ride`: he sits in a train until the next row. */
export function StepRow({ time, name, sub, right, state, icon, ride, end, stop, last }: { time: string; name: string; sub?: string; right?: string; state: Step['state']; icon?: IconName; ride?: boolean; end?: boolean; stop?: boolean; last?: boolean }) {
  return (
    <li className={cx('step', state, end && 'end', sub && 'two', stop && 'stop', ride && 'ride', last && 'last')} aria-current={state === 'now' ? 'step' : undefined}>
      <span className="dot" aria-hidden="true"><i>{state === 'done' ? <Icon name="tick" size={stop ? 13 : 18} /> : icon && <Icon name={icon} size={18} />}</i></span>
      <span className="name">{name}{sub && <small>{sub}</small>}</span>
      <span className="r"><span className="t">{time}</span>{right && <span className={cx('right', / late/.test(right) && 'late')}>{right}</span>}</span>
    </li>
  );
}
/** What is behind him is left out, only the last finished step stays. */
export function Steps({ steps, option, seats }: { steps: Step[]; option: Option; seats?: string | null }) {
  const sub = (s: Step) => {
    if (s.state === 'done') return undefined;
    if (seats && s.id === 'board' && s.legIndex === option.legs.length - 1 && option.legs.length > 1) return s.sub?.replace('seat chance', seats.charAt(0).toLowerCase() + seats.slice(1)) ?? seats;
    const next = s.id === 'reach' && s.legIndex != null ? option.legs[s.legIndex + 1] : undefined;
    return next && s.sub && !s.sub.startsWith('You would') && platformsOf(next).length > 0 && next.from !== 'PNVL' ? `${s.sub.replace(' calmly', '')}, platform${NB}${orList(platformsOf(next))}` : s.sub;
  };
  return (
    <ol className="steps">
      {steps.slice(Math.max(0, steps.findLastIndex((s) => s.state === 'done'))).map((s) => <StepRow key={s.key} time={fmt(s.time)} name={s.title} sub={sub(s)} right={s.right} state={s.state} end={s.end} ride={s.id === 'board'}
        icon={s.id === 'leave' && (option.dir === 'home') ? 'office' : s.id === 'place' && option.dir === 'home' ? 'home' : STEP_ICON[s.id]} />)}
    </ol>
  );
}

export const Lines = ({ of }: { of: (string | null | undefined | false)[] }) => <>{of.filter(Boolean).map((t, i) => <div key={i}>{t}</div>)}</>;

export function SeatRow({ seat }: { seat: 'seat' | 'standing' | null }) {
  return (
    <div className="seatrow" role="group" aria-label="Did you get a seat?">
      <div>Did you get a seat?</div>
      <div className="pair">
        <button type="button" className="choice" aria-pressed={seat === 'seat'} onClick={() => answerSeat('seat')}>Seat</button>
        <button type="button" className="choice" aria-pressed={seat === 'standing'} onClick={() => answerSeat('standing')}>Standing</button>
      </div>
    </div>
  );
}
export const MapButton = ({ station, className = 'ghost', children = 'Platform map' }: { station: string; className?: string; children?: ReactNode }) => (PLACES.some((p) => p.code === station) ? (
  <button type="button" className={`btn ${className}`} onClick={() => openPage({ name: 'platforms', station })}><Icon name="map" />{children}</button>
) : null);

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
