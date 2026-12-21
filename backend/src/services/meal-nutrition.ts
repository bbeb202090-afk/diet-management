import { FOOD_NUTRITION_SYSTEM_PROMPT } from "../agents/prompts";
import { withAgentTimeout } from "../agents/timeout";
import {
  AgentFailureError,
  AgentTimeoutError,
  type TextAgent,
} from "../agents/types";
import {
  buildMealItems,
  FOOD_NUTRITION_INPUT_SCHEMA_VERSION,
  FOOD_NUTRITION_PROMPT_VERSION,
  foodNutritionAgentOutputSchema,
  MealItemError,
  round2,
  type FoodNutritionAgentInput,
  type FoodReference,
  type MealItemInput,
  type NormalizedMealItem,
} from "../domain/meal";
import { ApiError, validationError } from "../http/errors";

const TEXT_AGENT_TIMEOUT_MS = 8_000;
const NUTRITION_SOURCE_AGENT = "text_agent";

export type MealNutritionDeps = {
  textAgent: TextAgent;
};

/**
 * Maps text Agent failures to retryable HTTP errors. Callers resolve items
 * before writing anything, so a failed call never leaves a partial meal and
 * can simply be retried. Logs never include the user's food names.
 */
function translateAgentError(error: unknown): unknown {
  if (error instanceof AgentTimeoutError) {
    console.warn("[meals] nutrition agent timed out", { task: error.agent });
    return new ApiError(
      504,
      "AGENT_TIMEOUT",
      "营养估算暂时超时，请稍后重试",
      undefined,
      true,
    );
  }
  if (error instanceof AgentFailureError) {
    console.warn("[meals] nutrition agent failed", {
      task: error.agent,
      message: error.message,
    });
    return new ApiError(
      502,
      "AGENT_FAILED",
      "营养估算暂时不可用，请稍后重试",
      undefined,
      true,
    );
  }
  return error;
}

async function estimateWithTextAgent(
  item: NormalizedMealItem,
  deps: MealNutritionDeps,
  testSignal?: string,
): Promise<NormalizedMealItem> {
  const agentInput: FoodNutritionAgentInput = {
    schemaVersion: FOOD_NUTRITION_INPUT_SCHEMA_VERSION,
    locale: "zh-CN",
    foodName: item.foodName,
    portionGrams: item.portionGrams,
    portionNote: item.portionNote,
  };

  let rawOutput: unknown;
  try {
    rawOutput = await withAgentTimeout(
      deps.textAgent.generate({
        task: "food_nutrition",
        promptVersion: FOOD_NUTRITION_PROMPT_VERSION,
        systemPrompt: FOOD_NUTRITION_SYSTEM_PROMPT,
        input: agentInput,
        testSignal,
      }),
      TEXT_AGENT_TIMEOUT_MS,
      "nutrition",
    );
  } catch (error) {
    throw translateAgentError(error);
  }

  const parsed = foodNutritionAgentOutputSchema.safeParse(rawOutput);
  if (!parsed.success) {
    console.warn("[meals] nutrition agent returned invalid output", {
      issues: parsed.error.issues.length,
    });
    throw new ApiError(
      502,
      "AGENT_FAILED",
      "营养估算暂时不可用，请稍后重试",
      undefined,
      true,
    );
  }

  const output = parsed.data;
  return {
    ...item,
    nutritionSource: NUTRITION_SOURCE_AGENT,
    energyKcal: round2(output.energyKcal),
    proteinG: output.proteinG === null ? null : round2(output.proteinG),
    carbsG: output.carbsG === null ? null : round2(output.carbsG),
    fatG: output.fatG === null ? null : round2(output.fatG),
  };
}

/**
 * Turns validated request items into the nutrition snapshot stored on
 * `meal_items`:
 *
 * 1. Food-library references with grams are computed locally
 *    (`nutritionSource = "food_reference"`).
 * 2. Every item without a usable reference (custom food, food whose library
 *    nutrition is NULL, or portionNote-only item) is sent to the shared text
 *    Agent (`task: "food_nutrition"`) and stored as `nutritionSource =
 *    "text_agent"`. There is no local fallback guess: if the Agent fails or
 *    times out, the whole request fails with a retryable 502/504.
 */
export async function resolveMealItems(
  inputs: MealItemInput[],
  foods: Map<string, FoodReference>,
  deps: MealNutritionDeps,
  testSignal?: string,
): Promise<NormalizedMealItem[]> {
  let referenceItems: NormalizedMealItem[];
  try {
    referenceItems = buildMealItems(inputs, foods);
  } catch (error) {
    if (error instanceof MealItemError) {
      throw validationError({
        [`items.${error.index}.${error.field}`]: error.message,
      });
    }
    throw error;
  }

  return Promise.all(
    referenceItems.map(async (item) => {
      if (item.nutritionSource !== null) {
        return item;
      }
      return estimateWithTextAgent(item, deps, testSignal);
    }),
  );
}
