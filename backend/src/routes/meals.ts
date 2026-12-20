import { Router } from "express";
import { dateQuerySchema } from "../domain/time";
import { mealInputSchema } from "../domain/meal";
import { unauthorized } from "../http/errors";
import { parseInput } from "../lib/validation";
import { requireSession } from "../middleware/require-session";
import { createMeal, listMeals } from "../services/meals";

export const mealsRouter = Router();

mealsRouter.use(requireSession);

mealsRouter.post("/", async (request, response) => {
  const auth = request.auth;
  if (!auth) {
    throw unauthorized();
  }

  const input = parseInput(mealInputSchema, request.body);
  const meal = await createMeal(auth.userId, input);
  response.status(201).json(meal);
});

mealsRouter.get("/", async (request, response) => {
  const auth = request.auth;
  if (!auth) {
    throw unauthorized();
  }

  const { date } = parseInput(dateQuerySchema, request.query);
  const meals = await listMeals(auth.userId, date, auth.user.timeZone);
  response.json(meals);
});
