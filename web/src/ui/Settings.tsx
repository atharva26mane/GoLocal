import { useState } from 'react';
import '../styles/more.css';
import { fmt, localDate, mapsUrl, passText, stationName, usualPlan, type AlertId, type Backup, type Settings as Prefs, type Sound, type Wake } from '../core/index.ts';
import { isAndroid, native } from '../bridge.ts';
import { closeSheet, installUpdate, lookForUpdate, openPage, openSheet, pickBackup, restore, saveBackup, say, setPass, setSetting, updateTimetable } from '../state/actions.ts';
import { goBack } from '../state/nav.ts';
import { LIMITS, readWakes } from '../state/saved.ts';
import { prefs, getState, newVersion, passOf, useApp, type SettingsPage, type State } from '../state/store.ts';
import { marksAhead } from './Days.tsx';
import { Choice, NavRow, Notice, Seg, Sheet, Stepper, SwitchRow, Title } from './kit.tsx';
import { KINDS, nameOf } from './Tell.tsx';
import { fullDate, mins, NB, shortDate, sizeText } from './text.ts';

/** A saved moment (milliseconds or text) as "23 Dec 2026" and "6:04". */
function when(x: string | number | null | undefined): { date: string; day: string; time: string } | null {
  const d = x == null || x === '' ? null : new Date(x);
  return d && !Number.isNaN(d.getTime()) ? { date: fullDate(localDate(d)), day: shortDate(localDate(d)), time: fmt(d.getHours() * 60 + d.getMinutes()) } : null;
}
const firstDep = (s: State) => usualPlan({ tt: s.tt, date: s.date, settings: s.settings })?.legs[0]?.dep ?? 443;
/** Never later than the alert to leave home. */
const startOf = (s: State) => Math.max(s.settings.wakeBeforeMin, s.settings.leaveLeadMin);
const errorText = (e: string) => (e === 'offline' || e === 'timeout' ? 'No internet' : e === 'data' ? 'The new timetable looked wrong, so the old one stays' : 'The site did not answer');
const edit = (name: 'leaveLeadMin' | 'officeBy' | 'digToOfficeMin' | 'homeWalkMin' | 'changeMin' | 'wakeBeforeMin' | 'morningUntil' | 'officePlace' | 'pass') => () => openSheet({ name });
const open = (name: SettingsPage | 'days' | 'live' | 'test' | 'changes') => () => openPage({ name });
const Row = ({ label, value, onClick, sub }: { label: string; value: string; onClick: () => void; sub?: string }) => (
  <li><button type="button" className="srow" onClick={onClick}><span>{label}{sub && <small>{sub}</small>}</span><span className="v">{value}</span></button></li>
);
const Fact = ({ label, value, sub }: { label: string; value: string; sub?: string }) => <li><div className="srow"><span>{label}{sub && <small>{sub}</small>}</span><span className="v plain">{value}</span></div></li>;
const Perm = ({ label, sub, good, which }: { label: string; sub: string; good: boolean; which: 'notifications' | 'exactAlarms' | 'battery' }) => (
  <li>{good ? <div className="srow"><span>{label}<small>{sub}</small></span><span className="v">Allowed</span></div>
    : <button type="button" className="srow" onClick={() => native().request(which)} aria-label={`${label}: not allowed. Fix`}><span>{label}<small>{sub}</small></span><span className="v warn">Fix</span></button>}</li>
);
const LOCATION = { off: 'Off', open: 'App open', always: 'Also closed' };

