import { DateTime } from "luxon";
import type { AppDependencies } from "../agents/index";
import { AgentFailureError, AgentTimeoutError } from "../agents/types";
import {
  MEAL_TYPE_ORDER,
  REPORT_DEFINITIONS,
  REPORT_DISCLAIMER,
  reportNarrativeOutputSchema,
  type ReportActivityStats,
  type ReportDailyPoint,
  type ReportDietStats,
  type ReportHabits,
  type ReportMetrics,
  type ReportNarrative,
  type ReportPeriod,
  type ReportQuery,
  type ReportRange,
  type ReportResponse,
} from "../domain/report";
import { resolveActivityEnergy } from "../domain/activity";
import { numericToNumber, round2, type MealType } from "../domain/meal";
import { getLocalDayRange } from "../domain/time";
import { ApiError } from "../http/errors";
import { prisma } from "../db";

const REPORT_TIMEOUT_MS = 8_000;

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  agent: "vision" | "report",
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new AgentTimeoutError(agent)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  }) as Promise<T>;
}

/**
 * Computes the half-open local interval for week/month/year. The same
 * aggregation code below is used for every period, only the range changes.
 *   week  -> Monday 00:00 to next Monday 00:00
 *   month -> 1st 00:00 to 1st of next month 00:00
 *   year  -> Jan 1 00:00 to Jan 1 of next year 00:00
 */
export function getReportRange(
  period: ReportPeriod,
  anchor: string,
  timeZone: string,
): ReportRange {
  // Reuse the first-version validator so DST and bad dates/zones follow the
  // exact same rules as the daily meal query.
  getLocalDayRange(anchor, timeZone);

  const anchorDay = DateTime.fromISO(anchor, { zone: timeZone }).startOf("day");
  let start: DateTime;
  let end: DateTime;

  if (period === "week") {
    start = anchorDay.minus({ days: anchorDay.weekday - 1 }).startOf("day");
    end = start.plus({ days: 7 });
  } else if (period === "month") {
    start = anchorDay.startOf("month");
    end = start.plus({ months: 1 });
  } else {
    start = anchorDay.startOf("year");
    end = start.plus({ years: 1 });
  }

  const startDate = start.toISODate();
  const endDate = end.toISODate();
  if (!startDate || !endDate) {
    throw new ApiError(422, "VALIDATION_ERROR", "输入不合法", {
      anchor: "日期不合法，必须是 YYYY-MM-DD",
    });
  }

  return {
    start: start.toUTC().toJSDate(),
    end: end.toUTC().toJSDate(),
    startDate,
    endDate,
    timeZone,
  };
}

/**
 * Rolling local-day window used by phase 4's opt-in "recent 7 days" summary:
 * `[today - (days - 1) 00:00, tomorrow 00:00)` in the user's time zone. The
 * upper bound is exclusive, so exactly `days` local calendar days are covered.
 */
export function getRecentDaysRange(
  timeZone: string,
  days: number,
  now: Date,
): ReportRange {
  if (!Number.isInteger(days) || days < 1 || days > 31) {
    throw new Error(`days 不合法: ${days}`);
  }
  const today = DateTime.fromJSDate(now, { zone: timeZone }).startOf("day");
  if (!today.isValid) {
    throw new ApiError(
      500,
      "INVALID_USER_TIME_ZONE",
      "用户时区配置不合法，请联系管理员",
    );
  }
  const end = today.plus({ days: 1 });
  const start = end.minus({ days });
  const startDate = start.toISODate();
  const endDate = end.toISODate();
  if (!startDate || !endDate) {
    throw new ApiError(500, "INVALID_REPORT_RANGE", "无法计算近 7 天时间范围");
  }
  return {
    start: start.toUTC().toJSDate(),
    end: end.toUTC().toJSDate(),
    startDate,
    endDate,
    timeZone,
  };
}

type ReportAggregation = {
  metrics: ReportMetrics;
  habits: ReportHabits;
  diet: ReportDietStats;
  activity: ReportActivityStats;
  daily: ReportDailyPoint[];
  empty: boolean;
};

type DailyAccumulator = {
  mealCount: number;
  itemCount: number;
  itemsWithKnownEnergy: number;
  itemsWithUnknownEnergy: number;
  energySum: number;
  activitySessions: number;
  activityMinutes: number;
  activityEnergySum: number;
  activityEnergyKnownCount: number;
};

