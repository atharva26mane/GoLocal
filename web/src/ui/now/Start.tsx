/** The main screens when no trip runs: going home, a stopped morning, a day off, the night before the morning. */
import { fmt, holidayOn, isOnDay, leaveByList, usualPlan } from '../../core/index.ts';
import { atStation, leaveNow, openAboard, openPage, REMIND_MIN, setSchedule, toggleReminder } from '../../state/actions.ts';
import { startAgain } from '../../state/nav.ts';
import { addDays, dayIsOn, prefs, useApp, type State } from '../../state/store.ts';
import { Bell } from '../kit.tsx';
import { orList, platformsOf } from '../platforms.ts';
import { dayName, NB, shortDate } from '../text.ts';
import { Big, BigBtn, BigTime, Chip, Frame, Gap, Ln, Row, Scene, Sm } from './kit.tsx';
import { Strip } from './Strip.tsx';
import { dayNote } from './words.ts';

/** The date is the way to his days. */
export const DayChip = ({ s, light }: { s: State; light?: boolean }) => <button type="button" className="chipbtn" aria-label={`${dayName(s.date)}. Open your days`} onClick={() => openPage({ name: 'days' })}><Chip light={light} time={fmt(s.now)}>{shortDate(s.date)}</Chip></button>;

export function GoingHome() {
  const s = useApp((x) => x), rows = leaveByList({ tt: s.tt, date: s.date, from: s.now, settings: prefs(s), days: s.days }).slice(0, 5), note = dayNote(s);
  return (
    <Frame tone="leave" pic={<Scene name="arriveeve" y={36} />} place="" chip={<DayChip s={s} />} className="start">
      <Big size={112} wide={72}>HOME?</Big>
      <Ln>Tap when you walk out of office. The walk to Digha Gaon is {s.settings.digToOfficeMin}{NB}min.</Ln>
      {note && <Sm>{note}</Sm>}
      <Strip view="leave" />
      <Row><BigBtn flex={1.2} onClick={leaveNow}>I’m leaving</BigBtn><BigBtn kind="line" onClick={atStation}>I’m at Digha Gaon</BigBtn></Row>
      {rows.length > 0 && (
        <section className="leaveby num" aria-label="Leave by, for a seat"><h2>Leave by, for a seat</h2><ul>
          {rows.map((r) => {
            const on = s.remind?.leaveBy === r.leaveBy, soon = r.leaveBy - REMIND_MIN <= s.now && !on, body = <><b>{fmt(r.leaveBy)}</b><span>Train {fmt(r.seatDep)}, home {fmt(r.home)}{on && <small>Alert {fmt(s.remind!.at)}</small>}</span></>;
            return <li key={r.seatTripId}>{soon ? <div>{body}</div> : <button type="button" aria-pressed={on} onClick={() => toggleReminder(r)} aria-label={`Leave by ${fmt(r.leaveBy)} for the seat train ${fmt(r.seatDep)}, home ${fmt(r.home)}. ${on ? 'Take the reminder away' : `Remind me at ${fmt(r.leaveBy - REMIND_MIN)}`}`}>{body}<Bell on={on} /></button>}</li>;
          })}
        </ul><p>Tap a time and it reminds you 10 min before.</p></section>
      )}
      <div className="tunder"><button type="button" onClick={() => openAboard('home')}>I’m in a train</button><button type="button" onClick={() => setSchedule(false)}>Not today</button></div>
    </Frame>
  );
}

/** The morning after "Stop the trip": quiet, until he starts it again. */
export function ToOffice() {
  const s = useApp((x) => x);
  return (
    <Frame tone="leave" pic={<Scene name="street" y={36} />} place="" chip={<DayChip s={s} />} className="start">
      <Big size={90} wide={66}>OFFICE?</Big>
      <Ln>No trip runs now, and nothing rings this morning.</Ln>
      <Sm>Start again, and it plans your way from this minute.</Sm>
      <Strip view="office" />
      <Gap />
      <Row><BigBtn flex={1.2} onClick={startAgain}>Start again</BigBtn><BigBtn kind="line" onClick={() => openAboard('office')}>I’m in a train</BigBtn></Row>
      <div className="tunder"><button type="button" onClick={() => setSchedule(false)}>Not today</button></div>
    </Frame>
  );
}

/** The next day the schedule is on by itself: "Monday", or "Mon 4 Jan" when that is far. */
function nextDay(s: State): string {
  for (let i = 1; i < 90; i++) { const x = addDays(s.date, i); if (dayIsOn(s, x)) return i < 7 ? dayName(x) : shortDate(x); }
  return 'the next working day';
}
export function DayOff() {
  const s = useApp((x) => x), mark = s.days[s.date]?.kind, weekend = !isOnDay(s.date, null, {}), name = holidayOn(s.date)?.name;
  const why = s.today?.date === s.date ? (weekend ? `It is ${dayName(s.date)}.` : 'Leave today.') : mark === 'holiday' ? (name ? `Holiday, ${name}.` : 'Holiday today.') : mark === 'leave' || !weekend ? 'Leave today.' : `It is ${dayName(s.date)}, off by itself.`;
  return (
    <Frame tone="white" place="" chip={<DayChip s={s} light />} className="off">
      <Big size={134} wide={70}>OFF</Big>
      <Ln>{why} No alerts, no live checking, no location.</Ln>
      <Sm>It starts again by itself on {nextDay(s)}.</Sm>
      <Gap /><Strip view="off" />
      <Row col><BigBtn onClick={() => setSchedule(true)}>Start today</BigBtn><BigBtn kind="line" onClick={() => openPage({ name: 'days' })}>Open your days</BigBtn></Row>
    </Frame>
  );
}
/** Midnight to 5:00 on a working day. */
export function Night() {
  const s = useApp((x) => x), first = usualPlan({ tt: s.tt, date: s.date, settings: prefs(s), days: s.days })?.legs[0], note = dayNote(s);
  return (
    <Frame tone="stuck" pic={<Scene name="windownight" y={38} />} place="" chip={<DayChip s={s} />}>
      {first ? <BigTime min={first.dep - s.settings.leaveLeadMin}>leave home</BigTime> : <Big size={96}>NO TRAIN</Big>}
      <Ln>{first ? `Catch the ${fmt(first.dep)} from Khandeshwar, platform${NB}${orList(platformsOf(first))}.` : 'The timetable has no train to Digha Gaon this morning. Update it in Settings.'}</Ln>
      <Sm>{note ?? 'Live checking starts at 5:00.'}</Sm>
      <Gap /><Strip view="early" />
      <Row><BigBtn kind="line" onClick={() => setSchedule(false)}>Not today</BigBtn></Row>
    </Frame>
  );
}
