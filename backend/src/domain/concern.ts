import { z } from "zod";
import { UUID_RE } from "./meal";
import type { ReportActivityStats, ReportDietStats } from "./report";

/**
 * Phase 4: "我的困扰与行动计划".
 *
 * A concern belongs to the session user. Its analysis and weekly plan drafts
 * are produced by the shared text Agent client, validated with strict output
 * contracts, and only then persisted by the backend. Plan items are plans, not
 * records: activity items are never written into `activity_logs`.
 */

export const PLAN_CATEGORIES = ["diet", "activity", "other"] as const;
export type PlanCategory = (typeof PLAN_CATEGORIES)[number];

export const PLAN_CATEGORY_NAMES: Record<PlanCategory, string> = {
  diet: "饮食",
  activity: "运动",
  other: "其他",
};

export const PLAN_STATUSES = ["draft", "adopted"] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

export const PLAN_STATUS_NAMES: Record<PlanStatus, string> = {
  draft: "草稿",
  adopted: "已采用",
};

export const CONCERN_ANALYSIS_PROMPT_VERSION = "concern-analysis/v1";
export const WEEKLY_PLAN_PROMPT_VERSION = "weekly-plan/v1";

export const CONCERN_DISCLAIMER = "仅用于自我梳理与行动参考，不构成医疗或心理诊断建议。";
export const PLAN_DISCLAIMER = "仅用于自我梳理与行动参考，不构成医疗建议；计划中的运动只是安排。";

export const MAX_CONCERN_TITLE = 120;
export const MAX_CONCERN_DESCRIPTION = 2000;
export const MAX_PLAN_INPUT = 300;

// ---------------------------------------------------------------------------
// API request schemas
// ---------------------------------------------------------------------------

export const concernCreateSchema = z.strictObject({
  title: z
    .string()
    .trim()
    .min(1, "标题不能为空")
    .max(MAX_CONCERN_TITLE, `标题不能超过 ${MAX_CONCERN_TITLE} 字`),
  description: z
    .string()
    .trim()
    .min(1, "描述不能为空")
    .max(MAX_CONCERN_DESCRIPTION, `描述不能超过 ${MAX_CONCERN_DESCRIPTION} 字`),
});

export type ConcernCreateInput = z.infer<typeof concernCreateSchema>;

export const concernUpdateSchema = z
  .strictObject({
    title: z
      .string()
      .trim()
      .min(1, "标题不能为空")
      .max(MAX_CONCERN_TITLE, `标题不能超过 ${MAX_CONCERN_TITLE} 字`)
      .optional(),
    description: z
      .string()
      .trim()
      .min(1, "描述不能为空")
      .max(MAX_CONCERN_DESCRIPTION, `描述不能超过 ${MAX_CONCERN_DESCRIPTION} 字`)
      .optional(),
  })
  .superRefine((value, context) => {
    if (value.title === undefined && value.description === undefined) {
      context.addIssue({
        code: "custom",
        path: ["_"],
        message: "至少修改标题或描述之一",
      });
    }
  });

export type ConcernUpdateInput = z.infer<typeof concernUpdateSchema>;

export const weeklyPlanInputSchema = z.strictObject({
  availableTime: z
    .string()
    .trim()
    .max(MAX_PLAN_INPUT, `可用时间不能超过 ${MAX_PLAN_INPUT} 字`)
    .optional(),
  dietaryPreferences: z
    .string()
    .trim()
    .max(MAX_PLAN_INPUT, `饮食偏好不能超过 ${MAX_PLAN_INPUT} 字`)
    .optional(),
  activityLimitations: z
    .string()
    .trim()
    .max(MAX_PLAN_INPUT, `活动限制不能超过 ${MAX_PLAN_INPUT} 字`)
    .optional(),
  // Deliberately optional: only an explicit `true` opts into the private
  // 7-day diet/activity summary.
  includeRecentSummary: z
    .boolean({ message: "includeRecentSummary 必须是布尔值" })
    .optional(),
});

export type WeeklyPlanInput = z.infer<typeof weeklyPlanInputSchema>;

export const planItemUpdateSchema = z
  .strictObject({
    category: z
      .enum(PLAN_CATEGORIES, { message: "计划项类别只能是 diet、activity 或 other" })
      .optional(),
    title: z
      .string()
      .trim()
      .min(1, "安排标题不能为空")
      .max(120, "安排标题不能超过 120 字")
      .optional(),
    details: z
      .string()
      .trim()
      .min(1, "安排说明不能为空")
      .max(500, "安排说明不能超过 500 字")
      .optional(),
  })
  .superRefine((value, context) => {
    if (
      value.category === undefined &&
      value.title === undefined &&
      value.details === undefined
    ) {
      context.addIssue({
        code: "custom",
        path: ["_"],
        message: "至少修改一项内容",
      });
    }
  });

