/** "Go quicker": he sits in a train and wants to be there earlier. Where he can change, on which platform, and what it brings. */
import { useState } from 'react';
import { fmt, stationName, type QuickStop, type Switch } from '../core/index.ts';
import { goBack } from '../state/nav.ts';
import { quickerOf, stayIn, switchTo } from '../state/now.ts';
import { prefs, useApp, type State } from '../state/store.ts';
import { cx, Title } from './kit.tsx';
import { mins, NB, towards } from './text.ts';

/** At Khandeshwar on the way home, at office in the morning. */
const placeOf = (s: State) => (s.session?.dir === 'home' ? 'Khandeshwar' : 'Office');
const thereAt = (s: State, reach: number) => fmt(reach + (s.session?.dir === 'home' ? 0 : prefs(s).digToOfficeMin));
const diffText = (d: number) => (d < 0 ? `${mins(-d)} earlier` : d > 0 ? `${mins(d)} later` : 'Same time');
const pfText = (no: number | null) => (no == null ? 'read the board for the platform' : `platform${NB}${no}`);
const lateOf = (x: Switch) => (x.delay > 0 ? `, ${x.delay}${NB}min late` : '');

function Card({ s, x, on }: { s: State; x: Switch; on: boolean }) {
  const to = towards(x.leg, s.session!.dir);
  return (
    <button type="button" className={cx('quick', on && 'on')} aria-pressed={on} onClick={() => switchTo(x)}
      aria-label={`${placeOf(s)} ${thereAt(s, x.reach)}, ${diffText(x.diff)}. Get down at ${stationName(x.at)} ${fmt(x.arr)}. Catch the ${fmt(x.leg.dep)} to ${to}, ${pfText(x.leg.pfDep)}${lateOf(x)}`}>
      <span className="q-top"><b className="num">{thereAt(s, x.reach)}</b><span>{placeOf(s)}</span><em className={cx('num', x.diff < 0 && 'win')}>{diffText(x.diff)}</em></span>
      <span className="q-step"><b className="num">{fmt(x.arr)}</b><span>Get down at {stationName(x.at)}{x.pfArr != null && <small>You come in on platform{NB}{x.pfArr}</small>}</span></span>
      <span className="q-step"><b className="num">{fmt(x.dep)}</b><span>{x.delay > 0 ? `The ${fmt(x.leg.dep)} to ${to}` : `Train to ${to}`}<small className="num">{pfText(x.leg.pfDep)}{lateOf(x)}, {mins(x.wait)} to change</small></span></span>
    </button>
  );
}
/** Any station still to come, with the next trains from there. */
function Stop({ s, x, open, onOpen }: { s: State; x: QuickStop; open: boolean; onOpen: () => void }) {
  return (
    <li>
      <button type="button" className="q-stop" aria-expanded={open} onClick={onOpen}><b className="num">{fmt(x.arr)}</b><span>{stationName(x.code)}{x.pf != null && <small className="num">platform{NB}{x.pf}</small>}</span>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d={open ? 'M5 15l7-7 7 7' : 'M5 9l7 7 7-7'} /></svg></button>
      {open && <div className="q-from">{x.trains.map((y) => (
        <button key={y.leg.tripId} type="button" className="q-train" onClick={() => switchTo(y)}>
          <b className="num">{fmt(y.dep)}</b><span>To {towards(y.leg, s.session!.dir)}<small className="num">{pfText(y.leg.pfDep)}{lateOf(y)}</small></span><span className="q-end num">{thereAt(s, y.reach)}<small className={cx(y.diff < 0 && 'win')}>{diffText(y.diff)}</small></span>
        </button>
      ))}{!x.trains.length && <p>No other train goes your way from here soon.</p>}</div>}
    </li>
  );
}

export function QuickerPage() {
  const s = useApp((x) => x), q = quickerOf(s), [open, setOpen] = useState<string | null>(null);
  if (!q) return <><Title title="Go quicker" onBack={goBack} /><p className="note">This list is for the time you are in a train.</p></>;
  const early = q.best.filter((x) => x.diff < 0), later = q.best.filter((x) => x.diff >= 0), stay = q.stay, live = q.best.some((x) => x.source === 'live');
  const list = (l: Switch[]) => <div className="quicks">{l.map((x) => <Card key={x.leg.tripId} s={s} x={x} on={x.leg.tripId === q.picked && x.at === s.session!.option!.legs[0]!.to} />)}</div>;
  return (
    <>
      <Title title="Go quicker" sub={`${stay ? 'If you stay in this train' : 'As planned'}: ${placeOf(s)} ${thereAt(s, q.reach)}`} onBack={goBack} />
      {stay && <div className="quicks"><button type="button" className="quick stay" onClick={stayIn}><span className="q-top"><b className="num">{thereAt(s, q.reach)}</b><span>Stay in this train</span></span></button></div>}
      {early.length > 0 && <><h2 className="sec">Earlier</h2>{list(early)}</>}
      {!early.length && <p className="q-none">No train gets you there earlier right now.<small>This looks again every minute. A late train can still come.</small></p>}
      {later.length > 0 && <><h2 className="sec">Up to 5 min later</h2>{list(later)}</>}
      {q.stops.length > 0 && <><h2 className="sec">Get down where you like</h2><ul className="q-stops">{q.stops.map((x) => <Stop key={x.code} s={s} x={x} open={open === x.code} onOpen={() => setOpen(open === x.code ? null : x.code)} />)}</ul></>}
      <p className="note">{live ? 'With live times where a train sends them.' : 'By the timetable. No live times for these trains yet.'} Two minutes to change platform are counted in.</p>
    </>
  );
}
