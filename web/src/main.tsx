import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow/latin-700.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import './styles/app.css';
import { createRoot } from 'react-dom/client';
import { native, onNative } from './bridge.ts';
import { goBack, goTab, gotFile, gotUpdate, lookForUpdate, missedTrain, openSheet, say, syncFinished } from './state/actions.ts';
import { news, startLive, wakeUp } from './state/live.ts';
import { clockMs, clockTick, commit, getState, onCommit, readPerms, reloadFromPhone } from './state/store.ts';
import { startTheme } from './state/theme.ts';
import { App, Safe } from './ui/App.tsx';

startTheme();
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
    case 'resume': reloadFromPhone('all'); runClock(); wakeUp(); break;
    case 'today': reloadFromPhone('today'); break;
    case 'permissions': commit({ perms: readPerms() }); break;
    case 'open': {
      const o = data as { screen?: string; do?: string; tripId?: string } | null;
      reloadFromPhone('all');
      goTab(o?.screen === 'settings' ? 'settings' : 'today');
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
const fonts = ['400 16px Barlow', '600 16px Barlow', '700 16px Barlow', '700 40px "Barlow Condensed"'].map((f) => document.fonts.load(f));
void Promise.race([Promise.allSettled(fonts), new Promise((r) => setTimeout(r, 600))]).then(() => createRoot(document.getElementById('root')!).render(<Safe><App /></Safe>));
