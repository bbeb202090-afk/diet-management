import { Router } from "express";
import { prisma } from "../db";
import { numericToNumber } from "../domain/meal";

export const foodsRouter = Router();

foodsRouter.get("/", async (_request, response) => {
  const foods = await prisma.foods.findMany({
    orderBy: { name: "asc" },
    take: 50,
  });

  response.json(
    foods.map((food) => ({
      id: food.id,
      name: food.name,
      source_name: food.source_name,
      source_reference: food.source_reference,
      kcal_per_100g: numericToNumber(food.kcal_per_100g),
      protein_g_per_100g: numericToNumber(food.protein_g_per_100g),
      carbs_g_per_100g: numericToNumber(food.carbs_g_per_100g),
      fat_g_per_100g: numericToNumber(food.fat_g_per_100g),
      created_at: food.created_at.toISOString(),
    })),
  );
});
