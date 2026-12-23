import { useState } from 'react';
import { fmt, localDate, mapsUrl, stationName, usualPlan, type Settings as Prefs } from '../core/index.ts';
import { isAndroid, native } from '../bridge.ts';
import { closeSheet, openPage, openSheet, say, setSetting, updateTimetable } from '../state/actions.ts';
import { LIMITS } from '../state/saved.ts';
import { useApp, type SheetName, type State } from '../state/store.ts';
import { Seg, Sheet, Stepper, Switch, Title } from './kit.tsx';
import { fullDate, mins, shortDate } from './text.ts';

/** A saved moment (milliseconds or text) as "23 Dec 2026" and "6:04". */
function when(x: string | number | null | undefined): { date: string; day: string; time: string } | null {
  const d = x == null || x === '' ? null : new Date(x);
  return d && !Number.isNaN(d.getTime()) ? { date: fullDate(localDate(d)), day: shortDate(localDate(d)), time: fmt(d.getHours() * 60 + d.getMinutes()) } : null;
}
const firstDep = (s: State) => usualPlan({ tt: s.tt, date: s.date, settings: s.settings })?.legs[0]?.dep ?? 443;
const errorText = (e: string) => (e === 'offline' || e === 'timeout' ? 'No internet' : e === 'data' ? 'The new timetable looked wrong, so the old one stays' : 'The site did not answer');

export function Settings() {
  const s = useApp((x) => x), { settings: p, perms, sync } = s;
  const edit = (name: SheetName['name']) => () => openSheet({ name } as SheetName);
  const saved = when(s.tt.fetchedAt), ok = when(sync.lastOkAt), changes = sync.changes ?? [];
  const fix = (which: 'notifications' | 'exactAlarms' | 'battery') => () => native().request(which);
  const perm = (label: string, sub: string, good: boolean, which: 'notifications' | 'exactAlarms' | 'battery') => (
    <li>{good ? <div className="srow"><span>{label}<small>{sub}</small></span><span className="v">Allowed</span></div>
      : <button type="button" className="srow" onClick={fix(which)} aria-label={`${label}: not allowed. Fix`}><span>{label}<small>{sub}</small></span><span className="v warn">Fix</span></button>}</li>
  );
  const row = (label: string, value: string, name: SheetName['name'], sub?: string, long?: boolean) => (
    <li><button type="button" className="srow" onClick={edit(name)}><span>{label}{sub && <small>{sub}</small>}</span><span className={`v${long ? ' long' : ''}`}>{value}</span></button></li>
  );
  const alarmTest = () => {
    if (!perms.notifications) { say('Alerts are not allowed yet. Tap Fix first.'); return; }
    native().testAlert(); say('Test alert sent');
  };
  const widget = () => { if (native().pinWidget()) say('Say yes on the phone to add it'); else openSheet({ name: 'widget' }); };
  return (
    <>
      <Title title="Settings" />
      <h2 className="sec first">Theme</h2>
      <div className="group"><div className="pad6">
        <Seg label="Theme" value={p.theme} onChange={(v) => setSetting('theme', v)} options={[{ v: 'light', n: 'Light' }, { v: 'dark', n: 'Dark' }, { v: 'phone', n: 'Same as phone' }]} />
      </div></div>

      <h2 className="sec">{p.vibrate ? 'Alerts, with vibration' : 'Alerts'}</h2>
      <ul className="group">
        {row('Leave home', fmt(firstDep(s) - p.leaveLeadMin), 'leaveLeadMin')}
        <li><div className="srow"><span>My train is late by</span>
          <Seg label="My train is late by" value={p.lateAlertMin} onChange={(v) => setSetting('lateAlertMin', v)} options={[{ v: 5, n: '5 min' }, { v: 10, n: '10 min' }]} /></div></li>
        <li><div className="srow"><span>Alerts</span><Switch on={p.alerts} aria="Alerts" onChange={(v) => setSetting('alerts', v)} /></div></li>
        <li><div className="srow"><span>Vibration</span><Switch on={p.vibrate} aria="Vibration" onChange={(v) => { setSetting('vibrate', v); if (v) native().vibrate(10); }} /></div></li>
        <li><button type="button" className="srow" onClick={alarmTest}><span>Send a test alert</span><span className="v">Send</span></button></li>
      </ul>

      <h2 className="sec">My rules</h2>
      <ul className="group">
        {row('Reach office by', fmt(p.officeBy), 'officeBy')}
        {row('Digha Gaon to office', mins(p.digToOfficeMin), 'digToOfficeMin')}
        {row('Khandeshwar to home', mins(p.homeWalkMin), 'homeWalkMin')}
        {row('Time needed to change trains', mins(p.changeMin), 'changeMin')}
        {row('Office place', p.officePlace, 'officePlace', 'For Google Maps', true)}
      </ul>

      <h2 className="sec">Timetable</h2>
      <ul className="group">
        <li><div className="srow"><span>Saved in the phone<small>Works without internet</small></span><span className="v">{saved?.date ?? 'Yes'}</span></div></li>
        <li><button type="button" className="srow" disabled={s.syncing} onClick={() => updateTimetable(true)}>
          <span>Update now<small>{s.syncing ? 'Getting the new timetable' : sync.error ? `${errorText(sync.error)}${ok ? `. Last update ${ok.day}, ${ok.time}` : ''}` : ok ? `Last update ${ok.day}, ${ok.time}` : 'Updates by itself every morning'}</small></span>
          <span className="v">{s.syncing ? 'Wait' : 'Update'}</span></button></li>
        <li><button type="button" className="srow" onClick={() => openPage({ name: 'changes' })}><span>Changes to my trains</span><span className="v">{changes.length || 'None'}</span></button></li>
      </ul>

      <h2 className="sec">Phone</h2>
      <ul className="group">
        {perm('Notifications', 'For every alert', perms.notifications, 'notifications')}
        {perm('Exact alarms', 'So alerts ring on time', perms.exactAlarms, 'exactAlarms')}
        {perm('Run in background', 'So the phone does not stop alerts', perms.battery, 'battery')}
        <li><button type="button" className="srow" onClick={widget}><span>Home screen widget<small>Schedule on or off with one tap</small></span><span className="v">Add widget</span></button></li>
      </ul>

      <h2 className="sec">Check the app</h2>
      <ul className="group">
        <li><button type="button" className="srow" onClick={() => openPage({ name: 'live' })}><span>Check live trains<small>Trains running now</small></span><span className="v">Open</span></button></li>
        <li><button type="button" className="srow" onClick={() => openPage({ name: 'test' })}><span>Try another time<small>See any screen without waiting</small></span><span className="v">Open</span></button></li>
      </ul>
      {isAndroid() && <p className="note">GoLocal {native().version()}</p>}
    </>
  );
}

