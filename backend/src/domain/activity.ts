import { z } from "zod";
import { numericToNumber, type NumericLike } from "./meal";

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

export function toActivityDto(activity: ActivityRecord): ActivityDto {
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
    // Unknown energy is stored as NULL together with NULL estimation_method.
    estimatedEnergyKcal: numericToNumber(activity.estimated_energy_kcal),
    estimationMethod: activity.estimation_method,
    createdAt: activity.created_at.toISOString(),
  };
}
