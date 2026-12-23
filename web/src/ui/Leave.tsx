/** Evening: "I'm leaving", the two ways home, and the calm end of a trip. Also the off states. */
import { eveningOptions, evaluate, fmt, isScheduleOn, localDate, recordFrom, seatTrainsHome, stationName, usualPlan } from '../core/index.ts';
import { cancelTrip, closeReached, leaveNow, setSchedule, take } from '../state/actions.ts';
import { useApp, type State, type Trip } from '../state/store.ts';
import { Card, Hero, Line, Title } from './kit.tsx';
import { OptionCard, SeatRow } from './parts.tsx';
import { platformsOf } from './platforms.ts';
import { dayName, reachOf } from './text.ts';

export function Leave() {
  const s = useApp((x) => x);
  const trains = seatTrainsHome({ tt: s.tt, date: s.date, from: s.now, settings: s.settings }).slice(0, 5);
  return (
    <>
      <section className="leavehero">
        <div><h1>Going home?</h1><p>Tap when you walk out of office. The walk to Digha Gaon is counted as {s.settings.digToOfficeMin} min.</p></div>
        <button type="button" className="btn white" onClick={leaveNow}>I’m leaving</button>
      </section>
      {trains.length > 0 && (
        <Card title="Trains that start at Thane">
          {trains.map((t) => <li key={t.tripId}><Line t={fmt(t.depThane)} text={`Digha ${fmt(t.depDigha)}`} right={`Khandeshwar ${fmt(t.atKhandeshwar)}`} /></li>)}
        </Card>
      )}
      <p className="note">No fixed time in the evening, so no alert until you tap.</p>
    </>
  );
}

/** The way with a seat comes first up to this many minutes more (rule 8). At noon he would wait much longer for it. */
const SEAT_FIRST_MAX = 30;
export function PickHome() {
  const s = useApp((x) => x);
  const { settings } = s, leftAt = s.session!.startedAt, reach = leftAt + settings.digToOfficeMin;
  // Trains that have left while he was looking at this list are gone from it.
  const at = s.now > reach + 3 ? s.now : undefined;
  const r = eveningOptions({ tt: s.tt, date: s.date, leftAt, settings, live: s.live, now: s.now, at });
  const ev = (o: NonNullable<typeof r.seat>) => evaluate(o, s.live, s.tt, s.date, s.now, settings);
  const faster = r.seat && r.direct ? reachOf(r.seat) - reachOf(r.direct) : 0;
  const seat = r.seat && <OptionCard o={r.seat} ev={ev(r.seat)} settings={settings} onTake={take} />;
  return (
    <>
      <Title title={`Leaving at ${fmt(leftAt)}`} sub={`You reach Digha Gaon at ${fmt(reach)}`} onBack={cancelTrip} />
      {faster <= SEAT_FIRST_MAX && seat}
      {r.direct && <OptionCard o={r.direct} ev={ev(r.direct)} settings={settings} title={faster > 0 ? `Faster by ${faster} min` : undefined} onTake={take} />}
      {faster > SEAT_FIRST_MAX && seat}
      {!r.seat && !r.direct && <p className="note">No more trains to Khandeshwar in the timetable for today.</p>}
      {r.endsEarly.length > 0 && (
        <Card gap="t12" title="These end before your station">
          {r.endsEarly.map((t) => <li key={t.tripId}><Line t={fmt(t.dep)} text="From Digha Gaon" right={`Ends at ${stationName(t.terminus)}`} late /></li>)}
        </Card>
      )}
    </>
  );
}

export function Reached({ trip }: { trip: Trip }) {
  const settings = useApp((s) => s.settings);
  const home = trip.option.dir === 'home', r = recordFrom(trip.session, trip.ev), diff = settings.officeBy - r.reachedAt;
  const late = home ? r.delayMin > 0 : diff < 0;
  const text = home ? (late ? `${r.delayMin} min late` : 'On time') : late ? `${-diff} min late` : diff ? `${diff} min early` : 'On time';
  const seat = trip.session.seat;
  return (
    <>
      <Hero label={home ? 'Home' : 'Office'} time={fmt(r.reachedAt)} corner={<div className={`pill${late ? '' : ' ok'}`}>{text}</div>}
        title={home ? 'You are home' : 'You reached office'}
        sub={`${fmt(r.mainDep)} from ${stationName(r.mainFrom)}${seat ? `, ${seat === 'seat' ? 'seat' : 'standing'}` : ''}`}>
        {seat === null && <SeatRow seat={null} />}
        <div className="btns"><button type="button" className={`btn ${seat === null ? 'ghost' : 'white'}`} onClick={closeReached}>Done</button></div>
      </Hero>
      <p className="note">Saved in Trips.</p>
    </>
  );
}

/** The next day the schedule is on by itself. */
function nextDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  for (let i = 1; i < 8; i++) { const x = localDate(new Date(y, m - 1, d + i)); if (isScheduleOn(x, null)) return x; }
  return date;
}
export function Off({ s }: { s: State }) {
  const weekend = !isScheduleOn(s.date, null);
  return (
    <section className="offcard">
      <h1>{weekend ? `${dayName(s.date)}, off by itself` : 'Leave today'}</h1>
      <p>No alerts and no live checking. It starts again by itself on {weekend ? dayName(nextDay(s.date)) : 'the next working day'}.</p>
      <button type="button" className="btn solid" onClick={() => setSchedule(true)}>Start today’s schedule</button>
    </section>
  );
}
/** Midnight to 5:00 on a working day. */
export function Early({ s }: { s: State }) {
  const plan = usualPlan({ tt: s.tt, date: s.date, settings: s.settings }), first = plan?.legs[0];
  return (
    <section className="offcard">
      <h1>{first ? `Leave home at ${fmt(first.dep - s.settings.leaveLeadMin)}` : 'No morning train found'}</h1>
      <p>{first ? `Catch the ${fmt(first.dep)} from Khandeshwar, platform ${platformsOf(first).join(', ')}. Live checking starts at 5:00.` : 'The timetable has no train to Digha Gaon this morning. Update it in Settings.'}</p>
    </section>
  );
}
