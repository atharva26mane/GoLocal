/**
 * The small cards of Today. Never more than two, in this order: what can cost him his train comes first, the rest waits
 * until there is room.
 *   1 Did you miss it   2 No sign of your train   3 Alerts are not allowed   4 Block on his line   5 Is the office closed
 *   6 Live status is broken   7 Old timetable   8 Train pass   9 New version
 * One of the first three may stand above the big step, all others under it, so that the step stays near the top.
 */
import { fmt, healthText, holidayQuestion, lineText, passText, stationName, usualPlan, watchWeek, type LineInfo } from '../core/index.ts';
import { native } from '../bridge.ts';
import { answerHoliday, closeSheet, hideNotice, itComes, missedTrain, onIt, openPage, openSheet, say, updateTimetable } from '../state/actions.ts';
import { news, tryAgain } from '../state/live.ts';
import { addDays, lineNow, lostTrain, newVersion, oldTimetable, passOf, prefsOf, stillThere, useApp, type State } from '../state/store.ts';
import { Chevron, Notice, Sheet } from './kit.tsx';
import type { View } from './Today.tsx';
import { cap, dayName, lateText, whenDay } from './text.ts';

export type CardId = 'call' | 'place' | 'sign' | 'perm' | 'notice' | 'holiday' | 'live' | 'timetable' | 'pass' | 'update';
const ABOVE: CardId[] = ['call', 'place', 'sign', 'perm'];
const MAX = 2;

const freshNotice = (s: State) => lineNow(s)?.notices.find((n) => !s.noticeSeen.includes(n.id));
/** The cards that have something to say, the most important first. */
export function cardsOf(s: State, view: View): CardId[] {
  if (view === 'pickhome') return [];
  const on = view !== 'off', busy = view === 'choose', all: [CardId, boolean][] = [
    ['call', on && s.test?.show === 'call'],
    ['place', on && !!stillThere(s)],
    ['sign', on && !!lostTrain(s)],
    ['perm', on && s.settings.alerts && !(s.perms.notifications && s.perms.exactAlarms)],
    ['notice', on && !!freshNotice(s)],
    ['holiday', !busy && !!holidayQuestion(s.date, s.days, s.asked)],
    ['live', on && !busy && !!healthText(s.health, s.date)],
    ['timetable', on && !busy && !!oldTimetable(s.sync.lastOkAt, s.date, s.days)],
    ['pass', !busy && !!passText(passOf(s), s.date)],
    ['update', !busy && !!newVersion(s)],
  ];
  return all.filter(([, show]) => show).map(([id]) => id).slice(0, MAX);
}
export function Cards({ where, view }: { where: 'above' | 'below'; view: View }) {
  const s = useApp((x) => x), all = cardsOf(s, view), top = ABOVE.includes(all[0]!) ? 1 : 0;
  const list = where === 'above' ? all.slice(0, top) : all.slice(top);
  return list.length ? <div className={`asks ${where}`}>{list.map((id) => <One key={id} id={id} s={s} />)}</div> : null;
}

function One({ id, s }: { id: CardId; s: State }) {
  switch (id) {
    case 'call': {
      const day = watchWeek({ session: null, tt: s.tt, date: s.date, settings: s.settings, days: s.days, today: null, health: s.health, now: 420 }).days.find((d) => d.date === s.date), first = day?.legs[0];
      return first ? <Notice id={id} title={`Last call for the ${fmt(first.dep)}`} text={`${day.next ? `Leave now, or take the ${fmt(day.next.dep)}.` : 'Leave now.'} This is how the second alert reads.`} /> : null;
    }
    case 'place': {
      const { leg } = stillThere(s)!;
      return (
        <Notice id={id} hot title={`Did you miss the ${fmt(leg.dep)}?`} text={`You still seem to be near ${stationName(leg.from)}.`}>
          <button type="button" className="btn dark" onClick={() => missedTrain(leg.tripId)}>Missed it</button>
          <button type="button" className="btn edge" onClick={onIt}>I’m on it</button>
        </Notice>
      );
    }
    case 'sign': {
      const leg = lostTrain(s)!;
      return (
        <Notice id={id} hot title={`No sign of your ${fmt(leg.dep)}`} text="Other trains are reporting, this one is not. Look at the indicator.">
          <button type="button" className="btn dark" onClick={() => openPage({ name: 'others', tripId: leg.tripId })}>Show other trains</button>
          <button type="button" className="btn edge" onClick={() => itComes(leg)}>It is coming</button>
        </Notice>
      );
    }
    case 'perm': return <Permission s={s} />;
    case 'notice': {
      const n = freshNotice(s)!;
      return (
        <Notice id={id} title="Block notice for your line" text={n.title}>
          <button type="button" className="btn soft" onClick={() => openSheet({ name: 'line' })}>Read it</button>
          <button type="button" className="btn soft" onClick={() => hideNotice(n.id)}>Hide</button>
        </Notice>
      );
    }
    case 'holiday': {
      const h = holidayQuestion(s.date, s.days, s.asked)!;
      return (
        <Notice id={id} title={`${whenDay(h.date, s.date)} is ${h.name}`} text={`Is your office closed?${h.approx ? ' The date may change.' : ''}`}>
          <button type="button" className="btn soft" onClick={() => answerHoliday(h.date, true)}>Closed</button>
          <button type="button" className="btn soft" onClick={() => answerHoliday(h.date, false)}>Open</button>
        </Notice>
      );
    }
    case 'live': {
      const text = healthText(s.health, s.date)!, i = text.indexOf('. ');
      return (
        <Notice id={id} title={i > 0 ? text.slice(0, i) : text} text={i > 0 ? text.slice(i + 2) : 'Times are from the timetable.'}>
          <button type="button" className="btn soft" onClick={() => void tryAgain().then((ok) => say(ok ? 'Live status works again' : 'Still no live status'))}>Try again</button>
        </Notice>
      );
    }
    case 'timetable': {
      const from = oldTimetable(s.sync.lastOkAt, s.date, s.days)!;
      return (
        <Notice id={id} title="The timetable is not new" text={`Last update on ${whenDay(from, s.date).replace(/^Yesterday$/, dayName(from))}.`}>
          <button type="button" className="btn soft" disabled={s.syncing} onClick={() => updateTimetable(true)}>{s.syncing ? 'Wait' : 'Update'}</button>
        </Notice>
      );
    }
    case 'pass': return (
      <Notice id={id} title={passText(passOf(s), s.date)!.replace(/\.$/, '')}>
        <button type="button" className="btn soft" onClick={() => openSheet({ name: 'pass' })}>Renewed</button>
      </Notice>
    );
    case 'update': return (
      <Notice id={id} title={`GoLocal ${newVersion(s)!.versionName} is ready`}>
        <button type="button" className="btn soft" onClick={() => openSheet({ name: 'update' })}>See</button>
      </Notice>
    );
  }
}

