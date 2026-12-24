/** Shared contract. Core, UI and Android all agree on these shapes. */
export type StationCode = 'PNVL'|'KLMG'|'MANR'|'KHAG'|'BEPR'|'SWDV'|'NEU'|'JNJ'|'TAPG'|'KPHN'|'GNSL'|'RABE'|'AIRL'|'DIGH'|'TNA'|string;
/** [station, minutes after midnight, arrival or null, platform or null, door side or null] - exactly as m-indicator.online/data/trains.json */
export type Stop = [StationCode, number, (number|null)?, (number|null)?, ('LEFT'|'RIGHT'|null)?];
export interface Trip {
  id: string; line: string; type: string; direction: 'up'|'down';
  stops: Stop[]; days: number[] /* 0 = Sunday */; note?: string;
  /** seed only: we don't know the whole run, so first/last stop is NOT the origin/terminus */
  partial?: boolean;
}
export interface Timetable { v: 1; source: 'seed'|'web'; fetchedAt: string; etag?: string; trips: Trip[] }

export type Dir = 'office'|'home';
export type ThemePref = 'light'|'dark'|'phone';
export interface Settings {
  theme: ThemePref;
  /** minutes before the first train that the leave-home alert rings. 13 => 7:10 for the 7:23 */
  leaveLeadMin: number;
  lateAlertMin: 5|10;
  officeBy: number;        // 540 = 9:00
  digToOfficeMin: number;  // 10
  homeWalkMin: number;     // 5
  changeMin: number;       // 5
  seatExtraMaxMin: number; // 20 (morning)
  alerts: boolean; vibrate: boolean;
  officePlace: string;     // text for Google Maps
  // ---- V2 ----
  /** minutes before the first train that the morning window opens. 18 => 7:05 for the 7:23 */
  wakeBeforeMin: number;
  /** nothing runs after this in the morning. 570 = 9:30 */
  morningUntil: number;
  /** second alert so many minutes after the first, 0 = off */
  lastCallMin: number;
  lockStep: boolean;
  location: 'off'|'open'|'always';
  /** 'YYYY-MM-DD' or '' */
  passUntil: string;
  /** new versions of the app go in by themselves while the phone charges */
  autoUpdate: boolean;
  // ---- V3 ----
  /** how each alert calls him. Only 'down' rings unless he changes it */
  sounds: Record<AlertId, Sound>;
  /** minutes before his station that "Get down" calls him */
  downLead: { office: number; home: number };
}
export type AlertId = 'leave'|'board'|'bag'|'down'|'late'|'ask';
export type Sound = 'ring'|'vibrate'|'silent';
/** The four ways he knows. 'other': a change somewhere else */
export type WayId = 'direct'|'panvel'|'thane'|'nerul'|'vashi'|'other';
export type DayKind = 'leave'|'holiday'|'work';
export interface DayMark { kind: DayKind; officeBy?: number }
export type Days = Record<string, DayMark|undefined>;
export interface Holiday { date: string; name: string; approx?: boolean }
export interface Health { lastOkDay: string|null; badDays: string[]; /** rounds of today */ day?: string; tried?: number; ok?: number }
export interface PlaceCheck { date: string; tripId: string; station: StationCode; result: 'left'|'still'|'unknown'; at: number /* minutes */; answer?: 'on'|'missed' }
export interface Wake { at: number; why: 'leave'|'last-call'|'check'|'step'|'place'|'day'|'reminder'|'boot'; net: number; ms: number }
export interface Reminder { date: string; at: number; leaveBy: number; seatDep: number; home: number }
export interface Contact { id: 'office'|'home'|'friend'; name: string; phone: string }
export interface LineInfo {
  /** epoch ms of the status, 0 when there is none */
  at: number;
  /** minutes late, null = not known. up = Panvel to CSMT, down = CSMT to Panvel */
  harbourUp: number|null; harbourDown: number|null; thane: number|null;
  level: 'ok'|'slow'|'bad'|'unknown';
  stopped?: boolean;
  notices: { id: string; title: string; text: string }[];
  fetchedAt: number;
}
export interface TodayOverride { date: string /* YYYY-MM-DD local */; mode: 'on'|'off' }

