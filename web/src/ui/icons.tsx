/** Drawings of the trip: one line width, taken from the approved design. */
const D = {
  train: 'M8 3h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM5 11h14M12 3v8M8.5 14.2h.01M15.500 14.2h.01M8 17l-2 4M16 17l2 4',
  man: 'M12 2.800a3.200 3.200 0 1 0 0 6.400a3.200 3.200 0 1 0 0-6.400M5.500 21v-3a6.500 6.500 0 0 1 13 0v3',
  walk: 'M13 2.200a1.800 1.800 0 1 0 0 3.600a1.800 1.800 0 1 0 0-3.600M12.500 8l-2 6 3.500 3 1 5M10.500 14l-1.500 4-2.500 3.500M12.500 8l-4 2-1 3.500M12.500 8l2.500 3.500 3 1',
  tick: 'M5 12.500l4.500 4.500L19 7.500',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  office: 'M5 21V4h10v17M15 9h4v12M3 21h18M8.500 8h3M8.500 12h3M8.500 16h3',
  seat: 'M7 4v9h9M7 13v3h10v5M7 16v5M7 9h7',
  map: 'M9 4L3 6.500v13.500l6-2.500 6 2.500 6-2.500V4l-6 2.500zM9 4v13.500M15 6.500V20',
  left: 'M20 12H4M10 6l-6 6 6 6',
  right: 'M4 12h16M14 6l6 6-6 6',
} as const;
export type IconName = keyof typeof D;
export const Icon = ({ name, size = 20 }: { name: IconName; size?: number }) => (
  <svg className="ico" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={D[name]} /></svg>
);