function buildDietStats(metrics: ReportMetrics): ReportDietStats {
  return {
    mealCount: metrics.mealCount,
    mealCountByType: metrics.mealCountByType,
    recordedDays: metrics.recordedDays,
    completeDays: metrics.completeDays,
    partialDays: metrics.partialDays,
    itemCount: metrics.itemCount,
    itemsWithKnownEnergy: metrics.itemsWithKnownEnergy,
    itemsWithUnknownEnergy: metrics.itemsWithUnknownEnergy,
    nutritionCoveragePct: metrics.nutritionCoveragePct,
    energyKcalKnown: metrics.energyKcalKnown,
    proteinGKnown: metrics.proteinGKnown,
    carbsGKnown: metrics.carbsGKnown,
    fatGKnown: metrics.fatGKnown,
    vegetableDays: metrics.vegetableDays,
    photoMealCount: metrics.photoMealCount,
    manualMealCount: metrics.manualMealCount,
  };
}

function buildActivityStats(metrics: ReportMetrics): ReportActivityStats {
  return {
    activitySessions: metrics.activitySessions,
    activityMinutes: metrics.activityMinutes,
    activityDays: metrics.activityDays,
    activityEnergyKcalKnown: metrics.activityEnergyKcalKnown,
  };
}

/**
 * Aggregates confirmed meals/items and activity logs separately, then merges
 * in application code. Drafts are never queried here, so unconfirmed
 * recognition results can never leak into reports.
 */
