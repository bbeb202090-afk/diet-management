import { prisma } from "../db";
import type {
  CandidateMatch,
  NutritionPer100g,
  VisionCandidate,
} from "../domain/draft";
import { numericToNumber, type NumericLike } from "../domain/meal";

export function normalizeFoodName(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");
}

export type CatalogueFood = {
  id: string;
  name: string;
  kcal_per_100g: NumericLike;
  protein_g_per_100g: NumericLike;
  carbs_g_per_100g: NumericLike;
  fat_g_per_100g: NumericLike;
  food_aliases: Array<{ normalized_alias: string }>;
};

export function nutritionOf(food: {
  kcal_per_100g: NumericLike;
  protein_g_per_100g: NumericLike;
  carbs_g_per_100g: NumericLike;
  fat_g_per_100g: NumericLike;
}): NutritionPer100g {
  return {
    kcal: numericToNumber(food.kcal_per_100g),
    proteinG: numericToNumber(food.protein_g_per_100g),
    carbsG: numericToNumber(food.carbs_g_per_100g),
    fatG: numericToNumber(food.fat_g_per_100g),
  };
}

function resolveMatches(
  matches: CatalogueFood[],
  matchType: CandidateMatch["matchType"],
  score: number,
): CandidateMatch | null {
  if (matches.length === 0) {
    return null;
  }
  if (matches.length > 1) {
    return {
      status: "ambiguous",
      foodId: null,
      foodName: null,
      matchType: null,
      score: null,
      nutritionPer100g: null,
    };
  }
  const food = matches[0]!;
  return {
    status: "matched",
    foodId: food.id,
    foodName: food.name,
    matchType,
    score,
    nutritionPer100g: nutritionOf(food),
  };
}

const UNMATCHED: CandidateMatch = {
  status: "unmatched",
  foodId: null,
  foodName: null,
  matchType: null,
  score: null,
  nutritionPer100g: null,
};

/**
 * Deterministic food-library matching:
 *   alias exact -> food name exact -> cautious containment.
 * Ambiguous matches stay ambiguous so the user has to pick; the model hint is
 * never used as nutrition evidence.
 */
export function buildFoodMatcher(
  foods: CatalogueFood[],
): (candidate: Pick<VisionCandidate, "name">) => CandidateMatch {
  const normalizedFoods = foods.map((food) => ({
    food,
    key: normalizeFoodName(food.name),
  }));

  return (candidate) => {
    const key = normalizeFoodName(candidate.name);
    if (!key) {
      return UNMATCHED;
    }

    const aliases = foods.filter((food) =>
      food.food_aliases.some((alias) => alias.normalized_alias === key),
    );
    const aliasMatch = resolveMatches(aliases, "alias", 1);
    if (aliasMatch) {
      return aliasMatch;
    }

    const exact = normalizedFoods
      .filter((entry) => entry.key === key)
      .map((entry) => entry.food);
    const exactMatch = resolveMatches(exact, "exact", 1);
    if (exactMatch) {
      return exactMatch;
    }

    const contains = normalizedFoods
      .filter((entry) => {
        if (entry.key.length < 2) {
          return false;
        }
        return key.includes(entry.key) || entry.key.includes(key);
      })
      .map((entry) => entry.food);
    const containsMatch = resolveMatches(contains, "contains", 0.8);
    if (containsMatch) {
      return containsMatch;
    }

    return UNMATCHED;
  };
}

export async function loadFoodMatcher(): Promise<
  (candidate: Pick<VisionCandidate, "name">) => CandidateMatch
> {
  const foods = await prisma.foods.findMany({
    include: { food_aliases: { select: { normalized_alias: true } } },
    orderBy: { name: "asc" },
  });
  return buildFoodMatcher(foods);
}