type Num = 'leaveLeadMin' | 'officeBy' | 'digToOfficeMin' | 'homeWalkMin' | 'changeMin';
const NUM: Record<Num, { title: string; text: string; step: number }> = {
  leaveLeadMin: { title: 'Leave home', text: 'The alert rings at this time. It moves with your train when the timetable changes.', step: 1 },
  officeBy: { title: 'Reach office by', text: 'Trains that reach later are shown as late.', step: 5 },
  digToOfficeMin: { title: 'Digha Gaon to office', text: 'Your walk from the station to office, and back in the evening.', step: 1 },
  homeWalkMin: { title: 'Khandeshwar to home', text: 'Your walk from the station to home.', step: 1 },
  changeMin: { title: 'Time needed to change trains', text: 'A change shorter than this is never shown.', step: 1 },
};
export function NumberSheet({ name }: { name: Num }) {
  const s = useApp((x) => x), v = s.settings[name], d = { ...NUM[name], ...LIMITS[name] };
  // Leaving earlier means more minutes before the train, so this one runs the other way.
  const back = name === 'leaveLeadMin' ? -1 : 1, time = name === 'leaveLeadMin' || name === 'officeBy';
  const text = name === 'leaveLeadMin' ? fmt(firstDep(s) - v) : name === 'officeBy' ? fmt(v) : mins(v);
  const put = (n: number) => setSetting(name, Math.min(d.max, Math.max(d.min, n)) as Prefs[Num]);
  const less = v - d.step * back, more = v + d.step * back, fits = (n: number) => n >= d.min && n <= d.max;
  return (
    <Sheet title={d.title} onClose={closeSheet}>
      <p>{d.text}</p>
      <Stepper text={text} canLess={fits(less)} canMore={fits(more)} less={() => put(less)} more={() => put(more)}
        lessLabel={time ? `${d.step} min earlier` : 'Less'} moreLabel={time ? `${d.step} min later` : 'More'} />
      {name === 'leaveLeadMin' && <p>{mins(v)} before the {fmt(firstDep(s))} from Khandeshwar.</p>}
      <button type="button" className="btn solid" onClick={closeSheet}>Done</button>
    </Sheet>
  );
}
export function PlaceSheet() {
  const settings = useApp((s) => s.settings);
  const [text, setText] = useState(settings.officePlace);
  const done = () => { const v = text.trim(); if (v) setSetting('officePlace', v); closeSheet(); };
  return (
    <Sheet title="Office place" onClose={closeSheet}>
      <form onSubmit={(e) => { e.preventDefault(); done(); }} className="sheetform">
        <label className="field">Name or address, as you would search it in Google Maps
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={160} autoComplete="off" enterKeyHint="done" />
        </label>
        <button type="button" className="btn line" disabled={!text.trim()} onClick={() => native().openUrl(mapsUrl({ ...settings, officePlace: text }))}>Try it in Google Maps</button>
        <button type="submit" className="btn solid" disabled={!text.trim()}>Save</button>
      </form>
    </Sheet>
  );
}
export function WidgetSheet() {
  return (
    <Sheet title="Home screen widget" onClose={closeSheet}>
      <p>Press and hold an empty place on the home screen. Tap Widgets, find GoLocal, and drag it out.</p>
      <button type="button" className="btn solid" onClick={closeSheet}>OK</button>
    </Sheet>
  );
}

export function Changes({ onBack }: { onBack: () => void }) {
  const list = useApp((s) => s.sync).changes ?? []; // not `?? []` inside: a new list every time never comes to rest
  return (
    <>
      <Title title="Changes to my trains" onBack={onBack} />
      {list.length ? (
        <ul className="group">{list.map((c, i) => (
          <li key={i}><div className="srow"><span>{fmt(c.oldDep)} from {stationName(c.from)}<small>{when(c.at)?.date ?? ''}</small></span>
            <span className={`v${c.newDep == null ? ' warn' : ''}`}>{c.newDep == null ? 'Not running' : `Now ${fmt(c.newDep)}`}</span></div></li>
        ))}</ul>
      ) : <section className="offcard"><h1>No changes</h1><p>When one of your usual trains gets a new time, you get an alert and it is listed here.</p></section>}
    </>
  );
}
