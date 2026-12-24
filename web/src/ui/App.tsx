import '../styles/now.css';
import { Component, lazy, Suspense, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { native, save } from '../bridge.ts';
import { stationName } from '../core/index.ts';
import { atStation, cancelTrip, closeSheet, missed, openAboard, stillAtStart, undo } from '../state/actions.ts';
import { goBack, goTab, isBusy, isLight, isRunning, momentOf, mustSee, openTrip, viewOf } from '../state/nav.ts';
import { tripOf, useApp, type Page, type State, type Tab } from '../state/store.ts';
import { Aboard } from './Aboard.tsx';
import { LineSheet } from './Cards.tsx';
import { CrowdPage } from './Crowd.tsx';
import { Days, DaySheet } from './Days.tsx';
import { Icon, type IconName } from './icons.tsx';
import { cx, Sheet } from './kit.tsx';
import { LiveCheck } from './LiveCheck.tsx';
import { Others } from './Others.tsx';
import { QuickerPage } from './Quicker.tsx';
import { Platforms } from './Platforms.tsx';
import {
  AlertsPage, BackupPage, BatteryPage, Changes, CheckPage, LocationPage, MessagesPage, NumberSheet, PassSheet, PlaceSheet, RestoreSheet, RulesPage, Settings, TimetablePage, UpdatePage, UpdateSheet, WidgetSheet, WorksPage,
} from './Settings.tsx';
import { ContactSheet, TellSheet } from './Tell.tsx';
import { TestBar, TestTime } from './TestTime.tsx';
import { OnTop, Quiet } from './now/kit.tsx';
import { inShort } from './now/Running.tsx';
import { calmTaps } from './taps.ts';
import { Today } from './Today.tsx';
import { Trips, TripSheet } from './Trips.tsx';

/** Map, trains, crowd and help: only loaded when he asks for it. */
const More = lazy(() => import('./more/More.tsx').then((m) => ({ default: m.More })));
const TABS: { id: Tab; name: string; icon: IconName }[] = [{ id: 'today', name: 'Today', icon: 'train' }, { id: 'trips', name: 'Trips', icon: 'list' }, { id: 'settings', name: 'Settings', icon: 'gear' }];

/** If a screen breaks he still gets a way on: the plan of today starts again, trips and settings stay. */
export class Safe extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <div className="app"><main className="scroll"><div className="head"><div className="brand">GoLocal</div></div>
        <section className="offcard"><h1>Something went wrong</h1><p>Your trips and settings are safe. Today’s plan starts again.</p>
          <button type="button" className="btn solid" onClick={() => { try { save('session', null); } catch (e) { console.error(e); } location.reload(); }}>Start again</button></section>
      </main></div>
    );
  }
}

function PageView({ page }: { page: Page }) {
  switch (page.name) {
    case 'platforms': return <Platforms station={page.station} />;
    case 'quicker': return <QuickerPage />;
    case 'others': return <Others tripId={page.tripId} />;
    case 'aboard': return <Aboard dir={page.dir} where={page.where} station={page.station} />;
    case 'live': return <LiveCheck />;
    case 'test': return <TestTime />;
    case 'changes': return <Changes onBack={goBack} />;
    case 'days': return <Days />;
    case 'crowd': return <CrowdPage />;
    case 'works': return <WorksPage />;
    case 'alerts': return <AlertsPage />;
    case 'location': return <LocationPage />;
    case 'rules': return <RulesPage />;
    case 'messages': return <MessagesPage />;
    case 'timetable': return <TimetablePage />;
    case 'backup': return <BackupPage />;
    case 'update': return <UpdatePage />;
    case 'battery': return <BatteryPage />;
    case 'check': return <CheckPage />;
  }
}

