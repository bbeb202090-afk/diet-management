import { z } from "zod";
import { MEAL_TYPES, type MealType } from "./meal";
import { dateSchema, type LocalDayRange } from "./time";

export const REPORT_PERIODS = ["week", "month", "year"] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

export const reportQuerySchema = z.object({
  period: z.enum(REPORT_PERIODS, { message: "period 只能是 week、month 或 year" }),
  anchor: z
    .string()
    .regex(dateSchema, "日期格式必须是 YYYY-MM-DD")
    .optional(),
});

export type ReportQuery = z.infer<typeof reportQuerySchema>;

export const REPORT_DISCLAIMER = "仅用于饮食记录回顾，不构成医疗建议。";

export const REPORT_DEFINITIONS: Record<string, string> = {
  mealCount: "区间内的餐次数量",
  recordedDays: "有至少一餐的不同本地日期数",
  completeDays: "早餐、午餐、晚餐都有记录的天数",
  partialDays: "有记录但没有覆盖早午晚三餐的天数",
  nutritionCoveragePct: "有可用热量明细占全部明细的比例",
  energyKcalKnown: "仅已知热量明细的合计，不代表全部摄入",
  proteinGKnown: "仅已知蛋白质明细的合计",
  itemsWithUnknownEnergy: "没有可用热量数据的明细数量",
  vegetableDays: "记录了明确属于蔬菜分组的食物的天数",
  activitySessions: "区间内的运动次数",
  activityMinutes: "区间内运动的累计分钟数",
  activityDays: "有至少一次运动的不同本地日期数",
  activityEnergyKcalKnown:
    "按活动类型、强度与时长用 MET 估算的运动消耗合计（默认按 60kg 体重，仅作参考）",
};

export type ReportMetrics = {
  mealCount: number;
  mealCountByType: Record<MealType, number>;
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
  activitySessions: number;
  activityMinutes: number;
  activityDays: number;
  activityEnergyKcalKnown: number | null;
};

/** Diet-only aggregate handed to the report Agent as one group. */
export type ReportDietStats = {
  mealCount: number;
  mealCountByType: Record<MealType, number>;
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

/** Activity-only aggregate handed to the report Agent as one group. */
export type ReportActivityStats = {
  activitySessions: number;
  activityMinutes: number;
  activityDays: number;
  activityEnergyKcalKnown: number | null;
};

/**
 * One local calendar day inside the report range. Days without any record are
 * still present so charts can align every day on the same x axis; a day with
 * meals whose items all lack energy keeps `energyKcalKnown = null` (unknown,
 * never 0) and is distinguished from a day with no meals by `mealCount`.
 * `activityEnergyKcalKnown` follows the same rule: null when there is no
 * activity or when all sessions have an unknown activity type, never 0.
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
  activityEnergyKcalKnown: number | null;
};

export type ReportHabits = {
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

export const reportNarrativeOutputSchema = z.strictObject({
  schemaVersion: z.literal("report/v1"),
  headline: z.string().trim().min(1).max(200),
  sections: z
    .array(
      z.strictObject({
        key: z.string().trim().min(1).max(40),
        metricKeys: z.array(z.string().trim().min(1).max(60)).min(1).max(12),
        text: z.string().trim().min(1).max(600),
      }),
    )
    .max(8),
  caveats: z.array(z.string().trim().min(1).max(300)).max(10),
  disclaimer: z.string().trim().min(1).max(300),
});

export type ReportNarrativeOutput = z.infer<typeof reportNarrativeOutputSchema>;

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

export type ReportAgentInput = {
  schemaVersion: "report-input/v1";
  period: ReportPeriod;
  locale: "zh-CN";
  /** Backward-compatible flat view of all metrics. */
  metrics: ReportMetrics;
  habits: ReportHabits;
  /** Diet and activity are aggregated separately and given to the Agent as two groups. */
  diet: ReportDietStats;
  activity: ReportActivityStats;
  definitions: Record<string, string>;
};

export type ReportResponse = {
  period: ReportPeriod;
  range: {
    start: string;
    end: string;
    timeZone: string;
  };
  empty: boolean;
  /** Separate aggregate groups (also flattened into `metrics` for compatibility). */
  diet: ReportDietStats;
  activity: ReportActivityStats;
  metrics: ReportMetrics;
  habits: ReportHabits;
  /** Every local day in `[range.start, range.end)`, in chronological order. */
  daily: ReportDailyPoint[];
  narrative: ReportNarrative;
};

export type ReportRange = LocalDayRange & {
  startDate: string;
  endDate: string;
  timeZone: string;
};

export const MEAL_TYPE_ORDER = MEAL_TYPES;
