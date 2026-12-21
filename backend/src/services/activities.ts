import { prisma } from "../db";
import {
  ACTIVITY_TYPE_NAMES,
  estimateActivityEnergy,
  toActivityDto,
  type ActivityDto,
  type ActivityInput,
} from "../domain/activity";
import { getLocalDayRange } from "../domain/time";

/**
 * Persists an activity log. Identity always comes from the session user.
 *
 * Energy is a deterministic local estimate (MET x reference weight 60kg x
 * hours), persisted together with its method, MET, weight and calculation
 * version so every number can be traced and recomputed. It is never produced
 * by an Agent/model and the client cannot inject it. The CHECK constraint
 * requires `estimated_energy_kcal` and `estimation_method` to be NULL together.
 */
export async function createActivity(
  userId: string,
  input: ActivityInput,
): Promise<ActivityDto> {
  const estimate = estimateActivityEnergy(
    input.activityType,
    input.durationMinutes,
    input.intensity ?? null,
  );
  const activity = await prisma.activity_logs.create({
    data: {
      user_id: userId,
      activity_code: input.activityType,
      activity_name: ACTIVITY_TYPE_NAMES[input.activityType],
      started_at: new Date(input.startedAt),
      duration_minutes: input.durationMinutes,
      intensity: input.intensity ?? null,
      estimated_energy_kcal: estimate?.energyKcal ?? null,
      estimation_method: estimate?.method ?? null,
      met_value: estimate?.met ?? null,
      weight_kg: estimate?.weightKg ?? null,
      calculation_version: estimate?.calculationVersion ?? null,
    },
  });

  return toActivityDto(activity);
}

export async function listActivities(
  userId: string,
  date: string,
  timeZone: string,
): Promise<ActivityDto[]> {
  const { start, end } = getLocalDayRange(date, timeZone);

  const activities = await prisma.activity_logs.findMany({
    where: {
      user_id: userId,
      started_at: {
        gte: start,
        lt: end,
      },
    },
    orderBy: [{ started_at: "asc" }, { created_at: "asc" }, { id: "asc" }],
  });

  return activities.map(toActivityDto);
}
