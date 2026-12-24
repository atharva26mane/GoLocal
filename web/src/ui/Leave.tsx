/** Evening: "I'm leaving", the two ways home, and the calm end of a trip. Also the off states. */
import { eveningOptions, evaluate, fmt, holidayOn, isOnDay, leaveByList, recordFrom, stationName, usualPlan, type EvalLeg, type Evaluation, type Leg, type Option, type Via } from '../core/index.ts';
import { atStation, cancelTrip, closeReached, leaveNow, openAboard, openPage, openSheet, REMIND_MIN, setSchedule, take, toggleReminder } from '../state/actions.ts';
import { addDays, dayIsOn, prefs, useApp, type State, type Trip } from '../state/store.ts';
import { Cards, LineLate } from './Cards.tsx';
import { Bell, Card, Hero, Line, Title } from './kit.tsx';
import { OptionCard, SeatRow } from './parts.tsx';
import { platformsOf } from './platforms.ts';
import { dayName, lateTrain, reachOf, shortDate, towards } from './text.ts';

export function Leave() {
  const s = useApp((x) => x);
  const rows = leaveByList({ tt: s.tt, date: s.date, from: s.now, settings: prefs(s), days: s.days }).slice(0, 5);
  return (
    <>
      <section className="leavehero">
        <div><h1>Going home?</h1><p>Tap when you walk out of office. The walk to Digha Gaon is counted as {s.settings.digToOfficeMin} min.</p></div>
        <button type="button" className="btn white" onClick={leaveNow}>I’m leaving</button>
        <div className="btns">
          <button type="button" className="btn ghost here" onClick={atStation}>I’m at the station</button>
          <button type="button" className="btn ghost here" onClick={() => openAboard('home')}>I’m in a train</button>
        </div>
      </section>
      <Cards where="below" view="leave" />
      {rows.length > 0 && (
        <Card title="Leave by, for a seat">
          {rows.map((r) => {
            const on = s.remind?.leaveBy === r.leaveBy, soon = r.leaveBy - REMIND_MIN <= s.now;
            const text = <>Train {fmt(r.seatDep)}{on && <small className="good">Alert {fmt(s.remind!.at)}</small>}</>, right = <span className="bellrow">Home {fmt(r.home)}{soon && !on ? <span className="nobell" /> : <Bell on={on} />}</span>;
            return (
              <li key={r.seatTripId}>
                {soon && !on ? <Line t={fmt(r.leaveBy)} text={text} right={right} />
                  : <Line t={fmt(r.leaveBy)} text={text} right={right} pressed={on} onClick={() => toggleReminder(r)} aria={`Leave by ${fmt(r.leaveBy)} for the seat train ${fmt(r.seatDep)}, home ${fmt(r.home)}. ${on ? 'Take the reminder away' : `Remind me at ${fmt(r.leaveBy - REMIND_MIN)}`}`} />}
              </li>
            );
          })}
        </Card>
      )}
      <p className="note">{rows.length > 0 ? 'Tap a time and I’ll remind you 10 min before. ' : ''}Nothing else runs until you tap “I’m leaving”.</p>
    </>
  );
}

/** The way with a seat comes first up to this many minutes more (rule 8). At noon he would wait much longer for it. */
const SEAT_FIRST_MAX = 30;
export function PickHome() {
  const s = useApp((x) => x);
  const settings = prefs(s), here = !!s.session!.here, leftAt = s.session!.startedAt, reach = leftAt + settings.digToOfficeMin;
  // Trains that have left while he was looking at this list are gone from it.
  const at = here || s.now > reach + 3 ? s.now : undefined;
  const r = eveningOptions({ tt: s.tt, date: s.date, leftAt, settings, live: s.live, now: s.now, at });
  const ev = (o: NonNullable<typeof r.seat>) => evaluate(o, s.live, s.tt, s.date, s.now, settings);
  const faster = r.seat && r.direct ? reachOf(r.seat) - reachOf(r.direct) : 0;
  const seat = r.seat && <OptionCard o={r.seat} ev={ev(r.seat)} settings={settings} onTake={take} />;
  return (
    <>
      {here ? <Title title="At Digha Gaon" sub={`Trains from ${fmt(s.now)}, late ones too`} onBack={cancelTrip} />
        : <Title title={`Leaving at ${fmt(leftAt)}`} sub={`You reach Digha Gaon at ${fmt(reach)}`} onBack={cancelTrip} />}
      <LineLate s={s} />
      {!here && <button type="button" className="btn line foot gapb" onClick={atStation}>I’m at the station already</button>}
      {r.unsure.length > 0 && <Card title="Due just now">{r.unsure.map((o) => <Unsure key={o.id} o={o} asked={!!s.live[o.legs[0]!.tripId]} />)}</Card>}
      {faster <= SEAT_FIRST_MAX && seat}
      {r.direct && <OptionCard o={r.direct} ev={ev(r.direct)} settings={settings} title={faster > 0 ? `Faster by ${faster} min` : undefined} onTake={take} />}
      {faster > SEAT_FIRST_MAX && seat}
      {!r.seat && !r.direct && !r.via.length && <p className="note">No more trains to Khandeshwar in the timetable for today.</p>}
      {r.via.length > 0 && <Card gap="t12" title="With a change on the way">{r.via.map((v) => <ViaLine key={v.option.id} v={v} ev={ev(v.option)} />)}</Card>}
      <div className="feet">
        <button type="button" className="btn plain" onClick={() => openAboard('home')}>I’m in a train</button>
        <button type="button" className="btn plain" onClick={() => openSheet({ name: 'tell' })}>Tell someone</button>
      </div>
    </>
  );
}

