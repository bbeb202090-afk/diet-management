import express from "express";
import cookieParser from "cookie-parser";
import { prisma } from "./db";
import { errorHandler, notFound } from "./http/error-handler";
import { requestId } from "./http/request-id";
import { foodsRouter } from "./routes/foods";
import { mealsRouter } from "./routes/meals";
import { sessionRouter } from "./routes/session";

export function createApp(): express.Express {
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
      response.json({ status: "ok", database: "up" });
    } catch {
      response.status(503).json({ status: "degraded", database: "down" });
    }
  });

  app.use("/api/session", sessionRouter);
  app.use("/api/foods", foodsRouter);
  app.use("/api/meals", mealsRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
