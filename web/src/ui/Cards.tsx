/**
 * The small cards of Today. Never more than two, in this order: what can cost him his train comes first, the rest waits
 * until there is room.
 *   1 Did you miss it   2 No sign of your train   3 Alerts are not allowed   4 Block on his line   5 Is the office closed
 *   6 Live status is broken   7 Old timetable   8 Train pass   9 New version
 * The trip screens show them as one slim strip (cardLine), a tap opens the full ones (CardView).
 */
import { fmt, healthText, holidayQuestion, passText, stationName, usualPlan, watchWeek, type LineInfo } from '../core/index.ts';
import { native } from '../bridge.ts';
import { answerHoliday, closeSheet, hideNotice, itComes, missedTrain, onIt, openPage, openSheet, say, updateTimetable } from '../state/actions.ts';
import { news, tryAgain } from '../state/live.ts';
import { lineNow, lostTrain, newVersion, oldTimetable, passOf, prefsOf, stillThere, useApp, type State } from '../state/store.ts';
import { Notice, Sheet } from './kit.tsx';
import type { View } from '../state/nav.ts';
import { cap, dayName, lateText, whenDay } from './text.ts';

export type CardId = 'call' | 'place' | 'sign' | 'perm' | 'notice' | 'holiday' | 'live' | 'timetable' | 'pass' | 'update';
const MAX = 2;

const freshNotice = (s: State) => lineNow(s)?.notices.find((n) => !s.noticeSeen.includes(n.id));
/** The cards that have something to say, the most important first. */
export function cardsOf(s: State, view: View): CardId[] {
  if (view === 'pickhome') return [];
  // On the main screens of a trip or of a stopped one: only what is about the app, not about a train.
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
/** The full card, for the place where the slim strip opens it. */
export const CardView = ({ id }: { id: CardId }) => <One id={id} s={useApp((x) => x)} />;
/** The same card in one short line. `hot`: it is about the train he is waiting for now. */
export function cardLine(id: CardId, s: State): { title: string; hot: boolean } {
  switch (id) {
    case 'call': return { title: 'Last call for your train', hot: false };
    case 'place': return { title: `Did you miss the ${fmt(stillThere(s)?.leg.dep ?? NaN)}?`, hot: true };
    case 'sign': return { title: `No sign of your ${fmt(lostTrain(s)?.dep ?? NaN)}`, hot: true };
    case 'perm': return { title: s.perms.notifications ? 'Alerts can come late' : 'Alerts are not allowed', hot: false };
    case 'notice': return { title: 'Block notice for your line', hot: false };
    case 'holiday': { const h = holidayQuestion(s.date, s.days, s.asked); return { title: h ? `${whenDay(h.date, s.date)} is ${h.name}` : 'Is your office closed?', hot: false }; }
    case 'live': return { title: healthText(s.health, s.date)?.split('. ')[0] ?? 'No live status', hot: false };
    case 'timetable': return { title: 'The timetable is not new', hot: false };
    case 'pass': return { title: passText(passOf(s), s.date)?.replace(/\.$/, '') ?? 'Train pass', hot: false };
    case 'update': return { title: `GoLocal ${newVersion(s)?.versionName ?? ''} is ready`, hot: false };
  }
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
