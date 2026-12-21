import { request } from "./meals";

export type ReportPeriod = "week" | "month" | "year";

export type ReportDietStats = {
  mealCount: number;
  mealCountByType: Record<"breakfast" | "lunch" | "dinner" | "snack", number>;
  recordedDays: number;
  completeDays: number;
  partialDays: number;
  itemCount: number;
  itemsWithKnownEnergy: number;
  itemsWithUnknownEnergy: number;
  nutritionCoveragePct: number | null;
  energyKcalKnown: number | null;
  proteinGKnown: number | null;
  carbsGKnown: number | null;
  fatGKnown: number | null;
  vegetableDays: number;
  photoMealCount: number;
  manualMealCount: number;
};

export type ReportActivityStats = {
  activitySessions: number;
  activityMinutes: number;
  activityDays: number;
  activityEnergyKcalKnown: number | null;
};

export type ReportNarrativeSection = {
  key: string;
  metricKeys: string[];
  text: string;
};

export type ReportNarrative = {
  status: "ok" | "unavailable" | "empty";
  headline: string;
  sections: ReportNarrativeSection[];
  caveats: string[];
  disclaimer: string;
};

/**
 * One local calendar day inside the report range. `energyKcalKnown` is null
 * when no item has usable energy (unknown, never 0); a day with no meals is
 * distinguished by `mealCount === 0`. `activityEnergyKcalKnown` follows the
 * same rule for estimated activity energy; it is optional because v7 backends
 * omitted it and the charts backfill it from `/api/activities`.
 */
export type ReportDailyPoint = {
  date: string;
  mealCount: number;
  itemCount: number;
  itemsWithKnownEnergy: number;
  itemsWithUnknownEnergy: number;
  energyKcalKnown: number | null;
  activitySessions: number;
  activityMinutes: number;
  activityEnergyKcalKnown?: number | null;
};

export type ReportResponse = {
  period: ReportPeriod;
  range: {
    start: string;
    end: string;
    timeZone: string;
  };
  empty: boolean;
  diet: ReportDietStats;
  activity: ReportActivityStats;
  habits: {
    recordedDays: number;
    completeDays: number;
    vegetableDays: number;
    nutritionCoveragePct: number | null;
    activityDays: number;
    evidence: {
      recordedDates: string[];
      vegetableDates: string[];
      activityDates: string[];
    };
  };
  /** Every local day in [range.start, range.end), chronological. */
  daily: ReportDailyPoint[];
  narrative: ReportNarrative;
};

export function getReport(
  period: ReportPeriod,
  anchor?: string,
): Promise<ReportResponse> {
  const query = new URLSearchParams({ period });
  if (anchor) {
    query.set("anchor", anchor);
  }
  return request<ReportResponse>(`/api/reports?${query.toString()}`);
}