/** The main list: what is set now, and one tap to change it. */
export function Settings() {
  const s = useApp((x) => x), { settings: p, perms, sync } = s, marks = marksAhead(s), numbers = s.contacts.filter((c) => c.phone).length;
  const broken = p.alerts && !(perms.notifications && perms.exactAlarms && perms.battery), noPlace = p.location !== 'off' && !(perms.location === 'always' || (perms.location === 'open' && p.location === 'open'));
  const ready = newVersion(s), ended = !!passText(p.passUntil, s.date);
  return (
    <>
      <Title title="Settings" />
      <h2 className="sec first">Theme</h2>
      <div className="group"><div className="pad6">
        <Seg label="Theme" value={p.theme} onChange={(v) => setSetting('theme', v)} options={[{ v: 'light', n: 'Light' }, { v: 'dark', n: 'Dark' }, { v: 'phone', n: 'Same as phone' }]} />
      </div></div>

      <h2 className="sec">Your day</h2>
      <ul className="group">
        <NavRow icon="days" label="Days" sub="Leave, holidays, office time" value={marks ? `${marks} marked` : undefined} onClick={open('days')} />
        <NavRow icon="clock" tone="yellow" label="When GoLocal works" sub={`Mornings ${fmt(firstDep(s) - startOf(s))} to ${fmt(p.morningUntil)}`} onClick={open('works')} />
        <NavRow icon="bell" tone="red" label="Alerts" sub={p.alerts ? `Leave home at ${fmt(firstDep(s) - p.leaveLeadMin)}` : 'Off'} value={broken ? 'Fix' : undefined} warn onClick={open('alerts')} />
        <NavRow icon="gear" tone="purple" label="My rules" sub={`Reach office by ${fmt(p.officeBy)}`} onClick={open('rules')} />
      </ul>

      <h2 className="sec">On the way</h2>
      <ul className="group">
        <NavRow icon="pin" tone="green" label="Location" sub="Notice when I miss a train" value={noPlace ? 'Fix' : LOCATION[p.location]} warn={noPlace} onClick={open('location')} />
        <NavRow icon="tell" tone="orange" label="Messages" sub="Office, home and a friend" value={numbers ? `${numbers} of 3` : undefined} onClick={open('messages')} />
        <NavRow icon="ticket" tone="navy" label="Train pass" sub="Valid until" value={p.passUntil ? fullDate(p.passUntil) : 'Not set'} warn={ended} onClick={edit('pass')} />
      </ul>

      <h2 className="sec">The app</h2>
      <ul className="group">
        <NavRow icon="table" label="Timetable" sub={sync.error ? errorText(sync.error) : `From ${when(s.tt.fetchedAt)?.date ?? 'the app'}`} onClick={open('timetable')} />
        <NavRow icon="save" tone="green" label="Backup" sub="Save trips and settings" onClick={open('backup')} />
        <NavRow icon="update" tone="purple" label="App update" sub={isAndroid() ? `This is ${native().version()}` : undefined} value={ready ? `${ready.versionName} is ready` : undefined} onClick={open('update')} />
        <NavRow icon="battery" tone="yellow" label="Battery" sub="When GoLocal woke up" onClick={open('battery')} />
        <NavRow icon="check" tone="orange" label="Check the app" sub="Live trains, other times, test alert" onClick={open('check')} />
      </ul>
    </>
  );
}

export function WorksPage() {
  const s = useApp((x) => x), p = s.settings, marks = marksAhead(s);
  return (
    <>
      <Title title="When GoLocal works" onBack={goBack} />
      <p className="lead">Outside these times it sleeps: no alerts, no internet, no location. In the office and at home it is shut, until you open it.</p>
      <h2 className="sec">Morning, on working days</h2>
      <ul className="group">
        <Row label="Starts at" value={fmt(firstDep(s) - startOf(s))} onClick={edit('wakeBeforeMin')} sub={`${startOf(s)} min before the ${fmt(firstDep(s))}`} />
        <Row label="Stops at the latest" value={fmt(p.morningUntil)} onClick={edit('morningUntil')} sub="Earlier when you have got down" />
      </ul>
      <h2 className="sec">Evening</h2>
      <ul className="group"><Fact label="Starts" value="After “I’m leaving”" /><Fact label="Stops" value="When you are home" sub="2 h 30 min later at most" /></ul>
      <h2 className="sec">Days off</h2>
      <ul className="group">
        <NavRow label="Days" sub="Weekends are off by themselves" value={marks ? `${marks} marked` : undefined} onClick={open('days')} />
        <Row label="Home screen widget" sub="Today on or off with one tap" value="Add widget" onClick={() => { if (native().pinWidget()) say('Say yes on the phone to add it'); else openSheet({ name: 'widget' }); }} />
      </ul>
    </>
  );
}

