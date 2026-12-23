/**
 * A double tap must not press what comes up under the finger: "Missed it" twice would throw away two trains, and
 * "Same train" twice would say that he missed it. A quick second tap counts only when the button he tapped is still there
 * and says the same (Less, More, +5 min), or when he taps another place.
 */
const QUICK_MS = 450, NEAR_PX = 32;
const label = (e: Element) => e.getAttribute('aria-label') ?? e.textContent;
const inside = (e: Element, x: number, y: number) => { const r = e.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; };

export function calmTaps() {
  let last: { at: number; x: number; y: number; on: Element; text: string | null } | null = null;
  const tap = (e: MouseEvent) => {
    if (!e.detail || !(e.target instanceof Element)) return; // from the keyboard or a screen reader
    const on = e.target.closest('button, a, input, .scrim');
    if (last && e.timeStamp - last.at < QUICK_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < NEAR_PX) {
      const same = last.on.isConnected && label(last.on) === last.text;
      if (!same || (on !== last.on && inside(last.on, e.clientX, e.clientY))) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    }
    last = on && { at: e.timeStamp, x: e.clientX, y: e.clientY, on, text: label(on) };
  };
  document.addEventListener('click', tap, true);
  return () => document.removeEventListener('click', tap, true);
}
