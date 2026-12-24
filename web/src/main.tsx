import './styles/fonts.css';
import './styles/app.css';
import { createRoot } from 'react-dom/client';
import { native, onNative } from './bridge.ts';
import { gotFile, gotUpdate, lookForUpdate, missedTrain, openPage, openSheet, say, syncFinished } from './state/actions.ts';
import { goBack, openTrip } from './state/nav.ts';
import { applyAnswers } from './state/now.ts';
import { news, startLive, wakeUp } from './state/live.ts';
import { clockMs, clockTick, commit, getState, onCommit, readPerms, reloadFromPhone } from './state/store.ts';
import { startTheme } from './state/theme.ts';
import { App, Safe } from './ui/App.tsx';

startTheme();
// Before the first look at the clock: what he tapped on the notifications belongs to the minutes before it.
applyAnswers();
commit({});
startLive();

// One clock for the whole app, once a minute, and none while nobody looks at it.
let clock: ReturnType<typeof setTimeout> | undefined;
function runClock() {
  clearTimeout(clock);
  if (document.hidden) return;
  clockTick();
  clock = setTimeout(runClock, 60000 - (clockMs() % 60000));
}
document.addEventListener('visibilitychange', () => { runClock(); if (!document.hidden) lookForUpdate(false); });
onCommit((s, prev) => { if (s.test?.offset !== prev.test?.offset) runClock(); });
runClock();
lookForUpdate(false);

onNative((name, data) => {
  switch (name) {
    // The app opens on the trip that runs, not on the main screen he had gone to.
    case 'resume': applyAnswers(); if (getState().away) commit({ away: null }); reloadFromPhone('all'); runClock(); wakeUp(); break;
    case 'today': reloadFromPhone('today'); break;
    case 'permissions': commit({ perms: readPerms() }); break;
    case 'open': {
      const o = data as { screen?: string; do?: string; tripId?: string } | null;
      applyAnswers();
      reloadFromPhone('all');
      openTrip();
      if (o?.screen?.startsWith('settings')) commit({ tab: 'settings' });
      if (o?.screen === 'settings-alerts') openPage({ name: 'alerts' });
      if (o?.screen === 'more-map' || o?.screen === 'more-trains') openSheet({ name: 'more', tab: o.screen === 'more-map' ? 'map' : 'trains' });
      if (o?.screen === 'line') { openSheet({ name: 'line' }); if (!getState().line) void news(true); }
      if (o?.do === 'missed' && o.tripId) missedTrain(String(o.tripId));
      break;
    }
    case 'file': gotFile(data as { ok?: boolean }); break;
    case 'update': gotUpdate(data as { available?: boolean }); break;
    case 'back': if (!goBack()) native().exit(); break;
    case 'timetable': {
      const asked = getState().syncing, r = data as { ok?: boolean; updated?: boolean } | null;
      syncFinished();
      commit({ syncing: false });
      reloadFromPhone('timetable');
      if (asked) say(r?.ok ? (r.updated ? 'Timetable updated' : 'The timetable is already new') : 'Could not update. The saved timetable still works.');
    }
  }
});

// The fonts are inside the app, so this takes a moment only. It avoids a jump in the text.
const fonts = ['400 16px Archivo'].map((f) => document.fonts.load(f));
void Promise.race([Promise.allSettled(fonts), new Promise((r) => setTimeout(r, 600))]).then(() => createRoot(document.getElementById('root')!).render(<Safe><App /></Safe>));