const sendTest = (id?: AlertId) => {
  if (!getState().perms.notifications) { say('Alerts are not allowed yet. Tap Fix first.'); return; }
  native().testAlert(id); say('Test alert sent');
};
const SOUNDS: { v: Sound; n: string }[] = [{ v: 'ring', n: 'Ring' }, { v: 'vibrate', n: 'Vibrate' }, { v: 'silent', n: 'Silent' }];
const CALLS: { id: AlertId; name: string; colour: string; sub: (s: State) => string }[] = [
  { id: 'down', name: 'Get down', colour: '#d4083c', sub: () => 'Minutes before your station' },
  { id: 'bag', name: 'Take your bag', colour: '#e9a400', sub: () => '5 min before you get down, if it is on the rack' },
  { id: 'leave', name: 'Leave home', colour: '#ffd21f', sub: (s) => fmt(firstDep(s) - s.settings.leaveLeadMin) },
  { id: 'board', name: 'Read the board', colour: '#8a55f0', sub: () => 'When you reach the change' },
  { id: 'late', name: 'Your train is late', colour: '#ff7a1a', sub: (s) => `When it is ${s.settings.lateAlertMin} min or more` },
  { id: 'ask', name: 'Was it easy?', colour: '#ffffff', sub: () => 'Once, after you got down' },
];
/** Minutes before his station, one for each way: 2 to 10. */
function Lead({ dir, to }: { dir: 'office' | 'home'; to: string }) {
  const lead = useApp((s) => s.settings.downLead), v = lead[dir], put = (n: number) => setSetting('downLead', { ...lead, [dir]: n });
  return (
    <div className="leadrow"><span>{to}</span>
      <div><button type="button" aria-label={`Less, ${to}`} disabled={v <= LEAD.min} onClick={() => put(v - 1)}><Sign /></button><output className="num" aria-live="polite">{mins(v)}</output>
      <button type="button" aria-label={`More, ${to}`} disabled={v >= LEAD.max} onClick={() => put(v + 1)}><Sign plus /></button></div></div>
  );
}
const LEAD = { min: 2, max: 10 };
const Sign = ({ plus }: { plus?: boolean }) => <svg aria-hidden="true" width="22" height="22" viewBox="0 0 22 22" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d={plus ? 'M4 11h14M11 4v14' : 'M4 11h14'} /></svg>;
export function AlertsPage() {
  const s = useApp((x) => x), { settings: p, perms } = s, broken = !(perms.notifications && perms.exactAlarms && perms.battery);
  const allowed = (
    <>
      <h2 className="sec">Allowed on this phone</h2>
      <ul className="group">
        <Perm label="Notifications" sub="For every alert" good={perms.notifications} which="notifications" />
        <Perm label="Exact alarms" sub="So alerts ring on time" good={perms.exactAlarms} which="exactAlarms" />
        <Perm label="Run in background" sub="So the phone does not stop alerts" good={perms.battery} which="battery" />
      </ul>
    </>
  );
  return (
    <>
      <Title title="Alerts" onBack={goBack} />
      <ul className="group"><SwitchRow label="All alerts" sub={p.alerts ? 'On' : 'Off. Nothing calls you'} on={p.alerts} onChange={(v) => setSetting('alerts', v)} /></ul>
      {broken && allowed}
      <h2 className="calls-title">How should it call you?</h2>
      <div className={`calls${p.alerts ? '' : ' quiet'}`}>
        {CALLS.map((c) => (
          <section className="call" key={c.id}>
            <div className="who"><i aria-hidden="true" style={{ background: c.colour }} /><h2>{c.name}<small className="num">{c.sub(s)}</small></h2>
              <button type="button" className="try" aria-label={`Try: ${c.name}`} onClick={() => sendTest(c.id)}>Try</button></div>
            <Seg label={c.name} value={p.sounds[c.id]} options={SOUNDS} onChange={(v) => setSetting('sounds', { ...p.sounds, [c.id]: v })} />
            {c.id === 'down' && <div><Lead dir="office" to="Digha Gaon" /><Lead dir="home" to="Khandeshwar" /></div>}
          </section>
        ))}
      </div>
      <h2 className="sec">Morning</h2>
      <ul className="group">
        <Row label="Leave home" value={fmt(firstDep(s) - p.leaveLeadMin)} onClick={edit('leaveLeadMin')} />
        <li className="stack"><span>Last call<small>A second alert when you did not answer the first</small></span>
          <Seg label="Last call" value={p.lastCallMin} onChange={(v) => setSetting('lastCallMin', v)} options={[...new Set([0, 3, 5, 10, p.lastCallMin])].sort((a, b) => a - b).map((v) => ({ v, n: v ? `${v} min` : 'Off' }))} /></li>
      </ul>
      <h2 className="sec">On the way</h2>
      <ul className="group">
        <li><div className="srow"><span>My train is late by</span>
          <Seg label="My train is late by" value={p.lateAlertMin} onChange={(v) => setSetting('lateAlertMin', v)} options={[{ v: 5, n: '5 min' }, { v: 10, n: '10 min' }]} /></div></li>
        <SwitchRow label="Lock screen step" sub="Your next step, silent, only during a trip" on={p.lockStep} onChange={(v) => setSetting('lockStep', v)} />
        <SwitchRow label="Vibration" sub="A short buzz when you tap" on={p.vibrate} onChange={(v) => { setSetting('vibrate', v); if (v) native().vibrate(10); }} />
      </ul>
      {!broken && allowed}
      <ul className="group gap"><Row label="Send a test alert" value="Send" onClick={() => sendTest()} /></ul>
    </>
  );
}