export function App() {
  const s = useApp((x) => x), view = viewOf(s), page = s.page;
  const today = !page && s.tab === 'today', moment = today ? momentOf(s, view) : '', screen = page ? page.name : today ? moment : s.tab, busy = today && isBusy(view, moment);
  const box = useRef<HTMLElement>(null);
  // A new screen starts at the top. Going back shows the place where he was.
  const kept = useRef<{ screen: string; top: number }[]>([]), depth = useRef(0), now = useRef({ screen, top: 0 });
  const level = page ? (function up(p: Page): number { return p.up ? 1 + up(p.up) : 1; })(page) : 0;
  useLayoutEffect(() => {
    if (level > depth.current) kept.current.push(now.current);
    const back = level < depth.current ? kept.current.splice(level)[0] : undefined;
    if (!level) kept.current = [];
    box.current!.scrollTop = back?.screen === screen ? back.top : 0;
    depth.current = level;
    now.current = { screen, top: box.current!.scrollTop };
  }, [screen, level]);
  useEffect(calmTaps, []);
  const call = today && !s.sheet && mustSee(s);
  useEffect(() => { if (call) openTrip(); }, [call]);
  // The clock and the battery of the phone stay readable on every colour.
  const theme = s.settings.theme, light = today && isLight(moment);
  useEffect(() => { native().systemBars(document.documentElement.dataset.theme === 'dark' || (today && !light)); }, [today, light, theme]);
  return (
    <div className={cx('app', today && 'bare', busy && 'busy', s.test && 'tested')}>
      <TestBar />
      <main className="scroll" ref={box} onScroll={(e) => { now.current.top = e.currentTarget.scrollTop; }}>
        <div className="screen" key={screen} data-screen={screen}>
          {page ? <PageView page={page} /> : today ? <OnTop.Provider value={busy}><Quiet.Provider value={!!s.sheet}><Today view={view} /></Quiet.Provider></OnTop.Provider> : s.tab === 'trips' ? <Trips /> : <Settings />}
        </div>
      </main>
      {s.snack && (
        <div className="snack" role="status" key={s.snack.id}>
          <div>{s.snack.text}</div>
          {s.snack.undo && <button type="button" onClick={undo}>Undo</button>}
        </div>
      )}
      {!today && isRunning(s) && <TripBar s={s} />}
      {!busy && <nav className="nav" aria-label="Main">
        {TABS.map((t) => <button key={t.id} type="button" aria-current={t.id === s.tab ? 'page' : undefined} onClick={() => goTab(t.id)}><i><Icon name={t.icon} size={24} /></i>{t.name}</button>)}
      </nav>}
      <Sheets />
    </div>
  );
}

/** On every other page while a trip runs: one tap and he is back in it. */
function TripBar({ s }: { s: State }) {
  const now = inShort(s, tripOf(s));
  return (
    <button type="button" className={cx('tripbar', `t-${now.tone}`)} onClick={openTrip} aria-label={`Your trip: ${now.word}. ${now.text}. Open it`}>
      <b>{now.word}</b><span className="num">{now.text}</span><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.200" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg>
    </button>
  );
}
function Sheets() {
  const sheet = useApp((s) => s.sheet);
  switch (sheet?.name) {
    case undefined: return null;
    case 'cards': return null; // the strip of the screen shows it
    case 'more': return <Suspense fallback={<div className="scrim" />}><More key={sheet.tab} tab={sheet.tab} onClose={closeSheet} /></Suspense>;
    case 'trip': return <TripSheet id={sheet.id} />;
    case 'officePlace': return <PlaceSheet />;
    case 'widget': return <WidgetSheet />;
    case 'notOnTrain': return <WhereSheet />;
    case 'day': return <DaySheet key={sheet.date} date={sheet.date} />;
    case 'contact': return <ContactSheet id={sheet.id} />;
    case 'restore': return <RestoreSheet backup={sheet.backup} />;
    case 'line': return <LineSheet />;
    case 'tell': return <TellSheet />;
    case 'pass': return <PassSheet />;
    case 'update': return <UpdateSheet />;
    default: return <NumberSheet name={sheet!.name} />;
  }
}

/** The app moves on by the clock. When it is wrong, he says where he is and gets a new plan from there. */
function WhereSheet() {
  const s = useApp((x) => x), t = tripOf(s), x = s.session;
  if (!x || x.done) return null;
  const home = x.dir === 'home', legs = t?.option.legs ?? [], away = t?.phase === 'ride1' || t?.phase === 'change' || t?.phase === 'ride2';
  // Where he changes, or the station he waits at now. The first station has a button of its own.
  const at = legs.length > 1 && away ? legs[legs.length - 1]!.from : null, start = home ? 'DIGH' : 'KLMG';
  const row = (text: string, go: () => void) => <button key={text} type="button" className="btn line" onClick={go}>{text}</button>;
  return (
    <Sheet title="Where are you now?" onClose={closeSheet}>
      <p>The steps follow the clock. Say where you are and it makes a new plan from there.</p>
      {row(home ? 'Still in office' : 'Still at home', home ? cancelTrip : () => stillAtStart(false))}
      {row(`At ${stationName(start)} station`, home ? atStation : () => stillAtStart(true))}
      {at && at !== start && row(`At ${stationName(at)} station`, missed)}
      {row('In another train', () => openAboard(x.dir))}
      <button type="button" className="btn plain" onClick={closeSheet}>Close</button>
    </Sheet>
  );
}
