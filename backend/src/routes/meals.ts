import { Router } from "express";
import type { AppDependencies } from "../agents/index";
import { dateQuerySchema } from "../domain/time";
import {
  mealInputSchema,
  mealParamsSchema,
  mealUpdateInputSchema,
} from "../domain/meal";
import { unauthorized } from "../http/errors";
import { parseInput } from "../lib/validation";
import { requireSession } from "../middleware/require-session";
import {
  createMeal,
  getMeal,
  listMeals,
  updateMeal,
} from "../services/meals";

export function createMealsRouter(deps: AppDependencies): Router {
  const router = Router();

  router.use(requireSession);

  router.post("/", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }

    const input = parseInput(mealInputSchema, request.body);
    const testSignal = request.header("x-test-text") ?? undefined;
    const meal = await createMeal(auth.userId, input, deps, testSignal);
    response.status(201).json(meal);
  });

  router.get("/", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }

    const { date } = parseInput(dateQuerySchema, request.query);
    const meals = await listMeals(auth.userId, date, auth.user.timeZone);
    response.json(meals);
  });

  router.get("/:id", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }

    const { id } = parseInput(mealParamsSchema, request.params);
    const meal = await getMeal(auth.userId, id);
    response.json(meal);
  });

  router.patch("/:id", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }

    const { id } = parseInput(mealParamsSchema, request.params);
    const input = parseInput(mealUpdateInputSchema, request.body);
    const testSignal = request.header("x-test-text") ?? undefined;
    const meal = await updateMeal(auth.userId, id, input, deps, testSignal);
    response.json(meal);
  });

  return router;
}