export function RulesPage() {
  const p = useApp((s) => s.settings);
  return (
    <>
      <Title title="My rules" onBack={goBack} />
      <ul className="group">
        <Row label="Reach office by" value={fmt(p.officeBy)} onClick={edit('officeBy')} />
        <Row label="Digha Gaon to office" value={mins(p.digToOfficeMin)} onClick={edit('digToOfficeMin')} />
        <Row label="Khandeshwar to home" value={mins(p.homeWalkMin)} onClick={edit('homeWalkMin')} />
        <Row label="Time needed to change trains" value={mins(p.changeMin)} onClick={edit('changeMin')} />
        <Row label="Office place" value="Change" onClick={edit('officePlace')} sub={p.officePlace} />
      </ul>
      <p className="note">Another office time for one day only? Set it in Days.</p>
      <ul className="group gap"><NavRow label="Days" onClick={open('days')} /></ul>
    </>
  );
}

export function LocationPage() {
  const s = useApp((x) => x), { settings: p, perms } = s, has = perms.location;
  const pick = (v: Prefs['location']) => {
    setSetting('location', v);
    if (v !== 'off' && has === 'off') native().request('location');
  };
  const missing = p.location !== 'off' && has === 'off', second = p.location === 'always' && has === 'open';
  return (
    <>
      <Title title="Location" onBack={goBack} />
      <p className="lead">4 min after your train leaves, GoLocal looks once where the phone is. Still at the station? Then it asks if you missed the train.</p>
      <Choice label="Location" value={p.location} onChange={pick} options={[
        { v: 'off', n: 'Off' }, { v: 'open', n: 'While the app is open' }, { v: 'always', n: 'Also when closed', sub: 'So you get the question as an alert' },
      ]} />
      {missing && (
        <Notice id="place-1" title="The phone does not allow it yet" text={p.location === 'always' ? 'Step 1 of 2. Pick “While using the app”.' : 'Pick “While using the app”.'}>
          <button type="button" className="btn solid" onClick={() => native().request('location')}>Allow</button>
        </Notice>
      )}
      {second && (
        <Notice id="place-2" title="One more step" text="Step 2 of 2. Android opens a list. Pick “Allow all the time”. Until then it works only while the app is open.">
          <button type="button" className="btn solid" onClick={() => native().request('locationAlways')}>Open</button>
        </Notice>
      )}
      <h2 className="sec">What happens with it</h2>
      <ul className="group facts-list">
        <Fact label="Allowed on this phone" value={has === 'always' ? 'All the time' : has === 'open' ? 'App open' : 'No'} />
        <li><p>At most one look per train, and only during a trip. Never at home, in office or on a day off.</p></li>
        <li><p>Your place is not saved and not sent to anyone. Only the answer stays in this phone: left, or still there.</p></li>
      </ul>
    </>
  );
}