export type LegStatus = 'live'|'timetable';
export interface Leg {
  tripId: string; line: string; from: StationCode; to: StationCode;
  dep: number; arr: number;                 // timetable minutes
  pfDep: number|null; pfArr: number|null;
  startsHere: boolean;                      // train begins its run at `from`
  origin: StationCode|null; terminus: StationCode|null; // null when partial
  tip?: string;                             // e.g. ladies coaches
  mayNotRun?: boolean;
}
/** via: way home with a train that ends before Khandeshwar and a second one from a station on the way */
export type OptionKind = 'seat'|'direct'|'nerul'|'vashi'|'via';
export interface Option {
  id: string; dir: Dir; kind: OptionKind; legs: Leg[];
  changes: number; changeMins: number[];     // minutes between legs
  reachStation: number;                      // Digha Gaon (office) or Khandeshwar (home), timetable
  reachPlace: number;                        // office or home
  lateMin: number;                           // office: minutes past officeBy (0 when on time)
  /** he has picked this change himself on the way, and so many minutes are enough for it */
  gap?: number;
  /** office/home time with today's delays, only set when the option was computed with live data */
  expected?: number;
}
/** Live state of one train */
export interface LiveTrain {
  tripId: string; ok: boolean;
  reason?: 'no-report'|'not-available'|'stale'|'offline'|'error'|'blocked';
  status?: string;          // "At KHARGHAR"
  lastStop?: StationCode|null; positionKind?: string;
  delayMin?: number;        // >= 0
  updatedAt?: number;       // epoch ms from provider
  fetchedAt: number;        // epoch ms
  http?: number;            // HTTP status, so 429 can be told apart from other errors
  told?: true;              // no report: worked out from the station he named
  /** why there is nothing newer than this report: the last round failed */
  miss?: LiveTrain['reason'];
}
export type LiveMap = Record<string, LiveTrain|undefined>;

export type StepId = 'leave'|'station'|'board'|'reach'|'getdown'|'place';
export interface Step {
  key: string; id: StepId; legIndex: number|null;
  time: number;             // expected (timetable + delay)
  sched: number; delay: number;
  title: string; sub?: string; right?: string;
  state: 'done'|'now'|'next'; end?: boolean;
}
/** What belongs to the train he sits in, and comes back when he does not change after all. */
export type Kept = 'option'|'seat'|'seatAt'|'seatT'|'seatTap'|'seatOk'|'sameTrain'|'became'|'pf'|'pfAsked'|'pfNow'|'crowd'|'before'|'here'|'chosenAt'|'keep';
export interface Session {
  date: string; dir: Dir;
  option: Option|null;           // null while he is choosing
  missed: string[];              // trip ids he missed or that are gone
  startedAt: number;             // minutes, when the plan began (evening: when he tapped)
  seat: 'seat'|'standing'|null;
  sameTrain: 'same'|'changed'|null;
  needChoice: 'missed'|'late'|'gone'|null;
  done: boolean;
  /** station where he is while choosing (option null), e.g. PNVL after missing the 7:43 */
  from?: StationCode;
  /** he was at the station or in the train already when this plan began, so no walk to it is counted */
  here?: true;
  /**
   * What he told the app on the way: 'left' (home or office), 'at:KLMG', 'on:98029', 'off:98029', 'there'. It counts more
   * than the clock when it is further on. By station and train, so it stays right when the plan changes.
   */
  said?: string[];
  /** how full the long train was, each time he tapped it */
  crowd?: CrowdNote[];
  /** where and when he got his seat. The station where he got in: a seat from the start */
  seatAt?: StationCode; seatT?: number;
  /** the minute he tapped "I got a seat", which stays when he corrects the station */
  seatTap?: number;
  out?: OutAnswer;
  /** where the short train went on from Panvel or Thane, as he read it on the board */
  became?: Became;
  /** platform on which he found the long train */
  pf?: string;
  /** the train he said he is in. Without a live report its delay stays the one worked out from his station */
  told?: string;
  /** minutes he still has to walk to that station: he is at home and has not picked his first train yet */
  walk?: number;
  /** the trains behind `missed`, so the steps can show "7:23 Missed" */
  missedLegs?: { tripId: string; dep: number; from: StationCode }[];
  /** option id he decided to keep although the connection looks broken */
  keep?: string;
  /** minute when the current option was chosen */
  chosenAt?: number;
  /** he has picked his way for this trip (or missed a train after it), so "Which way today?" is over */
  way?: true;
  /** his bag in this train: on the rack or not. Another train is another question */
  bag?: { trip: string; up: boolean };
  /** he changes on the way to be there earlier ("Go quicker"). The plan he can go back to as long as he sits in that train */
  stay?: Partial<Pick<Session, Kept>> & { option: Option };
  /** the train he wanted to change to can not be reached any more, so he stays in his own */
  lost?: { tripId: string; dep: number };
  /** he has answered or skipped "On which platform was it?" */
  pfAsked?: true;
  /** he has checked the station where he got his seat */
  seatOk?: true;
  /** stations where many people got down, his own words */
  downs?: StationCode[];
  /** he could not get down: where that was, and the plan the app worked out. Gone again when he is on the way back */
  stuck?: Stuck;
  /** he missed his stop on this trip. Stays, for the record and the question "Ring earlier?" */
  overshot?: { at: StationCode; tripId: string };
  /** trains of this trip that he has left behind, when the plan had to start again on the way (missed stop, train ended early). For the record */
  before?: Before;
  /** first minute he can take a train at `from`, when he is still on the way to it */
  fromAt?: number;
  /** minute when he tapped "I left" */
  leftAt?: number;
  /** "Platform changed": what he told about the train he waits for */
  pfNow?: { tripId: string; no: string };
  /** last delay seen per train, so the trip record is right after the live report is gone */
  delays?: Record<string, number>;
}
/** 1 empty, 2 some standing, 3 full, 4 packed */
export type CrowdLevel = 1|2|3|4;
export interface CrowdNote { at: StationCode; t: number; level: CrowdLevel }
/** getting down: easy, he had to push, he could not */
export type OutAnswer = 'easy'|'push'|'stuck';
export interface Stuck {
  tripId: string; at: StationCode;
  /** the next stop of that train, when it comes there, and whether the train ends there */
  next: StationCode; arr: number; ends: boolean;
  /** from `next` to where he wants to go. Null: nothing found, then cab or bus */
  option: Option|null;
}
/** `main`: the long train and what he told about it. Missing when the long train is still to come. */
export interface Before { legs: Leg[]; kind: OptionKind; main?: Leg; seat?: Session['seat']; sameTrain?: Session['sameTrain']; notes?: TripNotes }
/** dep null: he only knows that it went somewhere else */
export interface Became { to: StationCode; dep: number|null }
/** What a trip teaches beyond its times. Every field only when he told it. */
export interface TripNotes { crowd?: CrowdNote[]; seatAt?: StationCode; /** minutes he stood */ stood?: number; out?: OutAnswer; became?: Became; pf?: string; downs?: StationCode[]; overshot?: StationCode }
export interface TripRecord extends TripNotes {
  id: string; date: string; dir: Dir; kind: OptionKind;
  trains: { tripId: string; dep: number; from: StationCode }[];
  mainDep: number; mainFrom: StationCode;    // the long train
  reachedAt: number; delayMin: number;
  seat: 'seat'|'standing'|null; sameTrain: 'same'|'changed'|null;
}
/** What Android needs to alert while the app is closed */
export interface WatchPlan {
  v: 1; dir: Dir; date: string|null;  // null = every day the schedule is on (morning routine)
  legs: { tripId: string; line: string; from: StationCode; to: StationCode; dep: number; arr: number }[];
  changeMin: number; lateAlertMin: number; leaveLeadMin: number; alerts: boolean; vibrate: boolean;
  walkEndMin: number; endName: string; // "office" | "home"
}

