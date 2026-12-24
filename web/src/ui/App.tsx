import '../styles/now.css';
import { Component, lazy, Suspense, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { native, save } from '../bridge.ts';
import { stationName } from '../core/index.ts';
import { cancelTrip, closeSheet, goBack, goTab, missed, openAboard, stillAtStart, undo } from '../state/actions.ts';
import { tripOf, useApp, type Page, type Tab } from '../state/store.ts';
import { Aboard } from './Aboard.tsx';
import { LineSheet } from './Cards.tsx';
import { CrowdPage } from './Crowd.tsx';
import { Days, DaySheet } from './Days.tsx';
import { cx, Sheet } from './kit.tsx';
import { LiveCheck } from './LiveCheck.tsx';
import { Others } from './Others.tsx';
import { Platforms } from './Platforms.tsx';
import {
  AlertsPage, BackupPage, BatteryPage, Changes, CheckPage, LocationPage, MessagesPage, NumberSheet, PassSheet, PlaceSheet, RestoreSheet, RulesPage, Settings, TimetablePage, UpdatePage, UpdateSheet, WidgetSheet, WorksPage,
} from './Settings.tsx';
import { ContactSheet, TellSheet } from './Tell.tsx';
import { TestBar, TestTime } from './TestTime.tsx';
import { Quiet } from './now/kit.tsx';
import { isBusy, isLight, momentOf, Today, viewOf } from './Today.tsx';
import { calmTaps } from './taps.ts';
import { Trips, TripSheet } from './Trips.tsx';
import { mainLeg } from './text.ts';

/** Map, trains, crowd and help: only loaded when he asks for it. */
const More = lazy(() => import('./more/More.tsx').then((m) => ({ default: m.More })));
const TABS: { id: Tab; name: string }[] = [{ id: 'today', name: 'Today' }, { id: 'trips', name: 'Trips' }, { id: 'settings', name: 'Settings' }];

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
  const today = !page && s.tab === 'today', moment = today ? momentOf(s, view) : '', screen = page ? page.name : today ? moment : s.tab, busy = today && isBusy(view);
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
  // The clock and the battery of the phone stay readable on every colour.
  const theme = s.settings.theme, light = today && isLight(moment);
  useEffect(() => { native().systemBars(document.documentElement.dataset.theme === 'dark' || (today && !light)); }, [today, light, theme]);
  return (
    <div className={cx('app', today && 'bare', busy && 'busy', s.test && 'tested')}>
      <TestBar />
      <main className="scroll" ref={box} onScroll={(e) => { now.current.top = e.currentTarget.scrollTop; }}>
        <div className="screen" key={screen} data-screen={screen}>
          {page ? <PageView page={page} /> : today ? <Quiet.Provider value={!!s.sheet}><Today view={view} /></Quiet.Provider> : s.tab === 'trips' ? <Trips /> : <Settings />}
        </div>
      </main>
      {s.snack && (
        <div className="snack" role="status" key={s.snack.id}>
          <div>{s.snack.text}</div>
          {s.snack.undo && <button type="button" onClick={undo}>Undo</button>}
        </div>
      )}
      {!busy && <nav className="nav" aria-label="Main">
        <i style={{ transform: `translateX(${TABS.findIndex((t) => t.id === s.tab) * 100}%)` }} aria-hidden="true" />
        {TABS.map((t) => <button key={t.id} type="button" aria-current={t.id === s.tab ? 'page' : undefined} onClick={() => goTab(t.id)}>{t.name}</button>)}
      </nav>}
      <Sheets />
    </div>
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

/** The app moves on by the clock. When it is wrong, he says where he is. */
function WhereSheet() {
  const s = useApp((x) => x), t = tripOf(s);
  if (!t) return null;
  const home = t.option.dir === 'home', leg = t.phase === 'ride1' ? t.option.legs[0]! : mainLeg(t.option), at = stationName(leg.from);
  const station = <button type="button" className="btn line" onClick={missed}>At {at} station</button>;
  return (
    <Sheet title="Where are you now?" onClose={closeSheet}>
      <p>The steps follow the clock. Tell the app where you are and it makes a new plan.</p>
      {home ? <><button type="button" className="btn line" onClick={cancelTrip}>Still in office</button>{station}</> : (
        <>
          <button type="button" className="btn line" onClick={() => stillAtStart(false)}>Still at home</button>
          {leg.from !== 'KLMG' && <button type="button" className="btn line" onClick={() => stillAtStart(true)}>At Khandeshwar station</button>}
          {station}
        </>
      )}
      <button type="button" className="btn line" onClick={() => openAboard(t.option.dir)}>In another train</button>
      <button type="button" className="btn plain" onClick={closeSheet}>Close</button>
    </Sheet>
  );
}