export function MessagesPage() {
  const list = useApp((s) => s.contacts);
  return (
    <>
      <Title title="Messages" onBack={goBack} />
      <p className="lead">“Tell someone” writes the text for you and opens WhatsApp. You always press send yourself.</p>
      <ul className="group">
        {KINDS.map((id) => { const c = list.find((x) => x.id === id); return <NavRow key={id} label={nameOf(list, id)} sub={c?.phone || 'No number. You pick the person in WhatsApp'} onClick={() => openSheet({ name: 'contact', id })} />; })}
      </ul>
      <p className="note">The numbers stay in this phone and in your backup.</p>
    </>
  );
}

export function TimetablePage() {
  const s = useApp((x) => x), { sync } = s, saved = when(s.tt.fetchedAt), ok = when(sync.lastOkAt), changes = sync.changes ?? [];
  return (
    <>
      <Title title="Timetable" onBack={goBack} />
      <ul className="group">
        <Fact label="Saved in the phone" sub="Works without internet" value={saved?.date ?? 'Yes'} />
        <li><button type="button" className="srow" disabled={s.syncing} onClick={() => updateTimetable(true)}>
          <span>Update now<small>{s.syncing ? 'Getting the new timetable' : sync.error ? `${errorText(sync.error)}${ok ? `. Last update ${ok.day}, ${ok.time}` : ''}` : ok ? `Last update ${ok.day}, ${ok.time}` : 'Updates by itself on working days'}</small></span>
          <span className="v">{s.syncing ? 'Wait' : 'Update'}</span></button></li>
        <NavRow label="Changes to my trains" value={String(changes.length || 'None')} onClick={open('changes')} />
      </ul>
      <p className="note">It updates once on every working day, at the first internet after 6:00.</p>
    </>
  );
}

export function BackupPage() {
  return (
    <>
      <Title title="Backup" onBack={goBack} />
      <p className="lead">One file with your trips, settings, marked days and numbers. Keep it in Drive, so a new phone can have it too.</p>
      <ul className="group">
        <Row label="Save a backup" sub="You choose the folder" value="Save" onClick={saveBackup} />
        <Row label="Bring back a backup" sub="You see what is in it first" value="Choose file" onClick={pickBackup} />
      </ul>
    </>
  );
}
const count = (n: number, one: string, many: string) => `${n}${NB}${n === 1 ? one : many}`;
export function RestoreSheet({ backup: b }: { backup: Backup }) {
  const days = Object.keys(b.days).length, at = when(b.savedAt);
  return (
    <Sheet title="Bring back this backup?" onClose={closeSheet}>
      <p>{count(b.trips.length, 'trip', 'trips')}, settings and {count(days, 'marked day', 'marked days')}{at ? `, saved on ${at.date}` : ''}.</p>
      <p>This replaces what is on this phone now.</p>
      <div className="btns">
        <button type="button" className="btn mute" onClick={closeSheet}>Keep mine</button>
        <button type="button" className="btn solid" onClick={() => restore(b)}>Replace</button>
      </div>
    </Sheet>
  );
}