export interface WatchLeg {
  tripId: string; line: string; from: StationCode; to: StationCode; dep: number; arr: number;
  /** minute this train starts its run, null when not known */
  runStart?: number|null;
  startsHere?: boolean; terminus?: StationCode|null;
  /** trains before and behind it, to tell "no sign of your train" (feature 2) */
  near?: { tripId: string; line: string; runStart: number }[];
}
export interface WatchDay {
  date: string|null;                // null = routine
  on: boolean;
  dir: Dir; legs: WatchLeg[];
  /** morning: next way when the first train is missed, for the last call */
  next?: { dep: number; to: StationCode }|null;
  /** trans trains running at the first check, to judge the Thane line */
  sample: { tripId: string; line: string }[];
  leaveAt: number|null;             // minute of the leave-home alert (null: none)
  windowFrom: number; windowUntil: number;
  reachPlace: number;               // timetable minute at office / home
  /** extra sentences for the leave alert, e.g. "Today is Christmas." "Your train pass ends on Monday." */
  extra: string[];
  holiday?: string|null;
  /** "Get down": where, and the words when he could not, e.g. "Get down at Thane 8:36. The 8:41 brings you back to Digha Gaon, 8:46." */
  down?: { station: StationCode; bag: boolean; stuck: string|null }|null;
  /** the trains he leaves for another one, at a station where no board has to be read: "Change at Juinagar". `stuck`: when he can not get out.
   *  `stay`: said instead when the next train is lost and this one goes there too, at `stayArr` by the timetable */
  hops?: { tripId: string; stuck: string|null; stay: string|null; stayArr: number|null }[];
  /** minutes that are enough to change in this plan, when he picked it himself on the way */
  gap?: number|null;
  /** the train in which his bag lies on the rack */
  bag?: string|null;
  /** today only: what he has said on the running trip (session.said, and 'seat:99018' when he sits), so the card and the widget follow his taps in the app */
  said?: string[];
  /** ask "Was it easy to get down?" once after the trip */
  ask?: boolean;
  /** words of the alert "Look at the board" when the first train comes in, null: no question there */
  board?: string|null;
  /** why it is off, for the widget */
  offText?: string|null;
}
export interface WatchWeek {
  v: 2; days: WatchDay[]; routine: WatchDay;
  changeMin: number; lateAlertMin: number; leaveLeadMin: number; lastCallMin: number; alerts: boolean; vibrate: boolean;
  lockStep: boolean; location: 'off'|'open'|'always'; walkEndMin: { office: number; home: number };
  sounds?: Record<AlertId, Sound>; downLead?: { office: number; home: number };
}
/** Taps on buttons of notifications and of the widget while the app was closed. Android adds them to the key 'answers', the web part applies them in order and empties it. */
export interface Answer { date: string; at: number; what: 'left'|'on'|'off'|'stuck'|'thane'|'elsewhere'|'seat'|'easy'|'push'|'bag'; tripId?: string }
export interface Backup { app: 'GoLocal'; v: 1; savedAt: string; settings: Settings; trips: TripRecord[]; learn: Record<string, { same: number; changed: number }>; days: Days; contacts: Contact[]; asked: Record<string, true> }
