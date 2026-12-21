import type {
  Activity,
  ActivityIntensity,
  ActivityType,
} from "../api/activities";

/**
 * Deterministic MET-based activity energy estimate (v1), mirrored from
 * `backend/src/domain/activity.ts`. There is no user weight field yet, so a
 * documented reference weight of 60 kg is used. Both sides must stay in sync so
 * the report charts show the same kcal even when an older backend did not
 * persist/return an estimate.
 */
export const ACTIVITY_ENERGY_DEFAULT_WEIGHT_KG = 60;
export const ACTIVITY_ENERGY_ESTIMATION_METHOD = "met_estimate_v1";
const ACTIVITY_ENERGY_CALCULATION_VERSION = "met-v1";
const MIN_ACTIVITY_MINUTES = 1;
const MAX_ACTIVITY_MINUTES = 1440;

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

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * kcal = MET x weightKg x (durationMinutes / 60), rounded to two decimals.
 * `intensity === null` uses the base MET.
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
  return {
    energyKcal: round2(
      met * ACTIVITY_ENERGY_DEFAULT_WEIGHT_KG * (durationMinutes / 60),
    ),
    method: ACTIVITY_ENERGY_ESTIMATION_METHOD,
    met,
    weightKg: ACTIVITY_ENERGY_DEFAULT_WEIGHT_KG,
    calculationVersion: ACTIVITY_ENERGY_CALCULATION_VERSION,
  };
}

/**
 * Energy shown for one activity row. A stored server estimate always wins.
 * Older backends returned `estimatedEnergyKcal: null` (and may predate the
 * estimate columns), so known activity types fall back to the same MET
 * formula; unknown/legacy types stay `null` (never 0).
 */
export function activityEnergyKcal(
  activity: Pick<
    Activity,
    "activityType" | "durationMinutes" | "intensity" | "estimatedEnergyKcal"
  >,
): number | null {
  if (activity.estimatedEnergyKcal !== null) {
    return activity.estimatedEnergyKcal;
  }
  if (!activity.activityType) {
    return null;
  }
  return (
    estimateActivityEnergy(
      activity.activityType,
      activity.durationMinutes,
      activity.intensity,
    )?.energyKcal ?? null
  );
}