export function UpdatePage() {
  const s = useApp((x) => x), u = s.update, ready = newVersion(s), auto = prefs(s).autoUpdate;
  return (
    <>
      <Title title="App update" onBack={goBack} />
      <ul className="group">
        <Fact label="This version" value={isAndroid() ? native().version() : 'Browser'} />
        {ready && <NavRow label={`GoLocal ${ready.versionName} is ready`} sub={ready.size ? sizeText(ready.size) : undefined} value="See" onClick={() => openSheet({ name: 'update' })} />}
        <Row label="Check for update" value={u.busy ? 'Wait' : 'Check'} onClick={() => lookForUpdate(true)}
          sub={u.busy ? 'Looking' : u.error && !u.info ? (u.error === 'offline' ? 'No internet' : 'Could not check. Try again later') : u.none ? 'You have the newest version' : u.day ? `Last looked ${shortDate(u.day)}` : undefined} />
        <SwitchRow label="Update by itself" sub="While the phone is charging" on={auto} onChange={(v) => setSetting('autoUpdate', v)} />
      </ul>
      <p className="note">{auto ? 'New versions go in by themselves while the phone is charging, never during a trip.' : 'Nothing is downloaded until you tap Update.'} Your trips and settings stay.</p>
    </>
  );
}
/** What is new, the download, and then Android asks. */
export function UpdateSheet() {
  const u = useApp((s) => s.update), i = u.info, p = u.progress;
  if (!i) return null;
  return (
    <Sheet title={`GoLocal ${i.versionName}`} onClose={closeSheet}>
      {i.notes.length > 0 ? <ul className="bullets">{i.notes.slice(0, 12).map((n, k) => <li key={k}>{n}</li>)}</ul> : <p>Small fixes.</p>}
      {p != null && (
        <div><div className="bar" role="progressbar" aria-label="Download" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p}><i style={{ transform: `scaleX(${p / 100})` }} /></div>
          <p role="status">{p < 100 ? `Getting it, ${p}%` : 'Ready. GoLocal closes for a moment, then open it again. If Android asks, say yes.'}</p></div>
      )}
      {u.error && <p className="warntext" role="alert">{u.error === 'offline' ? 'No internet. Try again.' : 'That did not work. The old version stays. Try again.'}</p>}
      <p>{i.size ? `${sizeText(i.size)}. ` : ''}Your trips and settings stay.</p>
      <div className="btns">
        <button type="button" className="btn mute" onClick={closeSheet}>Later</button>
        <button type="button" className="btn solid" disabled={p != null && p < 100} onClick={installUpdate}>{p === 100 ? 'Install' : 'Update'}</button>
      </div>
    </Sheet>
  );
}

const WHY: Record<Wake['why'], string> = { leave: 'Leave home alert', 'last-call': 'Last call', check: 'Checked your train', step: 'Next step on the lock screen', place: 'Looked where you are', day: 'New day or timetable', reminder: 'Leave office reminder', boot: 'Phone was started' };
const secs = (ms: number) => { const n = Math.round(ms / 1000); return n < 60 ? `${n || 1} second${n > 1 ? 's' : ''}` : mins(Math.round(n / 60)); };
export function BatteryPage() {
  const date = useApp((s) => s.date), [list] = useState(readWakes);
  const at = (w: Wake) => when(w.at), day = (w: Wake) => localDate(new Date(w.at));
  const today = list.filter((w) => day(w) === date), total = today.reduce((a, w) => a + w.ms, 0), last = list.length ? list.reduce((a, b) => (b.at > a.at ? b : a)) : null, l = last && at(last);
  return (
    <>
      <Title title="Battery" onBack={goBack} />
      <section className="offcard">
        <h1>{today.length ? `Woke up ${today.length === 1 ? 'once' : `${today.length} times`} today` : 'Asleep all day today'}</h1>
        <p>{today.length ? `${secs(total)} in total. ` : ''}{l ? `Asleep since ${l.time}${day(last!) === date ? '' : `, ${l.day}`}.` : 'It has not woken up by itself yet.'}</p>
      </section>
      {list.length > 0 && (
        <section className="card"><h2>The last times</h2><ul className="rows">{list.slice(0, 20).map((w, i) => (
          <li key={i}><span className="line"><span className="t">{at(w)?.time}</span><span className="m">{WHY[w.why] ?? 'Woke up'}<small>{day(w) === date ? 'Today' : at(w)?.day}{w.net ? `, ${w.net === 1 ? '1 request' : `${w.net} requests`}` : ', no internet'}</small></span><span className="r">{(w.ms / 1000).toFixed(1)} s</span></span></li>
        ))}</ul></section>
      )}
      <p className="note">On working days it wakes up only in the morning time and after “I’m leaving”. On days off never.</p>
      <ul className="group gap"><NavRow label="When GoLocal works" onClick={open('works')} /></ul>
    </>
  );
}

export function CheckPage() {
  return (
    <>
      <Title title="Check the app" onBack={goBack} />
      <ul className="group">
        <NavRow icon="train" label="Check live trains" sub="Trains running now" onClick={open('live')} />
        <NavRow icon="clock" tone="yellow" label="Try another time" sub="See any screen without waiting" onClick={open('test')} />
        <Row label="Send a test alert" value="Send" onClick={() => sendTest()} />
      </ul>
    </>
  );
}

