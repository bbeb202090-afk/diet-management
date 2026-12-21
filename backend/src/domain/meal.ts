import { z } from "zod";

export const MEAL_TYPES = [
  "breakfast",
  "lunch",
  "dinner",
  "snack",
] as const;

export type MealType = (typeof MEAL_TYPES)[number];

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ISO_DATETIME_WITH_OFFSET_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

export const eatenAtSchema = z
  .string()
  .regex(
    ISO_DATETIME_WITH_OFFSET_RE,
    "必须是带时区的 ISO 8601 时间，例如 2026-12-20T12:15:00+08:00",
  )
  .refine((value) => !Number.isNaN(Date.parse(value)), "时间不合法");

function refineMealItem(
  value: {
    foodId?: string;
    name?: string;
    portionGrams?: number;
    portionNote?: string;
  },
  context: z.RefinementCtx,
): void {
  if (!value.foodId && !value.name) {
    context.addIssue({
      code: "custom",
      path: ["name"],
      message: "自定义食物必须填写名称",
    });
  }
  if (value.portionGrams == null && value.portionNote == null) {
    context.addIssue({
      code: "custom",
      path: ["portionGrams"],
      message: "克数和份量说明至少填写一项",
    });
  }
}

export const mealItemInputSchema = z
  .strictObject({
    foodId: z.string().regex(UUID_RE, "必须是合法的 UUID").optional(),
    name: z.string().trim().min(1, "食物名称不能为空").max(100).optional(),
    portionGrams: z
      .number()
      .finite("份量必须是有限数字")
      .gt(0, "份量必须大于 0")
      .lte(10000, "份量不能超过 10000 克")
      .optional(),
    portionNote: z
      .string()
      .trim()
      .min(1, "份量说明不能为空")
      .max(200, "份量说明不能超过 200 字")
      .optional(),
  })
  .superRefine(refineMealItem);

/**
 * Update items may carry the id of an existing meal_items row so the backend
 * can update it in place (preserving photo metadata such as food_group,
 * cooking_style and source_candidate_id). New items omit `id`.
 */
export const mealItemUpdateSchema = z
  .strictObject({
    id: z.string().regex(UUID_RE, "必须是合法的 UUID").optional(),
    foodId: z.string().regex(UUID_RE, "必须是合法的 UUID").optional(),
    name: z.string().trim().min(1, "食物名称不能为空").max(100).optional(),
    portionGrams: z
      .number()
      .finite("份量必须是有限数字")
      .gt(0, "份量必须大于 0")
      .lte(10000, "份量不能超过 10000 克")
      .optional(),
    portionNote: z
      .string()
      .trim()
      .min(1, "份量说明不能为空")
      .max(200, "份量说明不能超过 200 字")
      .optional(),
  })
  .superRefine(refineMealItem);

const mealFields = {
  mealType: z.enum(MEAL_TYPES, { message: "餐次不合法" }),
  eatenAt: eatenAtSchema,
};

export const mealInputSchema = z
  .strictObject({
    ...mealFields,
    items: z
      .array(mealItemInputSchema)
      .min(1, "至少添加一条明细")
      .max(50, "一餐最多 50 条明细"),
  })
  .strict();

/** PATCH replaces the whole meal snapshot; item ids are optional. */
export const mealUpdateInputSchema = z
  .strictObject({
    ...mealFields,
    items: z
      .array(mealItemUpdateSchema)
      .min(1, "至少添加一条明细")
      .max(50, "一餐最多 50 条明细"),
  })
  .strict();

export const mealParamsSchema = z.object({
  id: z.string().regex(UUID_RE, "必须是合法的 UUID"),
});

export type MealInput = z.infer<typeof mealInputSchema>;
export type MealItemInput = z.infer<typeof mealItemInputSchema>;
export type MealUpdateInput = z.infer<typeof mealUpdateInputSchema>;
export type MealItemUpdateInput = z.infer<typeof mealItemUpdateSchema>;

// ---------------------------------------------------------------------------
// Text Agent: nutrition estimation for items without a food-library reference
// ---------------------------------------------------------------------------

export const FOOD_NUTRITION_PROMPT_VERSION = "food-nutrition/v2";
export const FOOD_NUTRITION_INPUT_SCHEMA_VERSION = "food-nutrition-input/v2";

export type FoodNutritionAgentInput = {
  schemaVersion: typeof FOOD_NUTRITION_INPUT_SCHEMA_VERSION;
  locale: "zh-CN";
  foodName: string;
  portionGrams: number | null;
  portionNote: string | null;
};

/**
 * Strict model output contract. The Agent only analyses the food: it returns
 * nutrition per 100g plus (when the input has no grams) the grams it estimates
 * for the described portion. The backend service then multiplies the per-100g
 * values by the portion grams / 100; no nutrition scaling happens inside the
 * Agent implementation.
 */
