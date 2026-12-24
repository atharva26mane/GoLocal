import type { ThemePref } from '../core/index.ts';
import { native } from '../bridge.ts';
import { getState, onCommit } from './store.ts';

const phone = window.matchMedia('(prefers-color-scheme: dark)');
let shown = '';
function apply(pref: ThemePref) {
  const dark = pref === 'dark' || (pref === 'phone' && phone.matches), name = dark ? 'dark' : 'light';
  if (name === shown) return;
  shown = name;
  document.documentElement.dataset.theme = name;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#070d2b' : '#1238e8');
  native().systemBars(dark);
}
export function startTheme() {
  apply(getState().settings.theme);
  phone.addEventListener('change', () => apply(getState().settings.theme));
  onCommit((s) => apply(s.settings.theme));
}
