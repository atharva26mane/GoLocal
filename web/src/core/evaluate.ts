import type { Days, LiveMap, Option, Settings, Timetable } from './types.ts';
import type { EvalLeg, Evaluation } from './params.ts';
import { delaysNow } from './delays.ts';
import { daySettings } from './holidays.ts';
import { wrapNow } from './time.ts';

/** The plan with today's delays (rule 13). */
export function evaluate(option: Option, live: LiveMap | undefined, tt: Timetable, date: string, now: number, settings: Settings, days?: Days): Evaluation {
  const d = delaysNow(live, tt, date, wrapNow(now, option.legs[0]?.dep ?? now));
  const legs: EvalLeg[] = option.legs.map((l) => {
    const { delay, source, behind, old } = d.ofLeg(l);
    return { dep: l.dep + delay, arr: l.arr + delay, delay, source, ...(behind ? { behind } : {}), ...(old ? { old } : {}) };
  });
  const brokenAt = legs.findIndex((l, i) => i > 0 && legs[i - 1]!.arr + (option.gap ?? settings.changeMin) > l.dep);
  const last = legs[legs.length - 1]?.delay ?? 0;
  const reachPlace = option.reachPlace + last;
  return {
    legs, broken: brokenAt > 0, ...(brokenAt > 0 ? { brokenAt } : {}),
    reachStation: option.reachStation + last, reachPlace,
    lateMin: option.dir === 'office' ? Math.max(0, reachPlace - daySettings(settings, days, date).officeBy) : 0,
  };
}
