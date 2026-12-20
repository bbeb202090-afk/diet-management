import { Router } from "express";
import type { AppDependencies } from "../agents/index";
import { reportQuerySchema } from "../domain/report";
import { unauthorized } from "../http/errors";
import { parseInput } from "../lib/validation";
import { requireSession } from "../middleware/require-session";
import { getReport } from "../services/reports";

export function createReportsRouter(deps: AppDependencies): Router {
  const router = Router();
  router.use(requireSession);

  router.get("/", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }
    const query = parseInput(reportQuerySchema, request.query);
    const testSignal = request.header("x-test-report") ?? undefined;
    const report = await getReport(
      auth.userId,
      auth.user.timeZone,
      query,
      deps,
      testSignal,
    );
    response.json(report);
  });

  return router;
}
