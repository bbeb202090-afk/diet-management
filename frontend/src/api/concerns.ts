import { request } from "./meals";
import type { ReportActivityStats, ReportDietStats } from "./reports";

export const PLAN_CATEGORY_OPTIONS = [
  { value: "diet", label: "饮食" },
  { value: "activity", label: "运动" },
  { value: "other", label: "其他" },
] as const;

export type PlanCategory = (typeof PLAN_CATEGORY_OPTIONS)[number]["value"];
export type PlanStatus = "draft" | "adopted";

export function planCategoryLabel(category: PlanCategory): string {
  return (
    PLAN_CATEGORY_OPTIONS.find((option) => option.value === category)?.label ??
    "其他"
  );
}

export type ConcernFactor = {
  title: string;
  explanation: string;
};

export type ConcernAction = {
  title: string;
  suggestion: string;
};

export type ConcernAnalysis = {
  id: string;
  concernId: string;
  summary: string;
  factors: ConcernFactor[];
  actions: ConcernAction[];
  caveats: string[];
  disclaimer: string;
  modelName: string;
  createdAt: string;
};

export type PlanItem = {
  id: string;
  planId: string;
  category: PlanCategory;
  title: string;
  details: string;
  position: number;
};

export type PlanRecentSummary = {
  included: boolean;
  range: {
    start: string;
    end: string;
    timeZone: string;
  } | null;
  empty: boolean | null;
  diet: ReportDietStats | null;
  activity: ReportActivityStats | null;
};

export type WeeklyPlan = {
  id: string;
  concernId: string;
  analysisId: string | null;
  status: PlanStatus;
  title: string;
  summary: string;
  inputs: {
    availableTime: string | null;
    dietaryPreferences: string | null;
    activityLimitations: string | null;
    includeRecentSummary: boolean;
  };
  recentSummary: PlanRecentSummary;
  caveats: string[];
  disclaimer: string;
  modelName: string;
  adoptedAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: PlanItem[];
};

export type ConcernSummary = {
  id: string;
  title: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  latestAnalysisAt: string | null;
  latestPlan: {
    id: string;
    title: string;
    status: PlanStatus;
    updatedAt: string;
  } | null;
};

export type ConcernDetail = {
  id: string;
  title: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  latestAnalysis: ConcernAnalysis | null;
  latestPlan: WeeklyPlan | null;
};

export type ConcernCreateInput = {
  title: string;
  description: string;
};

export type ConcernUpdateInput = {
  title?: string;
  description?: string;
};

export type WeeklyPlanInput = {
  availableTime?: string;
  dietaryPreferences?: string;
  activityLimitations?: string;
  /** Only an explicit `true` opts into the private 7-day summary. */
  includeRecentSummary?: boolean;
};

export type PlanItemUpdateInput = {
  category?: PlanCategory;
  title?: string;
  details?: string;
};

export type AdoptWeeklyPlanResult = {
  alreadyAdopted: boolean;
  plan: WeeklyPlan;
};

export function listConcerns(): Promise<ConcernSummary[]> {
  return request<ConcernSummary[]>("/api/concerns");
}

export function createConcern(input: ConcernCreateInput): Promise<ConcernDetail> {
  return request<ConcernDetail>("/api/concerns", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function getConcern(concernId: string): Promise<ConcernDetail> {
  return request<ConcernDetail>(`/api/concerns/${encodeURIComponent(concernId)}`);
}

export function updateConcern(
  concernId: string,
  input: ConcernUpdateInput,
): Promise<ConcernDetail> {
  return request<ConcernDetail>(`/api/concerns/${encodeURIComponent(concernId)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteConcern(concernId: string): Promise<void> {
  return request<void>(`/api/concerns/${encodeURIComponent(concernId)}`, {
    method: "DELETE",
  });
}

export function analyzeConcern(concernId: string): Promise<ConcernAnalysis> {
  return request<ConcernAnalysis>(
    `/api/concerns/${encodeURIComponent(concernId)}/analyze`,
    { method: "POST" },
  );
}

export function generateWeeklyPlan(
  concernId: string,
  input: WeeklyPlanInput,
): Promise<WeeklyPlan> {
  return request<WeeklyPlan>(
    `/api/concerns/${encodeURIComponent(concernId)}/plans`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export function getWeeklyPlan(planId: string): Promise<WeeklyPlan> {
  return request<WeeklyPlan>(`/api/weekly-plans/${encodeURIComponent(planId)}`);
}

export function updatePlanItem(
  planId: string,
  itemId: string,
  input: PlanItemUpdateInput,
): Promise<PlanItem> {
  return request<PlanItem>(
    `/api/weekly-plans/${encodeURIComponent(planId)}/items/${encodeURIComponent(itemId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
}

export function deletePlanItem(planId: string, itemId: string): Promise<void> {
  return request<void>(
    `/api/weekly-plans/${encodeURIComponent(planId)}/items/${encodeURIComponent(itemId)}`,
    { method: "DELETE" },
  );
}

export function adoptWeeklyPlan(planId: string): Promise<AdoptWeeklyPlanResult> {
  return request<AdoptWeeklyPlanResult>(
    `/api/weekly-plans/${encodeURIComponent(planId)}/adopt`,
    { method: "POST" },
  );
}
