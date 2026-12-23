import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow/latin-700.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import './styles/app.css';
import { createRoot } from 'react-dom/client';
import { native, onNative } from './bridge.ts';
import { goBack, goTab, say, syncFinished } from './state/actions.ts';
import { pollNow, startLive } from './state/live.ts';
import { clockTick, commit, getState, readPerms, reloadFromPhone } from './state/store.ts';
import { startTheme } from './state/theme.ts';
import { App, Safe } from './ui/App.tsx';

startTheme();
commit({});
startLive();

// One clock for the whole app. The screens change only when the minute does.
let clock: ReturnType<typeof setInterval> | undefined;
const runClock = () => { clearInterval(clock); if (!document.hidden) { clockTick(); clock = setInterval(clockTick, 1000); } };
document.addEventListener('visibilitychange', runClock);
runClock();

onNative((name, data) => {
  switch (name) {
    case 'resume': reloadFromPhone('all'); pollNow(); break;
    case 'today': reloadFromPhone('today'); break;
    case 'permissions': commit({ perms: readPerms() }); break;
    case 'open': goTab('today'); break;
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
