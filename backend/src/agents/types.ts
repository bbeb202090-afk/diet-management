import type { VisionOutput } from "../domain/draft";
import type {
  ConcernAnalysisAgentInput,
  WeeklyPlanAgentInput,
} from "../domain/concern";
import type { FoodNutritionAgentInput } from "../domain/meal";
import type {
  ReportAgentInput,
  ReportNarrativeOutput,
} from "../domain/report";

export type AgentName = "vision" | "report" | "concern" | "plan" | "nutrition";

export class AgentTimeoutError extends Error {
  constructor(readonly agent: AgentName) {
    super(`${agent} agent timed out`);
    this.name = "AgentTimeoutError";
  }
}

export class AgentFailureError extends Error {
  constructor(
    readonly agent: AgentName,
    message = `${agent} agent failed`,
  ) {
    super(message);
    this.name = "AgentFailureError";
  }
}

export type VisionAgentRequest = {
  image: Buffer;
  mimeType: string;
  filename?: string;
  /** Only read by the fake test double (for deterministic timeout tests). */
  testSignal?: string;
};

export interface VisionAgent {
  readonly modelName: string;
  readonly provider: "fake" | "real";
  recognize(input: VisionAgentRequest): Promise<VisionOutput>;
}

export type ReportAgentRequest = ReportAgentInput & {
  /** Only read by the fake test double (for deterministic failure tests). */
  testSignal?: string;
};

export interface ReportAgent {
  readonly modelName: string;
  readonly provider: "fake" | "real";
  generate(input: ReportAgentRequest): Promise<ReportNarrativeOutput>;
}

/**
 * Shared text-model client. Concern analysis, weekly plan generation and food
 * nutrition estimation are independent tasks on top of the same client: each
 * call carries its own prompt version, system prompt and structured input.
 * The caller validates the raw output with the task-specific strict zod
 * schema before anything is persisted.
 */
export type TextAgentRequest =
  | {
      task: "concern_analysis";
      promptVersion: string;
      systemPrompt: string;
      input: ConcernAnalysisAgentInput;
      /** Only read by the fake test double (for deterministic failure tests). */
      testSignal?: string;
    }
  | {
      task: "weekly_plan";
      promptVersion: string;
      systemPrompt: string;
      input: WeeklyPlanAgentInput;
      /** Only read by the fake test double (for deterministic failure tests). */
      testSignal?: string;
    }
  | {
      task: "food_nutrition";
      promptVersion: string;
      systemPrompt: string;
      input: FoodNutritionAgentInput;
      /** Only read by the fake test double (for deterministic failure tests). */
      testSignal?: string;
    };

export interface TextAgent {
  readonly modelName: string;
  readonly provider: "fake" | "real";
  generate(request: TextAgentRequest): Promise<unknown>;
}