/** A train that ends before his station, and the trains he can change to. */
function ViaLine({ v: { option: o, later }, ev }: { v: Via; ev: Evaluation }) {
  const [a, b] = o.legs as [Leg, Leg], [x, y] = ev.legs as [EvalLeg, EvalLeg], mid = stationName(b.from), t = fmt(x.dep), home = `Home ${fmt(reachOf(o))}`, down = fmt(x.arr);
  const then = `Then the ${fmt(b.dep)} to ${towards(b, 'home')}${y.delay > 0 ? `, ${y.delay} min late` : ''}`, more = later.length ? `Next ones ${later.map((m) => fmt(m)).join(', ')}` : '';
  return (
    <li>
      <Line t={t} text={<>{towards(a, 'home')} train{x.delay > 0 && <small>{lateTrain(a, x.delay)}</small>}<small>Get down at {mid} {down}</small><small>{then}</small>{more && <small>{more}</small>}{o.legs.some((l) => l.mayNotRun) && <small>May not run every day</small>}</>} right={home}
        onClick={() => take(o)} aria={`Take the ${t} to ${towards(a, 'home')}. Get down at ${mid} at ${down}. ${then}. ${home}`} />
    </li>
  );
}

/** Its time is over and nobody reports it. He sees the platform, the app does not. */
function Unsure({ o, asked }: { o: Option; asked: boolean }) {
  const l = o.legs[0]!, t = fmt(l.dep), to = towards(l, 'home');
  return (
    <li>
      <Line t={t} text={<>To {to}, platform {platformsOf(l).join(', ')}<small>{asked ? 'No live report. Look at the indicator' : 'Checking if it is late'}</small></>} right="I’m on it" onClick={() => take(o)} aria={`I’m on the ${t} to ${to}`} />
    </li>
  );
}

export function Reached({ trip }: { trip: Trip }) {
  const settings = useApp(prefs);
  const home = trip.option.dir === 'home', r = recordFrom(trip.session, trip.ev), diff = settings.officeBy - r.reachedAt;
  const late = home ? r.delayMin > 0 : diff < 0;
  const text = home ? (late ? `${r.delayMin} min late` : 'On time') : late ? `${-diff} min late` : diff ? `${diff} min early` : 'On time';
  const seat = trip.session.seat;
  return (
    <>
      <Hero label={home ? 'Home' : 'Office'} time={fmt(r.reachedAt)}         corner={<div className={`pill${late ? '' : ' ok'}`}>{text}</div>}
        title={home ? 'You are home' : 'You reached office'}
        sub={`${fmt(r.mainDep)} from ${stationName(r.mainFrom)}${seat ? `, ${seat === 'seat' ? 'seat' : 'standing'}` : ''}`}>
        {seat === null && <SeatRow seat={null} />}
        <div className="btns"><button type="button" className={`btn ${seat === null ? 'ghost' : 'white'}`} onClick={closeReached}>Done</button></div>
      </Hero>
      <Cards where="below" view="reached" />
      <p className="note">Saved in Trips.</p>
    </>
  );
}

/** The next day the schedule is on by itself: "Monday", or "Mon 4 Jan" when that is far. */
function nextDay(s: State): string {
  for (let i = 1; i < 90; i++) { const x = addDays(s.date, i); if (dayIsOn(s, x)) return i < 7 ? dayName(x) : shortDate(x); }
  return 'the next working day';
}
export function Off({ s }: { s: State }) {
  const mark = s.days[s.date]?.kind, weekend = !isOnDay(s.date, null, {}), name = holidayOn(s.date)?.name;
  const title = s.today?.date === s.date ? (weekend ? `${dayName(s.date)}, off` : 'Leave today') : mark === 'holiday' ? (name ? `Holiday, ${name}` : 'Holiday today') : mark === 'leave' || !weekend ? 'Leave today' : `${dayName(s.date)}, off by itself`;
  return (
    <>
      <section className="offcard">
        <h1>{title}</h1>
        <p>GoLocal sleeps: no alerts, no live checking, no location. It starts again by itself on {nextDay(s)}.</p>
        <button type="button" className="btn solid" onClick={() => setSchedule(true)}>Start today’s schedule</button>
        <button type="button" className="btn plain" onClick={() => openPage({ name: 'days' })}>Open your days</button>
      </section>
      <Cards where="below" view="off" />
    </>
  );
}
/** Midnight to 5:00 on a working day. */
export function Early({ s }: { s: State }) {
  const plan = usualPlan({ tt: s.tt, date: s.date, settings: prefs(s), days: s.days }), first = plan?.legs[0];
  return (
    <>
    <section className="offcard">
      <h1>{first ? `Leave home at ${fmt(first.dep - s.settings.leaveLeadMin)}` : 'No morning train found'}</h1>
      <p>{first ? `Catch the ${fmt(first.dep)} from Khandeshwar, platform ${platformsOf(first).join(', ')}. Live checking starts at 5:00.` : 'The timetable has no train to Digha Gaon this morning. Update it in Settings.'}</p>
    </section>
      <Cards where="below" view="early" />
    </>
  );
}