export async function computeReportAggregation(
  userId: string,
  range: ReportRange,
): Promise<ReportAggregation> {
  const [meals, activities] = await Promise.all([
    prisma.meal_logs.findMany({
      where: {
        user_id: userId,
        eaten_at: { gte: range.start, lt: range.end },
      },
      select: {
        id: true,
        meal_type: true,
        eaten_at: true,
        source: true,
        meal_items: {
          select: {
            energy_kcal: true,
            protein_g: true,
            carbs_g: true,
            fat_g: true,
            food_group: true,
          },
        },
      },
      orderBy: [{ eaten_at: "asc" }, { created_at: "asc" }],
    }),
    prisma.activity_logs.findMany({
      where: {
        user_id: userId,
        started_at: { gte: range.start, lt: range.end },
      },
      select: {
        started_at: true,
        duration_minutes: true,
        intensity: true,
        activity_code: true,
        estimated_energy_kcal: true,
        estimation_method: true,
      },
    }),
  ]);

  const mealCountByType: Record<MealType, number> = {
    breakfast: 0,
    lunch: 0,
    dinner: 0,
    snack: 0,
  };
  for (const type of MEAL_TYPE_ORDER) {
    mealCountByType[type] = 0;
  }

  const mealTypesByDate = new Map<string, Set<string>>();
  const vegetableDates = new Set<string>();
  const recordedDates = new Set<string>();
  const activityDates = new Set<string>();

  // Seed every local day in the half-open range so week/month charts always
  // have the same date axis even for days without any record.
  const dailyMap = new Map<string, DailyAccumulator>();
  const startDay = DateTime.fromISO(range.startDate, {
    zone: range.timeZone,
  }).startOf("day");
  const endDay = DateTime.fromISO(range.endDate, {
    zone: range.timeZone,
  }).startOf("day");
  for (
    let cursor = startDay;
    cursor.isValid && cursor < endDay;
    cursor = cursor.plus({ days: 1 })
  ) {
    const iso = cursor.toISODate();
    if (iso) {
      dailyMap.set(iso, {
        mealCount: 0,
        itemCount: 0,
        itemsWithKnownEnergy: 0,
        itemsWithUnknownEnergy: 0,
        energySum: 0,
        activitySessions: 0,
        activityMinutes: 0,
        activityEnergySum: 0,
        activityEnergyKnownCount: 0,
      });
    }
  }

  let itemCount = 0;
  let itemsWithKnownEnergy = 0;
  let itemsWithUnknownEnergy = 0;
  let energySum = 0;
  let proteinSum = 0;
  let carbsSum = 0;
  let fatSum = 0;
  let knownProteinCount = 0;
  let knownCarbsCount = 0;
  let knownFatCount = 0;
  let photoMealCount = 0;
  let manualMealCount = 0;

  for (const meal of meals) {
    mealCountByType[meal.meal_type as MealType] += 1;
    if (meal.source === "photo") {
      photoMealCount += 1;
    } else {
      manualMealCount += 1;
    }

    const localDate = DateTime.fromJSDate(meal.eaten_at, {
      zone: range.timeZone,
    }).toISODate();
    if (!localDate) {
      continue;
    }

    recordedDates.add(localDate);
    const types = mealTypesByDate.get(localDate) ?? new Set<string>();
    types.add(meal.meal_type);
    mealTypesByDate.set(localDate, types);
    const day = dailyMap.get(localDate);
    if (day) {
      day.mealCount += 1;
    }

    for (const item of meal.meal_items) {
      itemCount += 1;
      const energy = numericToNumber(item.energy_kcal);
      if (energy === null) {
        itemsWithUnknownEnergy += 1;
        if (day) {
          day.itemsWithUnknownEnergy += 1;
        }
      } else {
        itemsWithKnownEnergy += 1;
        energySum += energy;
        if (day) {
          day.itemsWithKnownEnergy += 1;
          day.energySum += energy;
        }
      }
      if (day) {
        day.itemCount += 1;
      }
      const protein = numericToNumber(item.protein_g);
      if (protein !== null) {
        knownProteinCount += 1;
        proteinSum += protein;
      }
      const carbs = numericToNumber(item.carbs_g);
      if (carbs !== null) {
        knownCarbsCount += 1;
        carbsSum += carbs;
      }
      const fat = numericToNumber(item.fat_g);
      if (fat !== null) {
        knownFatCount += 1;
        fatSum += fat;
      }
      if (item.food_group === "vegetable") {
        vegetableDates.add(localDate);
      }
    }
  }

  let completeDays = 0;
  for (const types of mealTypesByDate.values()) {
    if (
      types.has("breakfast") &&
      types.has("lunch") &&
      types.has("dinner")
    ) {
      completeDays += 1;
    }
  }

  const recordedDayCount = recordedDates.size;
  const nutritionCoveragePct =
    itemCount === 0
      ? null
      : Math.round((itemsWithKnownEnergy / itemCount) * 1000) / 10;

  let activityMinutes = 0;
  let activityEnergySum = 0;
  let activityEnergyKnownCount = 0;
  for (const activity of activities) {
    activityMinutes += activity.duration_minutes;
    const localDate = DateTime.fromJSDate(activity.started_at, {
      zone: range.timeZone,
    }).toISODate();
    const day = localDate ? dailyMap.get(localDate) : undefined;
    if (localDate) {
      activityDates.add(localDate);
    }
    if (day) {
      day.activitySessions += 1;
      day.activityMinutes += activity.duration_minutes;
    }
    // Stored MET estimates win; legacy NULL rows with a known activity type
    // are estimated deterministically on read. Unknown types stay null.
    const energy = resolveActivityEnergy(activity).estimatedEnergyKcal;
    if (energy !== null) {
      activityEnergyKnownCount += 1;
      activityEnergySum += energy;
      if (day) {
        day.activityEnergyKnownCount += 1;
        day.activityEnergySum += energy;
      }
    }
  }

  const metrics: ReportMetrics = {
    mealCount: meals.length,
    mealCountByType,
    recordedDays: recordedDayCount,
    completeDays,
    partialDays: recordedDayCount - completeDays,
    itemCount,
    itemsWithKnownEnergy,
    itemsWithUnknownEnergy,
    nutritionCoveragePct,
    energyKcalKnown:
      itemsWithKnownEnergy > 0 ? round2(energySum) : null,
    proteinGKnown: knownProteinCount > 0 ? round2(proteinSum) : null,
    carbsGKnown: knownCarbsCount > 0 ? round2(carbsSum) : null,
    fatGKnown: knownFatCount > 0 ? round2(fatSum) : null,
    vegetableDays: vegetableDates.size,
    photoMealCount,
    manualMealCount,
    activitySessions: activities.length,
    activityMinutes,
    activityDays: activityDates.size,
    activityEnergyKcalKnown:
      activityEnergyKnownCount > 0 ? round2(activityEnergySum) : null,
  };

  const habits: ReportHabits = {
    recordedDays: recordedDayCount,
    completeDays,
    vegetableDays: vegetableDates.size,
    nutritionCoveragePct,
    activityDays: activityDates.size,
    evidence: {
      recordedDates: [...recordedDates].sort(),
      vegetableDates: [...vegetableDates].sort(),
      activityDates: [...activityDates].sort(),
    },
  };

  const daily: ReportDailyPoint[] = [...dailyMap.entries()].map(
    ([date, day]) => ({
      date,
      mealCount: day.mealCount,
      itemCount: day.itemCount,
      itemsWithKnownEnergy: day.itemsWithKnownEnergy,
      itemsWithUnknownEnergy: day.itemsWithUnknownEnergy,
      energyKcalKnown:
        day.itemsWithKnownEnergy > 0 ? round2(day.energySum) : null,
      activitySessions: day.activitySessions,
      activityMinutes: day.activityMinutes,
      activityEnergyKcalKnown:
        day.activityEnergyKnownCount > 0
          ? round2(day.activityEnergySum)
          : null,
    }),
  );

  return {
    metrics,
    habits,
    diet: buildDietStats(metrics),
    activity: buildActivityStats(metrics),
    daily,
    empty: meals.length === 0 && activities.length === 0,
  };
}