export type PlanItemUpdateInput = z.infer<typeof planItemUpdateSchema>;

export const concernParamsSchema = z.object({
  id: z.string().regex(UUID_RE, "困扰 ID 不合法"),
});

export const planParamsSchema = z.object({
  id: z.string().regex(UUID_RE, "计划 ID 不合法"),
});

export const planItemParamsSchema = z.object({
  id: z.string().regex(UUID_RE, "计划 ID 不合法"),
  itemId: z.string().regex(UUID_RE, "计划项 ID 不合法"),
});

// ---------------------------------------------------------------------------
// Text Agent inputs and strict structured outputs
// ---------------------------------------------------------------------------

export type ConcernAnalysisAgentInput = {
  schemaVersion: "concern-analysis-input/v1";
  locale: "zh-CN";
  concern: {
    title: string;
    description: string;
  };
};

export type RecentSummaryInput = {
  range: {
    start: string;
    end: string;
    timeZone: string;
  };
  empty: boolean;
  diet: ReportDietStats;
  activity: ReportActivityStats;
} | null;

export type WeeklyPlanAgentInput = {
  schemaVersion: "weekly-plan-input/v1";
  locale: "zh-CN";
  concern: {
    title: string;
    description: string;
  };
  analysis: {
    summary: string;
    factors: Array<{ title: string; explanation: string }>;
    actions: Array<{ title: string; suggestion: string }>;
  };
  preferences: {
    availableTime: string | null;
    dietaryPreferences: string | null;
    activityLimitations: string | null;
  };
  includeRecentSummary: boolean;
  recentSummary: RecentSummaryInput;
};

export const concernFactorSchema = z.strictObject({
  title: z.string().trim().min(1).max(120),
  explanation: z.string().trim().min(1).max(400),
});

export const concernActionSchema = z.strictObject({
  title: z.string().trim().min(1).max(120),
  suggestion: z.string().trim().min(1).max(500),
});

export const concernAnalysisAgentOutputSchema = z.strictObject({
  schemaVersion: z.literal("concern-analysis/v1"),
  summary: z.string().trim().min(1).max(600),
  factors: z.array(concernFactorSchema).min(1).max(8),
  actions: z.array(concernActionSchema).min(1).max(8),
  caveats: z.array(z.string().trim().min(1).max(300)).max(6),
  disclaimer: z.string().trim().min(1).max(300),
});

export type ConcernAnalysisAgentOutput = z.infer<
  typeof concernAnalysisAgentOutputSchema
>;
export type ConcernFactor = z.infer<typeof concernFactorSchema>;
export type ConcernAction = z.infer<typeof concernActionSchema>;

export const planAgentItemSchema = z.strictObject({
  category: z.enum(PLAN_CATEGORIES, {
    message: "计划项类别只能是 diet、activity 或 other",
  }),
  title: z.string().trim().min(1).max(120),
  details: z.string().trim().min(1).max(500),
});

export const weeklyPlanAgentOutputSchema = z.strictObject({
  schemaVersion: z.literal("weekly-plan/v1"),
  title: z.string().trim().min(1).max(150),
  summary: z.string().trim().min(1).max(800),
  items: z.array(planAgentItemSchema).min(1).max(20),
  caveats: z.array(z.string().trim().min(1).max(300)).max(8),
  disclaimer: z.string().trim().min(1).max(300),
});

export type WeeklyPlanAgentOutput = z.infer<
  typeof weeklyPlanAgentOutputSchema
>;

// ---------------------------------------------------------------------------
// API DTOs
// ---------------------------------------------------------------------------

export type ConcernAnalysisDto = {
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

export type PlanItemDto = {
  id: string;
  planId: string;
  category: PlanCategory;
  title: string;
  details: string;
  position: number;
};

export type PlanRecentSummaryDto = {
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

export type WeeklyPlanDto = {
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
  recentSummary: PlanRecentSummaryDto;
  caveats: string[];
  disclaimer: string;
  modelName: string;
  adoptedAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: PlanItemDto[];
};

export type ConcernSummaryDto = {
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

export type ConcernDetailDto = {
  id: string;
  title: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  latestAnalysis: ConcernAnalysisDto | null;
  latestPlan: WeeklyPlanDto | null;
};

export type AdoptWeeklyPlanResult = {
  alreadyAdopted: boolean;
  plan: WeeklyPlanDto;
};
