import { request } from "./meals";

export const ACTIVITY_OPTIONS = [
  { value: "walking", label: "步行" },
  { value: "brisk_walking", label: "快走" },
  { value: "cycling", label: "骑行" },
  { value: "running", label: "跑步" },
  { value: "swimming", label: "游泳" },
  { value: "strength_training", label: "力量训练" },
] as const;

export type ActivityType = (typeof ACTIVITY_OPTIONS)[number]["value"];

export const INTENSITY_OPTIONS = [
  { value: "light", label: "低强度" },
  { value: "moderate", label: "中等强度" },
  { value: "vigorous", label: "高强度" },
] as const;

export type ActivityIntensity = (typeof INTENSITY_OPTIONS)[number]["value"];

export type Activity = {
  id: string;
  activityType: ActivityType | null;
  activityName: string;
  startedAt: string;
  durationMinutes: number;
  intensity: ActivityIntensity | null;
  /**
   * MET-based estimate (default reference weight 60 kg), persisted by current
   * backends. Older backends returned NULL for every row; `utils/activityEnergy`
   * falls back to the same documented formula for known activity types and
   * keeps unknown/legacy types NULL (never 0).
   */
  estimatedEnergyKcal: number | null;
  estimationMethod: string | null;
  createdAt: string;
};

export type CreateActivityInput = {
  activityType: ActivityType;
  startedAt: string;
  durationMinutes: number;
  intensity?: ActivityIntensity;
};

export function getActivities(date: string): Promise<Activity[]> {
  return request<Activity[]>(
    `/api/activities?date=${encodeURIComponent(date)}`,
  );
}

export function createActivity(input: CreateActivityInput): Promise<Activity> {
  return request<Activity>("/api/activities", {
    method: "POST",
    body: JSON.stringify(input),
  });
}
