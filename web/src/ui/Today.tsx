import { recordFrom, travelled } from '../core/index.ts';
import { openPage, setSchedule } from '../state/actions.ts';
import { dayIsOn, isOn, tripOf, useApp, type State, type Trip } from '../state/store.ts';
import { Cards, QuietLines } from './Cards.tsx';
import { CalendarIcon, Switch } from './kit.tsx';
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
    // The phone has seen him at the station all the time: he did not travel, so there is nothing to show.
    if (!t || x.seen || !travelled(x, s.places)) return 'leave';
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
      <QuietLines s={s} view={view} />
      <Cards where="above" view={view} />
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
      <button type="button" className="brandbtn" aria-label={`GoLocal. ${longDate(s.date)}. Open your days`} onClick={() => openPage({ name: 'days' })}>
        <div className="brand">GoLocal</div><div className="brand-sub">{longDate(s.date)}<CalendarIcon /></div>
      </button>
      <Switch on={on} label="Today" onChange={setSchedule}
        aria={on ? `Today’s schedule is on. ${dayIsOn(s) ? 'Tap for leave today' : 'Tap to turn it off'}` : 'Schedule is off. Tap to start today'} />
    </header>
  );
}
