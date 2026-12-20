import { config } from "../config";
import { prisma } from "../db";
import { Prisma } from "../../generated/prisma/client";
import type { AppDependencies } from "../agents/index";
import {
  CONCERN_ANALYSIS_SYSTEM_PROMPT,
  WEEKLY_PLAN_SYSTEM_PROMPT,
} from "../agents/prompts";
import { withAgentTimeout } from "../agents/timeout";
import { AgentFailureError, AgentTimeoutError } from "../agents/types";
import {
  CONCERN_ANALYSIS_PROMPT_VERSION,
  WEEKLY_PLAN_PROMPT_VERSION,
  concernAnalysisAgentOutputSchema,
  weeklyPlanAgentOutputSchema,
  type AdoptWeeklyPlanResult,
  type ConcernAction,
  type ConcernAnalysisAgentInput,
  type ConcernAnalysisAgentOutput,
  type ConcernAnalysisDto,
  type ConcernCreateInput,
  type ConcernDetailDto,
  type ConcernFactor,
  type ConcernSummaryDto,
  type ConcernUpdateInput,
  type PlanCategory,
  type PlanItemDto,
  type PlanItemUpdateInput,
  type PlanRecentSummaryDto,
  type PlanStatus,
  type RecentSummaryInput,
  type WeeklyPlanAgentInput,
  type WeeklyPlanAgentOutput,
  type WeeklyPlanDto,
  type WeeklyPlanInput,
} from "../domain/concern";
import { ApiError } from "../http/errors";
import { computeReportAggregation, getRecentDaysRange } from "./reports";

const TEXT_AGENT_TIMEOUT_MS = 8_000;
const RECENT_SUMMARY_DAYS = 7;
const SCHEMA_NAME_RE = /^[a-z_][a-z0-9_]*$/i;

function dbSchema(): string {
  const schema = config.dbSchema;
  if (!SCHEMA_NAME_RE.test(schema)) {
    throw new Error(`DB_SCHEMA 不合法: ${schema}`);
  }
  return schema;
}

/**
 * Maps text Agent failures to retryable HTTP errors. The catch blocks never
 * save partial analyses/plans, so a failed call can simply be retried. Logs
 * only contain the task name and a generic message, never user input.
 */
function translateAgentError(error: unknown, action: string): unknown {
  if (error instanceof AgentTimeoutError) {
    console.warn("[concerns] text agent timed out", { task: error.agent });
    return new ApiError(
      504,
      "AGENT_TIMEOUT",
      `${action}暂时超时，请稍后重试`,
      undefined,
      true,
    );
  }
  if (error instanceof AgentFailureError) {
    console.warn("[concerns] text agent failed", {
      task: error.agent,
      message: error.message,
    });
    return new ApiError(
      502,
      "AGENT_FAILED",
      `${action}暂时不可用，请稍后重试`,
      undefined,
      true,
    );
  }
  return error;
}

function isForeignKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2003"
  );
}

function storedFactors(value: unknown): ConcernFactor[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(
    (item): item is ConcernFactor =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as { title?: unknown }).title === "string" &&
      typeof (item as { explanation?: unknown }).explanation === "string",
  );
}

function storedActions(value: unknown): ConcernAction[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(
    (item): item is ConcernAction =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as { title?: unknown }).title === "string" &&
      typeof (item as { suggestion?: unknown }).suggestion === "string",
  );
}

function storedStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function isPlanCategory(value: string): value is PlanCategory {
  return value === "diet" || value === "activity" || value === "other";
}

function isPlanStatus(value: string): value is PlanStatus {
  return value === "draft" || value === "adopted";
}

type ConcernAnalysisRecord = {
  id: string;
  user_id: string;
  concern_id: string;
  summary: string;
  factors: unknown;
  actions: unknown;
  caveats: unknown;
  disclaimer: string;
  model_name: string;
  created_at: Date;
};

