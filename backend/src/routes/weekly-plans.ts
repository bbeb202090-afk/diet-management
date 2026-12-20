import { Router } from "express";
import type { AppDependencies } from "../agents/index";
import {
  planItemParamsSchema,
  planItemUpdateSchema,
  planParamsSchema,
} from "../domain/concern";
import { unauthorized } from "../http/errors";
import { parseInput } from "../lib/validation";
import { requireSession } from "../middleware/require-session";
import {
  adoptWeeklyPlan,
  deletePlanItem,
  getWeeklyPlan,
  updatePlanItem,
} from "../services/concerns";

export function createWeeklyPlansRouter(deps: AppDependencies): Router {
  const router = Router();
  router.use(requireSession);

  router.get("/:id", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }
    const { id } = parseInput(planParamsSchema, request.params);
    response.json(await getWeeklyPlan(auth.userId, id));
  });

  router.post("/:id/adopt", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }
    const { id } = parseInput(planParamsSchema, request.params);
    const result = await adoptWeeklyPlan(auth.userId, id, deps);
    response.json(result);
  });

  router.patch("/:id/items/:itemId", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }
    const { id, itemId } = parseInput(planItemParamsSchema, request.params);
    const input = parseInput(planItemUpdateSchema, request.body ?? {});
    response.json(await updatePlanItem(auth.userId, id, itemId, input, deps));
  });

  router.delete("/:id/items/:itemId", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }
    const { id, itemId } = parseInput(planItemParamsSchema, request.params);
    await deletePlanItem(auth.userId, id, itemId, deps);
    response.status(204).end();
  });

  return router;
}
