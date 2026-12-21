import { z } from "zod";
import { numericToNumber, round2, type NumericLike } from "./meal";

/**
 * Everyday activities supported by the third version. The code is persisted
 * in `activity_logs.activity_code` and the Chinese name in
 * `activity_logs.activity_name`; every option maps to an existing column, no
 * schema change is required.
 */
export const ACTIVITY_TYPE_CODES = [
  "walking",
  "brisk_walking",
  "cycling",
  "running",
  "swimming",
  "strength_training",
] as const;

export type ActivityType = (typeof ACTIVITY_TYPE_CODES)[number];

export const ACTIVITY_TYPE_NAMES: Record<ActivityType, string> = {
  walking: "步行",
  brisk_walking: "快走",
  cycling: "骑行",
  running: "跑步",
  swimming: "游泳",
  strength_training: "力量训练",
};

/** Must match the database CHECK constraint on activity_logs.intensity. */
export const ACTIVITY_INTENSITIES = ["light", "moderate", "vigorous"] as const;
export type ActivityIntensity = (typeof ACTIVITY_INTENSITIES)[number];

export const ACTIVITY_INTENSITY_NAMES: Record<ActivityIntensity, string> = {
  light: "低强度",
  moderate: "中等强度",
  vigorous: "高强度",
};

/** Must match the database CHECK on duration_minutes (1..1440) and integer type. */
export const MIN_ACTIVITY_MINUTES = 1;
export const MAX_ACTIVITY_MINUTES = 1440;

/**
 * Deterministic MET-based activity energy estimate (v1). There is no user
 * weight field yet, so a documented reference weight of 60 kg is used. The
 * same constants and formula are mirrored in
 * `frontend/src/utils/activityEnergy.ts` for the old-backend chart fallback;
 * keep both files in sync.
 */
export const ACTIVITY_ENERGY_DEFAULT_WEIGHT_KG = 60;
export const ACTIVITY_ENERGY_ESTIMATION_METHOD = "met_estimate_v1";
export const ACTIVITY_ENERGY_CALCULATION_VERSION = "met-v1";

/** Base MET at moderate intensity (unspecified intensity uses the base). */
const ACTIVITY_BASE_MET: Record<ActivityType, number> = {
  walking: 3.5,
  brisk_walking: 4.3,
  cycling: 6.8,
  running: 8.3,
  swimming: 7.0,
  strength_training: 3.8,
};

const ACTIVITY_INTENSITY_FACTOR: Record<ActivityIntensity, number> = {
  light: 0.8,
  moderate: 1,
  vigorous: 1.3,
};

export type ActivityEnergyEstimate = {
  energyKcal: number;
  method: string;
  met: number;
  weightKg: number;
  calculationVersion: string;
};

/**
 * kcal = MET x weightKg x (durationMinutes / 60), rounded to two decimals.
 * Returns null only for invalid input; all supported activity types have a
 * positive MET below the database CHECK limit (0 < met < 30).
 */
export function estimateActivityEnergy(
  activityType: ActivityType,
  durationMinutes: number,
  intensity: ActivityIntensity | null = null,
): ActivityEnergyEstimate | null {
  if (
    !Number.isInteger(durationMinutes) ||
    durationMinutes < MIN_ACTIVITY_MINUTES ||
    durationMinutes > MAX_ACTIVITY_MINUTES
  ) {
    return null;
  }
  const baseMet = ACTIVITY_BASE_MET[activityType];
  if (baseMet === undefined) {
    return null;
  }
  const factor = intensity ? ACTIVITY_INTENSITY_FACTOR[intensity] : 1;
  const met = round2(baseMet * factor);
  if (!(met > 0 && met < 30)) {
    return null;
  }
  const energyKcal = round2(
    met * ACTIVITY_ENERGY_DEFAULT_WEIGHT_KG * (durationMinutes / 60),
  );
  return {
    energyKcal,
    method: ACTIVITY_ENERGY_ESTIMATION_METHOD,
    met,
    weightKg: ACTIVITY_ENERGY_DEFAULT_WEIGHT_KG,
    calculationVersion: ACTIVITY_ENERGY_CALCULATION_VERSION,
  };
}