function toAnalysisDto(record: ConcernAnalysisRecord): ConcernAnalysisDto {
  return {
    id: record.id,
    concernId: record.concern_id,
    summary: record.summary,
    factors: storedFactors(record.factors),
    actions: storedActions(record.actions),
    caveats: storedStrings(record.caveats),
    disclaimer: record.disclaimer,
    modelName: record.model_name,
    createdAt: record.created_at.toISOString(),
  };
}

type PlanItemRecord = {
  id: string;
  plan_id: string;
  category: string;
  title: string;
  details: string;
  position: number;
};

type WeeklyPlanRecord = {
  id: string;
  concern_id: string;
  analysis_id: string | null;
  status: string;
  title: string;
  summary: string;
  available_time: string | null;
  dietary_preferences: string | null;
  activity_limitations: string | null;
  include_recent_summary: boolean;
  recent_summary: unknown;
  caveats: unknown;
  disclaimer: string;
  model_name: string;
  adopted_at: Date | null;
  created_at: Date;
  updated_at: Date;
  weekly_plan_items?: PlanItemRecord[];
};

function toPlanItemDto(item: PlanItemRecord): PlanItemDto {
  return {
    id: item.id,
    planId: item.plan_id,
    category: isPlanCategory(item.category) ? item.category : "other",
    title: item.title,
    details: item.details,
    position: item.position,
  };
}

function storedRecentSummary(record: WeeklyPlanRecord): PlanRecentSummaryDto {
  if (
    !record.include_recent_summary ||
    typeof record.recent_summary !== "object" ||
    record.recent_summary === null
  ) {
    return {
      included: false,
      range: null,
      empty: null,
      diet: null,
      activity: null,
    };
  }
  const value = record.recent_summary as Partial<PlanRecentSummaryDto>;
  if (
    !value.range ||
    typeof value.empty !== "boolean" ||
    !value.diet ||
    !value.activity
  ) {
    return {
      included: false,
      range: null,
      empty: null,
      diet: null,
      activity: null,
    };
  }
  return {
    included: true,
    range: value.range,
    empty: value.empty,
    diet: value.diet,
    activity: value.activity,
  };
}

function toWeeklyPlanDto(record: WeeklyPlanRecord): WeeklyPlanDto {
  const items = [...(record.weekly_plan_items ?? [])]
    .sort((left, right) =>
      left.position === right.position
        ? left.id.localeCompare(right.id)
        : left.position - right.position,
    )
    .map(toPlanItemDto);

  return {
    id: record.id,
    concernId: record.concern_id,
    analysisId: record.analysis_id,
    status: isPlanStatus(record.status) ? record.status : "draft",
    title: record.title,
    summary: record.summary,
    inputs: {
      availableTime: record.available_time,
      dietaryPreferences: record.dietary_preferences,
      activityLimitations: record.activity_limitations,
      includeRecentSummary: record.include_recent_summary,
    },
    recentSummary: storedRecentSummary(record),
    caveats: storedStrings(record.caveats),
    disclaimer: record.disclaimer,
    modelName: record.model_name,
    adoptedAt: record.adopted_at ? record.adopted_at.toISOString() : null,
    createdAt: record.created_at.toISOString(),
    updatedAt: record.updated_at.toISOString(),
    items,
  };
}