export const foodNutritionAgentOutputSchema = z.strictObject({
  schemaVersion: z.literal(FOOD_NUTRITION_PROMPT_VERSION),
  kcalPer100g: z
    .number()
    .finite("热量必须是有限数字")
    .min(0, "热量不能为负数")
    .max(1000, "每 100 克热量超出合理范围"),
  proteinGPer100g: z
    .number()
    .finite("蛋白质必须是有限数字")
    .min(0, "蛋白质不能为负数")
    .max(100, "每 100 克蛋白质超出合理范围")
    .nullable(),
  carbsGPer100g: z
    .number()
    .finite("碳水必须是有限数字")
    .min(0, "碳水不能为负数")
    .max(100, "每 100 克碳水超出合理范围")
    .nullable(),
  fatGPer100g: z
    .number()
    .finite("脂肪必须是有限数字")
    .min(0, "脂肪不能为负数")
    .max(100, "每 100 克脂肪超出合理范围")
    .nullable(),
  /**
   * Estimated grams for a portionNote-only item. Required (non-null) when the
   * input has no portionGrams; ignored when portionGrams is present.
   */
  estimatedGrams: z
    .number()
    .finite("估算克数必须是有限数字")
    .gt(0, "估算克数必须大于 0")
    .lte(10000, "估算克数不能超过 10000 克")
    .nullable(),
});

export type FoodNutritionAgentOutput = z.infer<
  typeof foodNutritionAgentOutputSchema
>;

export type NumericLike =
  | { toString(): string }
  | number
  | string
  | null
  | undefined;

export type FoodReference = {
  id: string;
  name: string;
  kcal_per_100g: NumericLike;
  protein_g_per_100g: NumericLike;
  carbs_g_per_100g: NumericLike;
  fat_g_per_100g: NumericLike;
};

export type NormalizedMealItem = {
  foodId: string | null;
  foodName: string;
  portionGrams: number | null;
  portionNote: string | null;
  nutritionSource: string | null;
  energyKcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
};

export class MealItemError extends Error {
  constructor(
    readonly index: number,
    readonly field: string,
    message: string,
  ) {
    super(message);
    this.name = "MealItemError";
  }
}

export function numericToNumber(value: NumericLike): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const number = typeof value === "number" ? value : Number(value.toString());
  return Number.isFinite(number) ? number : null;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function scaled(value: NumericLike, factor: number): number | null {
  const number = numericToNumber(value);
  return number === null ? null : round2(number * factor);
}

/**
 * Computes reference-based snapshots from the food library (`food_reference`).
 * Items without a usable reference (custom foods, foods whose nutrition is
 * NULL, or portionNote-only items) come back with `nutritionSource: null`;
 * `services/meal-nutrition.ts` then asks the text Agent to estimate them
 * instead of guessing locally.
 */
export function buildMealItems(
  inputs: MealItemInput[],
  foods: Map<string, FoodReference>,
): NormalizedMealItem[] {
  return inputs.map((input, index) => {
    const food = input.foodId ? foods.get(input.foodId) : undefined;
    if (input.foodId && !food) {
      throw new MealItemError(index, "foodId", "食物不存在");
    }

    const grams = input.portionGrams ?? null;
    const canCompute = Boolean(food) && grams !== null;
    const factor = canCompute && grams !== null ? grams / 100 : 0;

    const energyKcal = canCompute ? scaled(food!.kcal_per_100g, factor) : null;
    const proteinG = canCompute
      ? scaled(food!.protein_g_per_100g, factor)
      : null;
    const carbsG = canCompute ? scaled(food!.carbs_g_per_100g, factor) : null;
    const fatG = canCompute ? scaled(food!.fat_g_per_100g, factor) : null;
    const hasNutrition = [energyKcal, proteinG, carbsG, fatG].some(
      (value) => value !== null,
    );

    return {
      foodId: food?.id ?? null,
      foodName: food?.name ?? input.name ?? "",
      portionGrams: grams,
      portionNote: input.portionNote ?? null,
      nutritionSource: hasNutrition ? "food_reference" : null,
      energyKcal,
      proteinG,
      carbsG,
      fatG,
    };
  });
}

export type MealItemRecord = {
  id: string;
  food_id: string | null;
  food_name: string;
  portion_grams: NumericLike;
  portion_note: string | null;
  nutrition_source: string | null;
  energy_kcal: NumericLike;
  protein_g: NumericLike;
  carbs_g: NumericLike;
  fat_g: NumericLike;
};

export type MealRecord = {
  id: string;
  meal_type: string;
  eaten_at: Date;
  created_at: Date;
  meal_items: MealItemRecord[];
};

export type MealItemDto = {
  id: string;
  foodId: string | null;
  foodName: string;
  portionGrams: number | null;
  portionNote: string | null;
  nutritionSource: string | null;
  energyKcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
};

export type MealDto = {
  id: string;
  mealType: MealType;
  eatenAt: string;
  createdAt: string;
  items: MealItemDto[];
};

export function toMealDto(meal: MealRecord): MealDto {
  return {
    id: meal.id,
    mealType: meal.meal_type as MealType,
    eatenAt: meal.eaten_at.toISOString(),
    createdAt: meal.created_at.toISOString(),
    items: meal.meal_items.map((item) => ({
      id: item.id,
      foodId: item.food_id,
      foodName: item.food_name,
      portionGrams: numericToNumber(item.portion_grams),
      portionNote: item.portion_note,
      nutritionSource: item.nutrition_source,
      energyKcal: numericToNumber(item.energy_kcal),
      proteinG: numericToNumber(item.protein_g),
      carbsG: numericToNumber(item.carbs_g),
      fatG: numericToNumber(item.fat_g),
    })),
  };
}
