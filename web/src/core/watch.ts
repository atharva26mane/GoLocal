/** What Android watches while the app is closed. */
import type { Option, Session, Settings, Timetable, WatchPlan } from './types.ts';
import { usualPlan } from './options.ts';
import { addDays, isWorkday, weekday } from './time.ts';

const sameTrains = (a: Option, b: Option | null) => !!b && a.legs.map((l) => l.tripId + l.from).join() === b.legs.map((l) => l.tripId + l.from).join();

/**
 * date null = the usual morning, every day the schedule is on. A dated plan is only for today: the way home, or another
 * way to office than usual. A dated plan without legs means "no alerts from now on today": he is still choosing, or he
 * is in office already, so the trains of the usual plan are none of his business any more.
 * legs of the usual morning are empty only when the timetable has no way to office at all.
 */
export function watchPlanFor(session: Session | null, tt: Timetable, date: string, settings: Settings): WatchPlan {
  const workday = isWorkday(date) ? date : addDays(date, weekday(date) === 6 ? 2 : 1);
  const usual = usualPlan({ tt, date: workday, settings });
  const own = session && !session.done && session.option?.legs.length ? session.option : null;
  const quiet = !!session && !own && (!session.done || session.dir === 'office');
  const dated = quiet || (!!own && !(session!.dir === 'office' && sameTrains(own, usual)));
  const legs = quiet ? [] : (dated ? own : usual)?.legs ?? [], home = dated && session!.dir === 'home';
  return {
    v: 1, dir: home ? 'home' : 'office', date: dated ? session!.date : null,
    legs: legs.map(({ tripId, line, from, to, dep, arr }) => ({ tripId, line, from, to, dep, arr })),
    changeMin: settings.changeMin, lateAlertMin: settings.lateAlertMin, leaveLeadMin: settings.leaveLeadMin,
    alerts: settings.alerts, vibrate: settings.vibrate,
    walkEndMin: home ? settings.homeWalkMin : settings.digToOfficeMin, endName: home ? 'home' : 'office',
  };
}