function normalizeOptionalText(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

async function findOwnedConcern(userId: string, concernId: string) {
  const concern = await prisma.concerns.findFirst({
    where: { id: concernId, user_id: userId },
  });
  if (!concern) {
    throw new ApiError(404, "CONCERN_NOT_FOUND", "困扰不存在");
  }
  return concern;
}

// ---------------------------------------------------------------------------
// Concern CRUD
// ---------------------------------------------------------------------------

export async function listConcerns(
  userId: string,
): Promise<ConcernSummaryDto[]> {
  const concerns = await prisma.concerns.findMany({
    where: { user_id: userId },
    orderBy: [{ updated_at: "desc" }, { created_at: "desc" }, { id: "asc" }],
    include: {
      concern_analyses: {
        orderBy: [{ created_at: "desc" }, { id: "desc" }],
        take: 1,
        select: { created_at: true },
      },
      weekly_plans: {
        orderBy: [{ created_at: "desc" }, { id: "desc" }],
        take: 1,
        select: { id: true, title: true, status: true, updated_at: true },
      },
    },
  });

  return concerns.map((concern) => {
    const latestAnalysis = concern.concern_analyses[0];
    const latestPlan = concern.weekly_plans[0];
    return {
      id: concern.id,
      title: concern.title,
      description: concern.description,
      createdAt: concern.created_at.toISOString(),
      updatedAt: concern.updated_at.toISOString(),
      latestAnalysisAt: latestAnalysis
        ? latestAnalysis.created_at.toISOString()
        : null,
      latestPlan: latestPlan
        ? {
            id: latestPlan.id,
            title: latestPlan.title,
            status: isPlanStatus(latestPlan.status)
              ? latestPlan.status
              : "draft",
            updatedAt: latestPlan.updated_at.toISOString(),
          }
        : null,
    };
  });
}

export async function getConcernDetail(
  userId: string,
  concernId: string,
): Promise<ConcernDetailDto> {
  const concern = await prisma.concerns.findFirst({
    where: { id: concernId, user_id: userId },
    include: {
      concern_analyses: {
        orderBy: [{ created_at: "desc" }, { id: "desc" }],
        take: 1,
      },
      weekly_plans: {
        orderBy: [{ created_at: "desc" }, { id: "desc" }],
        take: 1,
        include: {
          weekly_plan_items: {
            orderBy: [{ position: "asc" }, { id: "asc" }],
          },
        },
      },
    },
  });
  if (!concern) {
    throw new ApiError(404, "CONCERN_NOT_FOUND", "困扰不存在");
  }

  const latestAnalysis = concern.concern_analyses[0];
  const latestPlan = concern.weekly_plans[0];
  return {
    id: concern.id,
    title: concern.title,
    description: concern.description,
    createdAt: concern.created_at.toISOString(),
    updatedAt: concern.updated_at.toISOString(),
    latestAnalysis: latestAnalysis ? toAnalysisDto(latestAnalysis) : null,
    latestPlan: latestPlan ? toWeeklyPlanDto(latestPlan) : null,
  };
}

export async function createConcern(
  userId: string,
  input: ConcernCreateInput,
): Promise<ConcernDetailDto> {
  const now = new Date();
  const concern = await prisma.concerns.create({
    data: {
      user_id: userId,
      title: input.title,
      description: input.description,
      created_at: now,
      updated_at: now,
    },
  });
  return {
    id: concern.id,
    title: concern.title,
    description: concern.description,
    createdAt: concern.created_at.toISOString(),
    updatedAt: concern.updated_at.toISOString(),
    latestAnalysis: null,
    latestPlan: null,
  };
}

export async function updateConcern(
  userId: string,
  concernId: string,
  input: ConcernUpdateInput,
): Promise<ConcernDetailDto> {
  const existing = await findOwnedConcern(userId, concernId);
  const data: {
    title?: string;
    description?: string;
    updated_at: Date;
  } = { updated_at: new Date() };
  if (input.title !== undefined) {
    data.title = input.title;
  }
  if (input.description !== undefined) {
    data.description = input.description;
  }
  // Keep the old values when a field is omitted; the WHERE clause still
  // scopes the write to the session owner.
  await prisma.concerns.updateMany({
    where: { id: existing.id, user_id: userId },
    data,
  });
  return getConcernDetail(userId, concernId);
}

export async function deleteConcern(
  userId: string,
  concernId: string,
): Promise<void> {
  const result = await prisma.concerns.deleteMany({
    where: { id: concernId, user_id: userId },
  });
  if (result.count === 0) {
    throw new ApiError(404, "CONCERN_NOT_FOUND", "困扰不存在");
  }
}

// ---------------------------------------------------------------------------
// Concern analysis (text Agent + strict structured output)
// ---------------------------------------------------------------------------

export async function analyzeConcern(
  userId: string,
  concernId: string,
  deps: AppDependencies,
  testSignal: string | undefined,
): Promise<ConcernAnalysisDto> {
  const concern = await findOwnedConcern(userId, concernId);
  const agentInput: ConcernAnalysisAgentInput = {
    schemaVersion: "concern-analysis-input/v1",
    locale: "zh-CN",
    concern: {
      title: concern.title,
      description: concern.description,
    },
  };

  let output: ConcernAnalysisAgentOutput;
  try {
    const rawOutput = await withAgentTimeout(
      deps.textAgent.generate({
        task: "concern_analysis",
        promptVersion: CONCERN_ANALYSIS_PROMPT_VERSION,
        systemPrompt: CONCERN_ANALYSIS_SYSTEM_PROMPT,
        input: agentInput,
        testSignal,
      }),
      TEXT_AGENT_TIMEOUT_MS,
      "concern",
    );
    const parsed = concernAnalysisAgentOutputSchema.safeParse(rawOutput);
    if (!parsed.success) {
      throw new AgentFailureError("concern", "困扰分析结果未通过结构校验");
    }
    output = parsed.data;
  } catch (error) {
    throw translateAgentError(error, "困扰分析");
  }

  try {
    const saved = await prisma.concern_analyses.create({
      data: {
        user_id: userId,
        concern_id: concernId,
        summary: output.summary,
        factors: output.factors,
        actions: output.actions,
        caveats: output.caveats,
        disclaimer: output.disclaimer,
        model_name: deps.textAgent.modelName,
        prompt_version: CONCERN_ANALYSIS_PROMPT_VERSION,
      },
    });
    return toAnalysisDto(saved);
  } catch (error) {
    if (isForeignKeyError(error)) {
      throw new ApiError(404, "CONCERN_NOT_FOUND", "困扰不存在");
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Weekly plan draft generation
// ---------------------------------------------------------------------------

export async function generateWeeklyPlan(
  userId: string,
  userTimeZone: string,
  concernId: string,
  input: WeeklyPlanInput,
  deps: AppDependencies,
  testSignal: string | undefined,
): Promise<WeeklyPlanDto> {
  const concern = await findOwnedConcern(userId, concernId);
  const latestAnalysis = await prisma.concern_analyses.findFirst({
    where: { user_id: userId, concern_id: concernId },
    orderBy: [{ created_at: "desc" }, { id: "desc" }],
  });
  if (!latestAnalysis) {
    throw new ApiError(
      409,
      "CONCERN_NOT_ANALYZED",
      "请先分析困扰，再制定一周计划",
    );
  }

  // Opt-in only: anything other than an explicit `true` keeps private records
  // out of the prompt and out of the stored plan.
  const includeRecentSummary = input.includeRecentSummary === true;
  const preferences = {
    availableTime: normalizeOptionalText(input.availableTime),
    dietaryPreferences: normalizeOptionalText(input.dietaryPreferences),
    activityLimitations: normalizeOptionalText(input.activityLimitations),
  };

  let recentSummaryInput: RecentSummaryInput = null;
  if (includeRecentSummary) {
    const range = getRecentDaysRange(
      userTimeZone,
      RECENT_SUMMARY_DAYS,
      deps.clock(),
    );
    const aggregation = await computeReportAggregation(userId, range);
    recentSummaryInput = {
      range: {
        start: range.startDate,
        end: range.endDate,
        timeZone: userTimeZone,
      },
      empty: aggregation.empty,
      diet: aggregation.diet,
      activity: aggregation.activity,
    };
  }

  const analysis = toAnalysisDto(latestAnalysis);
  const agentInput: WeeklyPlanAgentInput = {
    schemaVersion: "weekly-plan-input/v1",
    locale: "zh-CN",
    concern: {
      title: concern.title,
      description: concern.description,
    },
    analysis: {
      summary: analysis.summary,
      factors: analysis.factors,
      actions: analysis.actions,
    },
    preferences,
    includeRecentSummary,
    recentSummary: recentSummaryInput,
  };

  let output: WeeklyPlanAgentOutput;
  try {
    const rawOutput = await withAgentTimeout(
      deps.textAgent.generate({
        task: "weekly_plan",
        promptVersion: WEEKLY_PLAN_PROMPT_VERSION,
        systemPrompt: WEEKLY_PLAN_SYSTEM_PROMPT,
        input: agentInput,
        testSignal,
      }),
      TEXT_AGENT_TIMEOUT_MS,
      "plan",
    );
    const parsed = weeklyPlanAgentOutputSchema.safeParse(rawOutput);
    if (!parsed.success) {
      throw new AgentFailureError("plan", "一周计划结果未通过结构校验");
    }
    output = parsed.data;
  } catch (error) {
    throw translateAgentError(error, "一周计划");
  }

  try {
    const created = await prisma.$transaction(
      async (transaction) => {
        const plan = await transaction.weekly_plans.create({
          data: {
            user_id: userId,
            concern_id: concernId,
            analysis_id: latestAnalysis.id,
            status: "draft",
            title: output.title,
            summary: output.summary,
            available_time: preferences.availableTime,
            dietary_preferences: preferences.dietaryPreferences,
            activity_limitations: preferences.activityLimitations,
            include_recent_summary: includeRecentSummary,
            // Prisma.DbNull writes SQL NULL (required by the CHECK constraint
            // when the user did not opt in); a plain `null` is not accepted
            // for a nullable Json column.
            recent_summary: recentSummaryInput
              ? { included: true, ...recentSummaryInput }
              : Prisma.DbNull,
            caveats: output.caveats,
            disclaimer: output.disclaimer,
            model_name: deps.textAgent.modelName,
            prompt_version: WEEKLY_PLAN_PROMPT_VERSION,
          },
        });

        await transaction.weekly_plan_items.createMany({
          data: output.items.map((item, index) => ({
            user_id: userId,
            plan_id: plan.id,
            category: item.category,
            title: item.title,
            details: item.details,
            position: index,
          })),
        });

        return transaction.weekly_plans.findUniqueOrThrow({
          where: { id: plan.id },
          include: {
            weekly_plan_items: {
              orderBy: [{ position: "asc" }, { id: "asc" }],
            },
          },
        });
      },
      { timeout: 20_000 },
    );
    return toWeeklyPlanDto(created);
  } catch (error) {
    if (isForeignKeyError(error)) {
      throw new ApiError(404, "CONCERN_NOT_FOUND", "困扰不存在");
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Weekly plan reads and draft item edits
// ---------------------------------------------------------------------------

export async function getWeeklyPlan(
  userId: string,
  planId: string,
): Promise<WeeklyPlanDto> {
  const plan = await prisma.weekly_plans.findFirst({
    where: { id: planId, user_id: userId },
    include: {
      weekly_plan_items: {
        orderBy: [{ position: "asc" }, { id: "asc" }],
      },
    },
  });
  if (!plan) {
    throw new ApiError(404, "PLAN_NOT_FOUND", "计划不存在");
  }
  return toWeeklyPlanDto(plan);
}

export async function updatePlanItem(
  userId: string,
  planId: string,
  itemId: string,
  input: PlanItemUpdateInput,
  deps: AppDependencies,
): Promise<PlanItemDto> {
  const schema = dbSchema();
  const updated = await prisma.$transaction(
    async (transaction) => {
      const locked = await transaction.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM "${schema}".weekly_plans
          WHERE id = $1::uuid AND user_id = $2::uuid
          FOR UPDATE`,
        planId,
        userId,
      );
      if (locked.length === 0) {
        throw new ApiError(404, "PLAN_NOT_FOUND", "计划不存在");
      }

      const plan = await transaction.weekly_plans.findUniqueOrThrow({
        where: { id: planId },
      });
      if (plan.status !== "draft") {
        throw new ApiError(
          409,
          "PLAN_ALREADY_ADOPTED",
          "计划已采用，不能再修改安排",
        );
      }

      const item = await transaction.weekly_plan_items.findFirst({
        where: { id: itemId, plan_id: planId, user_id: userId },
      });
      if (!item) {
        throw new ApiError(404, "PLAN_ITEM_NOT_FOUND", "计划项不存在");
      }

      const now = deps.clock();
      const data: {
        category?: PlanCategory;
        title?: string;
        details?: string;
        updated_at: Date;
      } = { updated_at: now };
      if (input.category !== undefined) {
        data.category = input.category;
      }
      if (input.title !== undefined) {
        data.title = input.title;
      }
      if (input.details !== undefined) {
        data.details = input.details;
      }

      const saved = await transaction.weekly_plan_items.update({
        where: { id: item.id },
        data,
      });
      await transaction.weekly_plans.update({
        where: { id: planId },
        data: { updated_at: now },
      });
      return saved;
    },
    { timeout: 20_000 },
  );

  return toPlanItemDto(updated);
}

export async function deletePlanItem(
  userId: string,
  planId: string,
  itemId: string,
  deps: AppDependencies,
): Promise<void> {
  const schema = dbSchema();
  await prisma.$transaction(
    async (transaction) => {
      const locked = await transaction.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM "${schema}".weekly_plans
          WHERE id = $1::uuid AND user_id = $2::uuid
          FOR UPDATE`,
        planId,
        userId,
      );
      if (locked.length === 0) {
        throw new ApiError(404, "PLAN_NOT_FOUND", "计划不存在");
      }

      const plan = await transaction.weekly_plans.findUniqueOrThrow({
        where: { id: planId },
      });
      if (plan.status !== "draft") {
        throw new ApiError(
          409,
          "PLAN_ALREADY_ADOPTED",
          "计划已采用，不能再删除安排",
        );
      }

      const item = await transaction.weekly_plan_items.findFirst({
        where: { id: itemId, plan_id: planId, user_id: userId },
      });
      if (!item) {
        throw new ApiError(404, "PLAN_ITEM_NOT_FOUND", "计划项不存在");
      }

      const remaining = await transaction.weekly_plan_items.count({
        where: { plan_id: planId, user_id: userId },
      });
      if (remaining <= 1) {
        throw new ApiError(409, "PLAN_LAST_ITEM", "计划至少保留一项安排");
      }

      const now = deps.clock();
      await transaction.weekly_plan_items.delete({ where: { id: item.id } });
      await transaction.weekly_plans.update({
        where: { id: planId },
        data: { updated_at: now },
      });
    },
    { timeout: 20_000 },
  );
}

// ---------------------------------------------------------------------------
// Adopt (idempotent row transition, row-locked against concurrent clicks)
// ---------------------------------------------------------------------------

export async function adoptWeeklyPlan(
  userId: string,
  planId: string,
  deps: AppDependencies,
): Promise<AdoptWeeklyPlanResult> {
  const schema = dbSchema();
  return prisma.$transaction(
    async (transaction) => {
      const locked = await transaction.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM "${schema}".weekly_plans
          WHERE id = $1::uuid AND user_id = $2::uuid
          FOR UPDATE`,
        planId,
        userId,
      );
      if (locked.length === 0) {
        throw new ApiError(404, "PLAN_NOT_FOUND", "计划不存在");
      }

      const plan = await transaction.weekly_plans.findUniqueOrThrow({
        where: { id: planId },
        include: {
          weekly_plan_items: {
            orderBy: [{ position: "asc" }, { id: "asc" }],
          },
        },
      });

      if (plan.status === "adopted") {
        return {
          alreadyAdopted: true,
          plan: toWeeklyPlanDto(plan),
        };
      }
      if (plan.status !== "draft") {
        throw new ApiError(409, "PLAN_NOT_ADOPTABLE", "计划当前不可采用");
      }
      if (plan.weekly_plan_items.length === 0) {
        throw new ApiError(409, "PLAN_EMPTY", "计划没有可采用的安排");
      }

      const now = deps.clock();
      const updated = await transaction.weekly_plans.update({
        where: { id: planId },
        data: {
          status: "adopted",
          adopted_at: now,
          updated_at: now,
        },
        include: {
          weekly_plan_items: {
            orderBy: [{ position: "asc" }, { id: "asc" }],
          },
        },
      });
      return {
        alreadyAdopted: false,
        plan: toWeeklyPlanDto(updated),
      };
    },
    { timeout: 20_000 },
  );
}
