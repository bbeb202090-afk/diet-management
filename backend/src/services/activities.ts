import { prisma } from "../db";
import {
  ACTIVITY_TYPE_NAMES,
  toActivityDto,
  type ActivityDto,
  type ActivityInput,
} from "../domain/activity";
import { getLocalDayRange } from "../domain/time";

/**
 * Persists an activity log. Identity always comes from the session user.
 *
 * Energy is intentionally left unknown (estimated_energy_kcal and
 * estimation_method both NULL): the current data does not include a reliable
 * validated weight + MET basis, and an Agent/model must never guess a calorie
 * number into the database. The CHECK constraint requires those two columns to
 * be NULL together.
 */
export async function createActivity(
  userId: string,
  input: ActivityInput,
): Promise<ActivityDto> {
  const activity = await prisma.activity_logs.create({
    data: {
      user_id: userId,
      activity_code: input.activityType,
      activity_name: ACTIVITY_TYPE_NAMES[input.activityType],
      started_at: new Date(input.startedAt),
      duration_minutes: input.durationMinutes,
      intensity: input.intensity ?? null,
      estimated_energy_kcal: null,
      estimation_method: null,
      met_value: null,
      weight_kg: null,
      calculation_version: null,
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
