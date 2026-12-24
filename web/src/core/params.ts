/** Argument and result shapes of the core functions. */
import type { Became, Contact, Days, Dir, Health, LiveMap, Option, Session, Settings, StationCode, Timetable, TodayOverride, TripRecord } from './types.ts';

/** Everything a session reducer needs to know. `now` = minutes after midnight of `date`. */
export interface BoardDay { date: string; station: StationCode; /** the short train he came with */ first: { tripId: string; dep: number }; main: { tripId: string; dep: number }; became?: Became; pf?: string }
export interface Ctx { tt: Timetable; date: string; now: number; settings: Settings; live?: LiveMap; days?: Days }

export interface MorningArgs {
  tt: Timetable; date: string;
  /** where he is: Khandeshwar, a station where he changes, or any other one after a missed stop */
  from: StationCode;
  /** first minute he can stand on the platform of `from` */
  at: number;
  settings: Settings; live?: LiveMap;
  /** the current minute, only used to judge how old the live data is (default: at) */
  now?: number;
  /** trip ids that must not be used */
  exclude?: string[];
  days?: Days;
}
export interface EveningArgs {
  tt: Timetable; date: string;
  /** minute he walks out of office. He can take trains from leftAt + digToOfficeMin + 3 */
  leftAt: number;
  settings: Settings; live?: LiveMap; now?: number; exclude?: string[];
  /** default DIGH. TNA: he is already at Thane, only trains that start there. Any other station: the next trains home from there */
  from?: StationCode;
  /** first minute he can stand on the platform, instead of the one computed from leftAt */
  at?: number;
  /** not needed: there is no office time in the evening, and public holidays are known by themselves */
  days?: Days;
}
export interface EveningResult {
  seat: Option | null; direct: Option | null;
  /** later or other ways, by departure (for "If you miss it") */
  more: Option[];
  /** trains from Digha Gaon that end before Khandeshwar, with the train he changes to, by departure */
  via: Via[];
  /** he stands at Digha Gaon: direct trains that were due a moment ago and have no live report */
  unsure: Option[];
}
/** later: departures of the next trains home from the same station, in case the first one is missed */
export interface Via { option: Option; later: number[] }
export interface SeatTrainHome { tripId: string; depThane: number; depDigha: number; atKhandeshwar: number }
export type DelaySource = 'live' | 'behind' | 'none';
/** `old`: the last known one, there is no newer report */
export interface Delay { delay: number; source: DelaySource; behind?: string; old?: true }
export interface EvalLeg { dep: number; arr: number; delay: number; source: DelaySource; behind?: string; old?: true }
export interface Evaluation {
  /** times with the delay added */
  legs: EvalLeg[];
  /** a change does not hold any more */
  broken: boolean;
  /** index of the leg he would miss */
  brokenAt?: number;
  reachStation: number; reachPlace: number; lateMin: number;
}
export type Phase = 'before' | 'board1' | 'ride1' | 'change' | 'ride2' | 'walk' | 'done';
export interface RideStop { code: StationCode; name: string; time: number; state: 'done' | 'now' | 'next'; delay: number }
export interface TripChange { tripId: string; from: StationCode; oldDep: number; newDep: number | null }
export interface RunningTrain { tripId: string; line: string; from: StationCode; to: StationCode; dep: number }
export type SeatAnswer = Session['seat'];
export type SameTrainAnswer = Session['sameTrain'];

/* ---------- V2 ---------- */
export interface LeaveBy { leaveBy: number; hopDep: number; seatDep: number; seatTripId: string; home: number }
export interface TrainQuery { dir: Dir; mainFrom: StationCode; mainDep?: number; tripId?: string }
/** seats of `answered` trips ("Seat on 9 of 10 trips"). onTime: trips where the train was less than 5 min late. avgDelay is rounded. */
export interface TrainRecord { n: number; seats: number; answered: number; avgDelay: number; onTime: number }
export interface YourTrain extends TrainRecord { tripId: string; dir: Dir; mainFrom: StationCode; mainDep: number; lastDate: string }
export type MessageKind = Contact['id'];
export interface BackupInput {
  savedAt: string; settings: Settings; trips: TripRecord[]; learn: Record<string, { same: number; changed: number }>;
  days: Days; contacts: Contact[]; asked: Record<string, true>;
}
export interface WeekArgs {
  session: Session | null; tt: Timetable; date: string; settings: Settings; days?: Days; today?: TodayOverride | null; health?: Health | null; now: number;
  /** answered holiday questions: then the alert does not say "Today is Christmas." any more */
  asked?: Record<string, true>;
  /** what the board showed on his other days */
  boards?: BoardDay[];
}
