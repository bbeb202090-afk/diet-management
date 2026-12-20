import { Router } from "express";
import type { AppDependencies } from "../agents/index";
import {
  concernCreateSchema,
  concernParamsSchema,
  concernUpdateSchema,
  weeklyPlanInputSchema,
} from "../domain/concern";
import { unauthorized } from "../http/errors";
import { parseInput } from "../lib/validation";
import { requireSession } from "../middleware/require-session";
import {
  analyzeConcern,
  createConcern,
  deleteConcern,
  generateWeeklyPlan,
  getConcernDetail,
  listConcerns,
  updateConcern,
} from "../services/concerns";

export function createConcernsRouter(deps: AppDependencies): Router {
  const router = Router();
  router.use(requireSession);

  router.get("/", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }
    response.json(await listConcerns(auth.userId));
  });

  router.post("/", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }
    const input = parseInput(concernCreateSchema, request.body ?? {});
    response.status(201).json(await createConcern(auth.userId, input));
  });

  router.post("/:id/analyze", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }
    const { id } = parseInput(concernParamsSchema, request.params);
    const testSignal = request.header("x-test-text") ?? undefined;
    const analysis = await analyzeConcern(auth.userId, id, deps, testSignal);
    response.status(201).json(analysis);
  });

  router.post("/:id/plans", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }
    const { id } = parseInput(concernParamsSchema, request.params);
    const input = parseInput(weeklyPlanInputSchema, request.body ?? {});
    const testSignal = request.header("x-test-text") ?? undefined;
    const plan = await generateWeeklyPlan(
      auth.userId,
      auth.user.timeZone,
      id,
      input,
      deps,
      testSignal,
    );
    response.status(201).json(plan);
  });

  router.get("/:id", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }
    const { id } = parseInput(concernParamsSchema, request.params);
    response.json(await getConcernDetail(auth.userId, id));
  });

  router.patch("/:id", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }
    const { id } = parseInput(concernParamsSchema, request.params);
    const input = parseInput(concernUpdateSchema, request.body ?? {});
    response.json(await updateConcern(auth.userId, id, input));
  });

  router.delete("/:id", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }
    const { id } = parseInput(concernParamsSchema, request.params);
    await deleteConcern(auth.userId, id);
    response.status(204).end();
  });

  return router;
}