/** Next end of the pass: counted from the old end when it still runs, else from today. */
function plusMonths(from: string, n: number): string {
  const [y, m, d] = from.split('-').map(Number) as [number, number, number], end = new Date(y, m - 1 + n + 1, 0).getDate();
  return localDate(new Date(y, m - 1 + n, Math.min(d, end)));
}
export function PassSheet() {
  const s = useApp((x) => x), old = passOf(s), from = old && old >= s.date ? old : s.date, [other, setOther] = useState('');
  return (
    <Sheet title="Train pass" onClose={closeSheet}>
      <p>{old ? `Valid until ${fullDate(old)}. ` : ''}You get a reminder from 3 days before the end.</p>
      <ul className="group pick flat" aria-label="New end">
        {[1, 3, 6, 12].map((n) => { const to = plusMonths(from, n); return <li key={n}><button type="button" className="srow" onClick={() => setPass(to)}><span>{n === 1 ? '1 month more' : `${n} months more`}</span><span className="v">{fullDate(to)}</span></button></li>; })}
      </ul>
      <label className="field">Or valid until<input type="date" value={other} min={s.date} onChange={(e) => setOther(e.target.value)} /></label>
      {other && other >= s.date ? <button type="button" className="btn solid" onClick={() => setPass(other)}>Save {fullDate(other)}</button> : null}
      {old && <button type="button" className="btn plain" onClick={() => setPass('')}>I have no pass now</button>}
    </Sheet>
  );
}

type Num = 'leaveLeadMin' | 'officeBy' | 'digToOfficeMin' | 'homeWalkMin' | 'changeMin' | 'wakeBeforeMin' | 'morningUntil';
const NUM: Record<Num, { title: string; text: string; step: number }> = {
  leaveLeadMin: { title: 'Leave home', text: 'The alert rings at this time. It moves with your train when the timetable changes.', step: 1 },
  officeBy: { title: 'Reach office by', text: 'Trains that reach later are shown as late.', step: 5 },
  digToOfficeMin: { title: 'Digha Gaon to office', text: 'Your walk from the station to office, and back in the evening.', step: 1 },
  homeWalkMin: { title: 'Khandeshwar to home', text: 'Your walk from the station to home.', step: 1 },
  changeMin: { title: 'Time needed to change trains', text: 'A change shorter than this is never shown.', step: 1 },
  wakeBeforeMin: { title: 'Morning start', text: 'From this time GoLocal checks your train. It moves with your train.', step: 1 },
  morningUntil: { title: 'Morning stop', text: 'After this nothing runs in the morning, whatever happens.', step: 10 },
};
export function NumberSheet({ name }: { name: Num }) {
  const s = useApp((x) => x), early = name === 'wakeBeforeMin', v = early ? startOf(s) : s.settings[name];
  const d = { ...NUM[name], ...LIMITS[name], ...(early ? { min: s.settings.leaveLeadMin } : {}) };
  // Leaving earlier means more minutes before the train, so this one runs the other way.
  const lead = name === 'leaveLeadMin' || name === 'wakeBeforeMin', back = lead ? -1 : 1, time = lead || name === 'officeBy' || name === 'morningUntil';
  const text = lead ? fmt(firstDep(s) - v) : time ? fmt(v) : mins(v);
  const put = (n: number) => setSetting(name, Math.min(d.max, Math.max(d.min, n)) as Prefs[Num]);
  const less = v - d.step * back, more = v + d.step * back, fits = (n: number) => n >= d.min && n <= d.max;
  return (
    <Sheet title={d.title} onClose={closeSheet}>
      <p>{d.text}</p>
      <Stepper text={text} canLess={fits(less)} canMore={fits(more)} less={() => put(less)} more={() => put(more)}
        lessLabel={time ? `${d.step} min earlier` : 'Less'} moreLabel={time ? `${d.step} min later` : 'More'} />
      {lead && <p>{mins(v)} before the {fmt(firstDep(s))} from Khandeshwar.</p>}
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
