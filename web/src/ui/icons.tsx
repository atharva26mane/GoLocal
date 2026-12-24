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
  snow: 'M12 3v18M4.200 7.500l15.600 9M19.800 7.500l-15.600 9M9.500 4.500L12 7l2.500-2.500M9.500 19.500L12 17l2.500 2.500',
  turn: 'M4 9h12a4 4 0 0 1 0 8H8M8 5L4 9l4 4',
  ends: 'M3 12h11M14 6v12M18 8v8',
  stop: 'M8.300 3h7.400L21 8.300v7.400L15.700 21H8.300L3 15.700V8.300zM8 12h8',
  miss: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M9 9l6 6M15 9l-6 6',
  close: 'M6 6l12 12M18 6L6 18',
  tell: 'M4 5h16v11H10l-5 4v-4H4zM8 9h8M8 12h5',
  line: 'M4 18h16M6 18V11M12 18V6M18 18v-4',
  off: 'M12 3v8M7 6.500a7.500 7.500 0 1 0 10 0',
  days: 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7.500V12l3 2',
  bell: 'M12 3.500a5.500 5.500 0 0 0-5.500 5.500c0 5-2 6-2 7.500h15c0-1.500-2-2.500-2-7.500A5.500 5.500 0 0 0 12 3.500zM10 19.500c.5.800 1.200 1.200 2 1.200s1.500-.4 2-1.200',
  pin: 'M12 21s7-6.200 7-11.500a7 7 0 0 0-14 0C5 14.800 12 21 12 21zM12 7a2.500 2.500 0 1 0 0 5a2.500 2.500 0 1 0 0-5',
  ticket: 'M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4zM14 6v2M14 11v2M14 16v2',
  table: 'M4 4h16v16H4zM4 9.500h16M10 9.500V20',
  save: 'M12 3v11M7.500 10l4.500 4.500L16.500 10M4 17v4h16v-4',
  update: 'M20 12a8 8 0 1 1-2.500-5.800M20 3v4.500h-4.500',
  battery: 'M3 8h15v8H3zM21 11v2M6.500 11v2M10 11v2',
  check: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M8 12.300l2.800 2.800L16 9.500',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500a2.500 2.500 0 1 0 0 5a2.500 2.500 0 1 0 0-5M9 14.500a2.500 2.500 0 1 0 0 5a2.500 2.500 0 1 0 0-5',
} as const;
export type IconName = keyof typeof D;
export const Icon = ({ name, size = 20 }: { name: IconName; size?: number }) => (
  <svg className="ico" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={D[name]} /></svg>
);
