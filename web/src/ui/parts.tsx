/** Pieces shared by the Today screens. */
import type { ReactNode } from 'react';
import { effectiveDelay, fmt, type EvalLeg, type Evaluation, type Option, type Settings, type Step } from '../core/index.ts';
import { answerSeat, openPage } from '../state/actions.ts';
import { cx, Line } from './kit.tsx';
import { orList, platformsOf, PLACES } from './platforms.ts';
import { useApp } from '../state/store.ts';
import { cardText, lateBy, NB, placeName, reachOf, seatRecord, wayText } from './text.ts';

export function StepRow({ time, name, sub, right, state, end, stop, last }: { time: string; name: string; sub?: string; right?: string; state: Step['state']; end?: boolean; stop?: boolean; last?: boolean }) {
  return (
    <li className={cx('step', state, end && 'end', sub && 'two', stop && 'stop', last && 'last')} aria-current={state === 'now' ? 'step' : undefined}>
      <span className="t">{time}</span>
      <span className="dot" aria-hidden="true"><i /></span>
      <span className="name">{name}{sub && <small>{sub}</small>}</span>
      <span className={cx('right', right && / late/.test(right) && 'late')}>{right}</span>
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
      {steps.slice(Math.max(0, steps.findLastIndex((s) => s.state === 'done'))).map((s) => <StepRow key={s.key} time={fmt(s.time)} name={s.title} sub={sub(s)} right={s.right} state={s.state} end={s.end} />)}
    </ol>
  );
}

export const Lines = ({ of }: { of: (string | null | undefined | false)[] }) => <>{of.filter(Boolean).map((t, i) => <div key={i}>{t}</div>)}</>;

/** White corner of the big card while he rides. Nothing when there is no live report. */
export const LatePill = ({ e }: { e: EvalLeg }) => (e.source === 'none' ? null : <div className={cx('pill', e.delay === 0 && 'ok')}>{e.delay > 0 ? `${e.delay} min late` : 'On time'}</div>);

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
  <button type="button" className={`btn ${className}`} onClick={() => openPage({ name: 'platforms', station })}>{children}</button>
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
