import { Component, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { save } from '../bridge.ts';
import { stationName } from '../core/index.ts';
import { cancelTrip, closeSheet, goBack, goTab, missed, stillAtStart, undo } from '../state/actions.ts';
import { tripOf, useApp, type Tab } from '../state/store.ts';
import { Sheet } from './kit.tsx';
import { LiveCheck } from './LiveCheck.tsx';
import { Platforms } from './Platforms.tsx';
import { Changes, NumberSheet, PlaceSheet, Settings, WidgetSheet } from './Settings.tsx';
import { TestBar, TestTime } from './TestTime.tsx';
import { Today, viewOf } from './Today.tsx';
import { calmTaps } from './taps.ts';
import { Trips, TripSheet } from './Trips.tsx';
import { mainLeg } from './text.ts';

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

export function App() {
  const s = useApp((x) => x), view = viewOf(s), page = s.page;
  const screen = page ? page.name : s.tab === 'today' ? view : s.tab;
  const box = useRef<HTMLElement>(null);
  useLayoutEffect(() => { box.current!.scrollTop = 0; }, [screen]);
  useEffect(calmTaps, []);
  return (
    <div className="app">
      <TestBar />
      <main className="scroll" ref={box}>
        <div className="screen" key={screen} data-screen={screen}>
          {page?.name === 'platforms' ? <Platforms station={page.station} /> : page?.name === 'live' ? <LiveCheck /> : page?.name === 'test' ? <TestTime />
            : page?.name === 'changes' ? <Changes onBack={goBack} /> : s.tab === 'today' ? <Today view={view} /> : s.tab === 'trips' ? <Trips /> : <Settings />}
        </div>
      </main>
      {s.snack && (
        <div className="snack" role="status" key={s.snack.id}>
          <div>{s.snack.text}</div>
          {s.snack.undo && <button type="button" onClick={undo}>Undo</button>}
        </div>
      )}
      <nav className="nav" aria-label="Main">
        <i style={{ transform: `translateX(${TABS.findIndex((t) => t.id === s.tab) * 100}%)` }} aria-hidden="true" />
        {TABS.map((t) => <button key={t.id} type="button" aria-current={t.id === s.tab ? 'page' : undefined} onClick={() => goTab(t.id)}>{t.name}</button>)}
      </nav>
      <Sheets />
    </div>
  );
}

function Sheets() {
  const sheet = useApp((s) => s.sheet);
  switch (sheet?.name) {
    case undefined: return null;
    case 'trip': return <TripSheet id={(sheet as { id: string }).id} />;
    case 'officePlace': return <PlaceSheet />;
    case 'widget': return <WidgetSheet />;
    case 'notOnTrain': return <WhereSheet />;
    default: return <NumberSheet name={sheet!.name as 'officeBy'} />;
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
      <button type="button" className="btn plain" onClick={closeSheet}>Close</button>
    </Sheet>
  );
}