async function buildNarrative(
  period: ReportPeriod,
  metrics: ReportMetrics,
  habits: ReportHabits,
  diet: ReportDietStats,
  activity: ReportActivityStats,
  empty: boolean,
  deps: AppDependencies,
  testSignal: string | undefined,
): Promise<ReportNarrative> {
  if (empty) {
    return {
      status: "empty",
      headline: "该时段没有饮食或运动记录",
      sections: [],
      caveats: ["没有记录不代表没有摄入，只表示该时段还没有已确认的数据。"],
      disclaimer: REPORT_DISCLAIMER,
    };
  }

  try {
    const rawOutput = await withTimeout(
      deps.reportAgent.generate({
        schemaVersion: "report-input/v1",
        period,
        locale: "zh-CN",
        metrics,
        habits,
        diet,
        activity,
        definitions: REPORT_DEFINITIONS,
        testSignal,
      }),
      REPORT_TIMEOUT_MS,
      "report",
    );
    const parsed = reportNarrativeOutputSchema.safeParse(rawOutput);
    if (!parsed.success) {
      throw new AgentFailureError("report", "报告解读未通过结构校验");
    }

    const validMetricKeys = new Set([
      ...Object.keys(metrics),
      ...Object.keys(diet),
      ...Object.keys(activity),
    ]);
    const sections = parsed.data.sections
      .map((section) => ({
        key: section.key,
        metricKeys: section.metricKeys.filter((key) => validMetricKeys.has(key)),
        text: section.text,
      }))
      .filter((section) => section.metricKeys.length > 0);

    return {
      status: "ok",
      headline: parsed.data.headline,
      sections,
      caveats: parsed.data.caveats,
      disclaimer: parsed.data.disclaimer,
    };
  } catch (error) {
    console.warn("[reports] narrative unavailable", {
      period,
      error:
        error instanceof AgentTimeoutError
          ? "timeout"
          : error instanceof Error
            ? error.message
            : String(error),
    });
    return {
      status: "unavailable",
      headline: "",
      sections: [],
      caveats: ["报告解读暂时不可用，以上统计仍为已确认记录的汇总。"],
      disclaimer: REPORT_DISCLAIMER,
    };
  }
}

export async function getReport(
  userId: string,
  userTimeZone: string,
  query: ReportQuery,
  deps: AppDependencies,
  testSignal: string | undefined,
): Promise<ReportResponse> {
  const anchor =
    query.anchor ?? DateTime.now().setZone(userTimeZone).toISODate();
  if (!anchor) {
    throw new ApiError(500, "INVALID_USER_TIME_ZONE", "用户时区配置不合法，请联系管理员");
  }

  const range = getReportRange(query.period, anchor, userTimeZone);
  const { metrics, habits, diet, activity, daily, empty } =
    await computeReportAggregation(userId, range);
  const narrative = await buildNarrative(
    query.period,
    metrics,
    habits,
    diet,
    activity,
    empty,
    deps,
    testSignal,
  );

  return {
    period: query.period,
    range: {
      start: range.startDate,
      end: range.endDate,
      timeZone: userTimeZone,
    },
    empty,
    diet,
    activity,
    metrics,
    habits,
    daily,
    narrative,
  };
}
