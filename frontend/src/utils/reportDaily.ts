import { getActivities, type Activity } from "../api/activities";
import { getMeals, type Meal } from "../api/meals";
import type { ReportDailyPoint, ReportResponse } from "../api/reports";
import { activityEnergyKcal, round2 } from "./activityEnergy";
import { addDays, isValidDateString } from "./date";

/**
 * Every local calendar day in the half-open range `[start, end)`, matching the
 * backend report range (`end` is exclusive, e.g. 2026-12-14 for that week).
 */
export function localDatesInRange(start: string, end: string): string[] {
  if (!isValidDateString(start) || !isValidDateString(end)) {
    return [];
  }
  const dates: string[] = [];
  let cursor = start;
  // Week/Month charts need at most 31 days; 400 also covers a leap-year range.
  for (let guard = 0; guard < 400 && cursor < end; guard += 1) {
    dates.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return dates;
}

/**
 * Builds one daily chart point from the meals and activities of a local day.
 * Empty energy stays `null` (unknown, never 0) and is distinguished from "no
 * record" by mealCount/activitySessions.
 */
export function pointFromDay(
  date: string,
  meals: Meal[],
  activities: Activity[],
): ReportDailyPoint {
  let itemCount = 0;
  let itemsWithKnownEnergy = 0;
  let energySum = 0;
  for (const meal of meals) {
    for (const item of meal.items) {
      itemCount += 1;
      if (item.energyKcal !== null) {
        itemsWithKnownEnergy += 1;
        energySum += item.energyKcal;
      }
    }
  }

  let activityMinutes = 0;
  let activityEnergySum = 0;
  let activityEnergyKnownCount = 0;
  for (const activity of activities) {
    activityMinutes += activity.durationMinutes;
    const energy = activityEnergyKcal(activity);
    if (energy !== null) {
      activityEnergyKnownCount += 1;
      activityEnergySum += energy;
    }
  }

  return {
    date,
    mealCount: meals.length,
    itemCount,
    itemsWithKnownEnergy,
    itemsWithUnknownEnergy: itemCount - itemsWithKnownEnergy,
    energyKcalKnown:
      itemsWithKnownEnergy > 0 ? round2(energySum) : null,
    activitySessions: activities.length,
    activityMinutes,
    activityEnergyKcalKnown:
      activityEnergyKnownCount > 0 ? round2(activityEnergySum) : null,
  };
}

/**
 * Fallback for an older backend whose `/api/reports` payload has no `daily`
 * array: fetch the per-day meals and activities for the report range in
 * parallel and aggregate the same daily points on the client.
 */
export async function fetchFullDailyFallback(
  report: ReportResponse,
): Promise<ReportDailyPoint[]> {
  const dates = localDatesInRange(report.range.start, report.range.end);
  return Promise.all(
    dates.map(async (date) => {
      const [meals, activities] = await Promise.all([
        getMeals(date),
        getActivities(date),
      ]);
      return pointFromDay(date, meals, activities);
    }),
  );
}

/**
 * Upgrades a v7-style `daily` array that predates `activityEnergyKcalKnown`.
 * Only days with recorded sessions need a request; their kcal is summed from
 * `/api/activities?date=` with the shared MET formula. Days without sessions
 * get `null`, and any value already present on a point is preserved.
 */
export async function enrichActivityEnergyForDays(
  daily: ReportDailyPoint[],
): Promise<ReportDailyPoint[]> {
  return Promise.all(
    daily.map(async (point) => {
      if (point.activityEnergyKcalKnown !== undefined) {
        return point;
      }
      if (point.activitySessions <= 0 && point.activityMinutes <= 0) {
        return { ...point, activityEnergyKcalKnown: null };
      }
      const activities = await getActivities(point.date);
      let minutes = 0;
      let knownSum = 0;
      let knownCount = 0;
      for (const activity of activities) {
        minutes += activity.durationMinutes;
        const energy = activityEnergyKcal(activity);
        if (energy !== null) {
          knownCount += 1;
          knownSum += energy;
        }
      }
      const sessionCount = activities.length || point.activitySessions;
      const totalMinutes = activities.length ? minutes : point.activityMinutes;
      return {
        ...point,
        activitySessions: sessionCount,
        activityMinutes: totalMinutes,
        activityEnergyKcalKnown: knownCount > 0 ? round2(knownSum) : null,
      };
    }),
  );
}
