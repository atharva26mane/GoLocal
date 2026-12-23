import { fmt, isScheduleOn, recordFrom, usualPlan } from '../core/index.ts';
import { native } from '../bridge.ts';
import { setSchedule } from '../state/actions.ts';
import { isOn, tripOf, useApp, type State, type Trip } from '../state/store.ts';
import { Switch } from './kit.tsx';
import { Choose } from './Choose.tsx';
import { Early, Leave, Off, PickHome, Reached } from './Leave.tsx';
import { OnTrain } from './OnTrain.tsx';
import { Plan } from './Plan.tsx';
import { longDate } from './text.ts';

export type View = 'off' | 'early' | 'leave' | 'pickhome' | 'choose' | 'plan' | 'train' | 'reached';
export function viewOf(s: State): View {
  if (!isOn(s)) return 'off';
  const x = s.session;
  if (!x) return s.now < 300 ? 'early' : 'leave';
  const t = tripOf(s);
  if (x.done) {
    if (!t || x.seen) return 'leave';
    // The office card makes room for "Going home?" after an hour.
    return x.dir === 'office' && (s.now >= 660 || s.now >= recordFrom(x, t.ev).reachedAt + 60) ? 'leave' : 'reached';
  }
  if (x.needChoice || !t) return x.dir === 'home' && !x.needChoice ? 'pickhome' : 'choose';
  return t.phase === 'ride2' ? 'train' : 'plan';
}

export function Today({ view }: { view: View }) {
  const s = useApp((x) => x), trip = tripOf(s);
  if (view === 'pickhome') return <PickHome />;
  return (
    <>
      <Head s={s} />
      {view !== 'off' && <Permission s={s} />}
      {view === 'off' ? <Off s={s} /> : view === 'early' ? <Early s={s} /> : view === 'choose' ? <Choose />
        : view === 'leave' ? <Leave /> : trip && <Running view={view} trip={trip} />}
    </>
  );
}
const Running = ({ view, trip }: { view: View; trip: Trip }) => (view === 'train' ? <OnTrain trip={trip} /> : view === 'reached' ? <Reached trip={trip} /> : <Plan trip={trip} />);

function Head({ s }: { s: State }) {
  const on = isOn(s);
  return (
    <header className="head">
      <div><div className="brand">GoLocal</div><div className="brand-sub">{longDate(s.date)}</div></div>
      <Switch on={on} label="Today" onChange={setSchedule}
        aria={on ? `Today’s schedule is on. ${isScheduleOn(s.date, null) ? 'Tap for leave today' : 'Tap to turn it off'}` : 'Schedule is off. Tap to start today'} />
    </header>
  );
}

function Permission({ s }: { s: State }) {
  if (!s.settings.alerts || (s.perms.notifications && s.perms.exactAlarms)) return null;
  const all = !s.perms.notifications, first = usualPlan({ tt: s.tt, date: s.date, settings: s.settings })?.legs[0];
  const t = first ? `the ${fmt(first.dep - s.settings.leaveLeadMin)} alert` : 'the alert';
  return (
    <section className="perm">
      <div><b>{all ? 'Alerts are not allowed' : 'Alerts can come late'}</b>{all ? `Allow them, or ${t} cannot ring.` : `Allow exact alarms, so ${t} rings on time.`}</div>
      <button type="button" className="btn solid" onClick={() => native().request(all ? 'notifications' : 'exactAlarms')}>Allow</button>
    </section>
  );
}
