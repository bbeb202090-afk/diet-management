import { prisma } from "../db";
import {
  buildMealItems,
  MealItemError,
  toMealDto,
  type FoodReference,
  type MealDto,
  type MealInput,
} from "../domain/meal";
import { getLocalDayRange } from "../domain/time";
import { validationError } from "../http/errors";

export async function createMeal(
  userId: string,
  input: MealInput,
): Promise<MealDto> {
  return prisma.$transaction(async (transaction) => {
    const foodIds = [
      ...new Set(
        input.items.flatMap((item) => (item.foodId ? [item.foodId] : [])),
      ),
    ];

    const foods = foodIds.length
      ? await transaction.foods.findMany({ where: { id: { in: foodIds } } })
      : [];
    const foodMap = new Map<string, FoodReference>(
      foods.map((food) => [food.id, food]),
    );

    const missingFields: Record<string, string> = {};
    input.items.forEach((item, index) => {
      if (item.foodId && !foodMap.has(item.foodId)) {
        missingFields[`items.${index}.foodId`] = "食物不存在";
      }
    });
    if (Object.keys(missingFields).length > 0) {
      throw validationError(missingFields);
    }

    let items;
    try {
      items = buildMealItems(input.items, foodMap);
    } catch (error) {
      if (error instanceof MealItemError) {
        throw validationError({
          [`items.${error.index}.${error.field}`]: error.message,
        });
      }
      throw error;
    }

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
        meal_id: meal.id,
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
      })),
    });

    const saved = await transaction.meal_logs.findUniqueOrThrow({
      where: { id: meal.id },
      include: { meal_items: { orderBy: [{ position: "asc" }, { id: "asc" }] } },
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
    include: {
      meal_items: { orderBy: [{ position: "asc" }, { id: "asc" }] },
    },
  });

  return meals.map(toMealDto);
}
