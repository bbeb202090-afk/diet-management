import type { AppDependencies } from "../agents/index";
import { prisma } from "../db";
import {
  toMealDto,
  type FoodReference,
  type MealDto,
  type MealInput,
  type MealItemInput,
  type MealUpdateInput,
} from "../domain/meal";
import { getLocalDayRange } from "../domain/time";
import { ApiError, validationError } from "../http/errors";
import { resolveMealItems } from "./meal-nutrition";

const MEAL_INCLUDE = {
  meal_items: { orderBy: [{ position: "asc" as const }, { id: "asc" as const }] },
};

async function loadFoodsForItems(
  client: Pick<typeof prisma, "foods">,
  items: MealItemInput[],
): Promise<Map<string, FoodReference>> {
  const foodIds = [
    ...new Set(items.flatMap((item) => (item.foodId ? [item.foodId] : []))),
  ];

  const foods = foodIds.length
    ? await client.foods.findMany({ where: { id: { in: foodIds } } })
    : [];
  const foodMap = new Map<string, FoodReference>(
    foods.map((food) => [food.id, food]),
  );

  const missingFields: Record<string, string> = {};
  items.forEach((item, index) => {
    if (item.foodId && !foodMap.has(item.foodId)) {
      missingFields[`items.${index}.foodId`] = "食物不存在";
    }
  });
  if (Object.keys(missingFields).length > 0) {
    throw validationError(missingFields);
  }
  return foodMap;
}

function itemCreateData(
  item: Awaited<ReturnType<typeof resolveMealItems>>[number],
  index: number,
) {
  return {
    food_id: item.foodId,
    food_name: item.foodName,
    portion_grams: item.portionGrams,
    portion_note: item.portionNote,
    nutrition_source: item.nutritionSource,
    energy_kcal: item.energyKcal,
    protein_g: item.proteinG,
    carbs_g: item.carbsG,
    fat_g: item.fatG,
    position: index,
  };
}

export async function createMeal(
  userId: string,
  input: MealInput,
  deps: AppDependencies,
  testSignal?: string,
): Promise<MealDto> {
  // Food-library lookup and any text Agent nutrition estimation happen before
  // the write transaction, so a missing food (422) or Agent failure (502/504)
  // never leaves a partial meal behind and no database transaction is held
  // open during model calls.
  const foodMap = await loadFoodsForItems(prisma, input.items);
  const items = await resolveMealItems(input.items, foodMap, deps, testSignal);

  return prisma.$transaction(async (transaction) => {
    const meal = await transaction.meal_logs.create({
      data: {
        user_id: userId,
        meal_type: input.mealType,
        eaten_at: new Date(input.eatenAt),
        source: "manual",
      },
    });

    await transaction.meal_items.createMany({
      data: items.map((item, index) => ({
        ...itemCreateData(item, index),
        meal_id: meal.id,
      })),
    });

    const saved = await transaction.meal_logs.findUniqueOrThrow({
      where: { id: meal.id },
      include: MEAL_INCLUDE,
    });

    return toMealDto(saved);
  });
}

export async function getMeal(
  userId: string,
  mealId: string,
): Promise<MealDto> {
  const meal = await prisma.meal_logs.findFirst({
    where: { id: mealId, user_id: userId },
    include: MEAL_INCLUDE,
  });
  if (!meal) {
    throw new ApiError(404, "MEAL_NOT_FOUND", "餐食不存在");
  }
  return toMealDto(meal);
}

/**
 * Replaces a meal snapshot (meal type, time and all items). Existing items
 * referenced by `id` — or, when `id` is omitted, by the same non-null foodId —
 * are updated in place so photo metadata (`food_group`, `cooking_style`,
 * `source_candidate_id`) survives. New items are inserted, old items missing
 * from the request are deleted, and `meal_logs.source` /
 * `recognition_draft_id` are left untouched.
 */
export async function updateMeal(
  userId: string,
  mealId: string,
  input: MealUpdateInput,
  deps: AppDependencies,
  testSignal?: string,
): Promise<MealDto> {
  const existing = await prisma.meal_logs.findFirst({
    where: { id: mealId, user_id: userId },
    include: MEAL_INCLUDE,
  });
  if (!existing) {
    throw new ApiError(404, "MEAL_NOT_FOUND", "餐食不存在");
  }

  const existingItems = existing.meal_items;
  const existingIds = new Set(existingItems.map((item) => item.id));
  const fieldErrors: Record<string, string> = {};
  const seenIds = new Set<string>();
  input.items.forEach((item, index) => {
    if (!item.id) {
      return;
    }
    if (!existingIds.has(item.id)) {
      fieldErrors[`items.${index}.id`] = "明细不存在";
      return;
    }
    if (seenIds.has(item.id)) {
      fieldErrors[`items.${index}.id`] = "明细 id 不能重复";
      return;
    }
    seenIds.add(item.id);
  });
  if (Object.keys(fieldErrors).length > 0) {
    throw validationError(fieldErrors);
  }

  // First honour explicit ids, then match remaining items without an id to
  // the first still-unused row with the same foodId.
  const assignedIds: Array<string | null> = input.items.map(
    (item) => item.id ?? null,
  );
  const usedIds = new Set(
    assignedIds.filter((id): id is string => id !== null),
  );
  input.items.forEach((item, index) => {
    if (assignedIds[index] || !item.foodId) {
      return;
    }
    const candidate = existingItems.find(
      (row) => row.food_id === item.foodId && !usedIds.has(row.id),
    );
    if (candidate) {
      assignedIds[index] = candidate.id;
      usedIds.add(candidate.id);
    }
  });

  const foodMap = await loadFoodsForItems(prisma, input.items);
  const items = await resolveMealItems(input.items, foodMap, deps, testSignal);

  return prisma.$transaction(async (transaction) => {
    await transaction.meal_items.deleteMany({
      where: {
        meal_id: mealId,
        ...(usedIds.size > 0 ? { id: { notIn: [...usedIds] } } : {}),
      },
    });

    for (let index = 0; index < items.length; index += 1) {
      const item = items[index]!;
      const data = itemCreateData(item, index);
      const existingId = assignedIds[index];
      if (existingId) {
        await transaction.meal_items.update({
          where: { id: existingId },
          data,
        });
      } else {
        await transaction.meal_items.create({
          data: { ...data, meal_id: mealId },
        });
      }
    }

    await transaction.meal_logs.update({
      where: { id: mealId },
      data: {
        meal_type: input.mealType,
        eaten_at: new Date(input.eatenAt),
      },
    });

    const saved = await transaction.meal_logs.findUniqueOrThrow({
      where: { id: mealId },
      include: MEAL_INCLUDE,
    });

    return toMealDto(saved);
  });
}

export async function listMeals(
  userId: string,
  date: string,
  timeZone: string,
): Promise<MealDto[]> {
  const { start, end } = getLocalDayRange(date, timeZone);

  const meals = await prisma.meal_logs.findMany({
    where: {
      user_id: userId,
      eaten_at: {
        gte: start,
        lt: end,
      },
    },
    orderBy: [{ eaten_at: "asc" }, { created_at: "asc" }],
    include: MEAL_INCLUDE,
  });

  return meals.map(toMealDto);
}
