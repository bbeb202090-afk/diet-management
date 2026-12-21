import express from "express";
import cookieParser from "cookie-parser";
import {
  createRuntimeDependencies,
  type AppDependencies,
} from "./agents/index";
import { prisma } from "./db";
import { errorHandler, notFound } from "./http/error-handler";
import { requestId } from "./http/request-id";
import { activitiesRouter } from "./routes/activities";
import { createConcernsRouter } from "./routes/concerns";
import { foodsRouter } from "./routes/foods";
import { createMealDraftsRouter } from "./routes/meal-drafts";
import { createMealsRouter } from "./routes/meals";
import { createReportsRouter } from "./routes/reports";
import { sessionRouter } from "./routes/session";
import { createWeeklyPlansRouter } from "./routes/weekly-plans";

export function createApp(
  deps: AppDependencies = createRuntimeDependencies(),
): express.Express {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use(requestId);
  app.use((_request, response, next) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "same-origin");
    next();
  });

  app.use(express.json({ limit: "64kb" }));
  app.use(cookieParser());

  app.get("/api/health", async (_request, response) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      response.json({
        status: "ok",
        database: "up",
        agents: {
          vision: deps.visionAgent.modelName,
          report: deps.reportAgent.modelName,
          text: deps.textAgent.modelName,
        },
      });
    } catch (error) {
      const detail =
        error instanceof Error
          ? `${error.name}: ${error.message}`
          : String(error);
      console.error(`[health] 数据库检查失败（${detail}）`);
      response.status(503).json({ status: "degraded", database: "down" });
    }
  });

  app.use("/api/session", sessionRouter);
  app.use("/api/foods", foodsRouter);
  app.use("/api/meals", createMealsRouter(deps));
  app.use("/api/activities", activitiesRouter);
  app.use("/api/meal-drafts", createMealDraftsRouter(deps));
  app.use("/api/reports", createReportsRouter(deps));
  app.use("/api/concerns", createConcernsRouter(deps));
  app.use("/api/weekly-plans", createWeeklyPlansRouter(deps));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