function Permission({ s }: { s: State }) {
  const all = !s.perms.notifications, first = usualPlan({ tt: s.tt, date: s.date, settings: prefsOf(s.settings, s.days, s.date), days: s.days })?.legs[0];
  const t = first ? `the ${fmt(first.dep - s.settings.leaveLeadMin)} alert` : 'the alert';
  return (
    <section className="perm" data-card="perm">
      <div><b>{all ? 'Alerts are not allowed' : 'Alerts can come late'}</b>{all ? `Allow them, or ${t} cannot ring.` : `Allow exact alarms, so ${t} rings on time.`}</div>
      <button type="button" className="btn solid" onClick={() => native().request(all ? 'notifications' : 'exactAlarms')}>Allow</button>
    </section>
  );
}

/* ---------- quiet lines under the header ---------- */
const place = (s: State, date: string, day: string, before: boolean): string | null => {
  const m = s.days[date];
  if (m?.kind === 'leave') return `${day}: leave, no alerts`;
  if (m?.kind === 'holiday') return `${day}: holiday, no alerts`;
  if (m?.officeBy == null) return null;
  const p = prefsOf(s.settings, s.days, date), first = usualPlan({ tt: s.tt, date, settings: p, days: s.days })?.legs[0];
  return `${day}: reach office by ${fmt(m.officeBy)}${first && before ? `, leave home ${fmt(first.dep - p.leaveLeadMin)}` : ''}`;
};
/** "Harbour line 22 min late". Nothing when the lines run normally. */
export function LineLate({ s }: { s: State }) {
  const line = lineNow(s), late = line && lineText(line);
  return late ? <button type="button" className="lineinfo" onClick={() => openSheet({ name: 'line' })}><span>{late}</span><Chevron /></button> : null;
}
export function QuietLines({ s, view }: { s: State; view: View }) {
  const next = addDays(s.date, 1), day = s.now >= 900 ? place(s, next, 'Tomorrow', true) : view !== 'off' && s.now < 660 ? place(s, s.date, 'Today', s.now <= 430) : null;
  return (
    <>
      {view !== 'off' && <LineLate s={s} />}
      {day && <p className="dayline num">{day}</p>}
    </>
  );
}

/** How his lines run, the time of that status, and the notices of today. */
export function LineSheet() {
  const s = useApp((x) => x), i = lineNow(s);
  const row = (name: string, sub: string, n: number | null) => (
    <div><dt>{name}<small>{sub}</small></dt><dd className={n != null && n >= 10 ? 'late' : undefined}>{n == null ? 'Not known' : cap(lateText(n))}</dd></div>
  );
  const at = (ms: number) => { const d = new Date(ms); return fmt(d.getHours() * 60 + d.getMinutes()); };
  const known = i && (i.harbourUp != null || i.harbourDown != null || i.thane != null || i.stopped);
  return (
    <Sheet title="Your lines now" onClose={closeSheet}>
      {s.lineBusy && !i ? <p role="status">Asking for the status</p> : !i ? <p>No status now. Your own trains are still checked one by one.</p> : (
        <>
          {i.stopped && <p className="warntext">Trains on the Harbour line are stopped or cancelled.</p>}
          {known ? (
            <dl className="facts">{row('Harbour line', 'Panvel to CSMT', i.harbourUp)}{row('Harbour line', 'CSMT to Panvel', i.harbourDown)}{row('Thane line', 'From trains running now', i.thane)}</dl>
          ) : <p>No status of the lines now.</p>}
          {i.at > 0 && <p>Status of {at(i.at)}.</p>}
          {i.notices.map((n) => <Article key={n.id} n={n} />)}
        </>
      )}
      <div className="btns">
        <button type="button" className="btn mute" disabled={s.lineBusy || !!s.test} onClick={() => void news(true)}>{s.lineBusy ? 'Wait' : 'Ask again'}</button>
        <button type="button" className="btn solid" onClick={closeSheet}>Close</button>
      </div>
    </Sheet>
  );
}
const Article = ({ n }: { n: LineInfo['notices'][number] }) => <article className="article"><h3>{n.title}</h3>{n.text && <p>{n.text}</p>}</article>;