const ISO_DATETIME_WITH_OFFSET_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

export const startedAtSchema = z
  .string()
  .regex(
    ISO_DATETIME_WITH_OFFSET_RE,
    "必须是带时区的 ISO 8601 时间，例如 2026-12-20T12:15:00+08:00",
  )
  .refine((value) => !Number.isNaN(Date.parse(value)), "时间不合法");

export const activityInputSchema = z
  .strictObject({
    activityType: z.enum(ACTIVITY_TYPE_CODES, { message: "活动类型不合法" }),
    startedAt: startedAtSchema,
    durationMinutes: z
      .number({ message: "时长必须是数字" })
      .int("时长必须是整数分钟")
      .min(MIN_ACTIVITY_MINUTES, "时长至少 1 分钟")
      .max(MAX_ACTIVITY_MINUTES, "时长不能超过 1440 分钟"),
    intensity: z
      .enum(ACTIVITY_INTENSITIES, {
        message: "强度只能是 light、moderate 或 vigorous",
      })
      .optional(),
  })
  .strict();

export type ActivityInput = z.infer<typeof activityInputSchema>;

export type ActivityRecord = {
  id: string;
  activity_name: string;
  activity_code: string | null;
  started_at: Date;
  duration_minutes: number;
  intensity: string | null;
  estimated_energy_kcal: NumericLike;
  estimation_method: string | null;
  created_at: Date;
};

export type ActivityDto = {
  id: string;
  activityType: ActivityType | null;
  activityName: string;
  startedAt: string;
  durationMinutes: number;
  intensity: ActivityIntensity | null;
  estimatedEnergyKcal: number | null;
  estimationMethod: string | null;
  createdAt: string;
};

function isActivityType(value: string | null): value is ActivityType {
  return (
    value !== null &&
    (ACTIVITY_TYPE_CODES as readonly string[]).includes(value)
  );
}

function isActivityIntensity(value: string | null): value is ActivityIntensity {
  return (
    value !== null &&
    (ACTIVITY_INTENSITIES as readonly string[]).includes(value)
  );
}

export type StoredActivityEnergy = {
  activity_code: string | null;
  duration_minutes: number;
  intensity: string | null;
  estimated_energy_kcal: NumericLike;
  estimation_method: string | null;
};

export type ResolvedActivityEnergy = {
  estimatedEnergyKcal: number | null;
  estimationMethod: string | null;
};

/**
 * Resolves the stored activity energy. Rows written before the MET estimate
 * existed have NULL energy; they are deterministically estimated on read from
 * the saved activity type, duration and intensity so history also contributes
 * to the report. Rows with an unknown/legacy activity code stay unknown (null,
 * never 0). Stored non-null values always win.
 */
export function resolveActivityEnergy(
  activity: StoredActivityEnergy,
): ResolvedActivityEnergy {
  const stored = numericToNumber(activity.estimated_energy_kcal);
  if (stored !== null) {
    return {
      estimatedEnergyKcal: stored,
      estimationMethod: activity.estimation_method,
    };
  }
  if (!isActivityType(activity.activity_code)) {
    return { estimatedEnergyKcal: null, estimationMethod: null };
  }
  const estimate = estimateActivityEnergy(
    activity.activity_code,
    activity.duration_minutes,
    isActivityIntensity(activity.intensity) ? activity.intensity : null,
  );
  if (!estimate) {
    return { estimatedEnergyKcal: null, estimationMethod: null };
  }
  return {
    estimatedEnergyKcal: estimate.energyKcal,
    estimationMethod: estimate.method,
  };
}

export function toActivityDto(activity: ActivityRecord): ActivityDto {
  const energy = resolveActivityEnergy(activity);
  return {
    id: activity.id,
    activityType: isActivityType(activity.activity_code)
      ? activity.activity_code
      : null,
    activityName: activity.activity_name,
    startedAt: activity.started_at.toISOString(),
    durationMinutes: activity.duration_minutes,
    intensity: isActivityIntensity(activity.intensity)
      ? activity.intensity
      : null,
    estimatedEnergyKcal: energy.estimatedEnergyKcal,
    estimationMethod: energy.estimationMethod,
    createdAt: activity.created_at.toISOString(),
  };
}
