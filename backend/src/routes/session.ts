import { Router } from "express";
import { config } from "../config";
import { prisma } from "../db";
import { sessionInputSchema } from "../domain/session";
import { sessionCookieOptions } from "../http/cookie";
import { unauthorized } from "../http/errors";
import { parseInput } from "../lib/validation";
import {
  hashSessionToken,
  resolveSession,
  startSession,
} from "../services/session";

export const sessionRouter = Router();

sessionRouter.post("/", async (request, response) => {
  const input = parseInput(sessionInputSchema, request.body ?? {});
  const existingToken = request.cookies?.[config.cookieName] as
    | string
    | undefined;
  const started = await startSession(existingToken, input);

  response.cookie(config.cookieName, started.token, {
    ...sessionCookieOptions(),
    maxAge: Math.max(0, started.expiresAt.getTime() - Date.now()),
  });

  response.status(started.created ? 201 : 200).json({
    created: started.created,
    user: started.user,
    expiresAt: started.expiresAt.toISOString(),
  });
});

sessionRouter.get("/", async (request, response) => {
  const token = request.cookies?.[config.cookieName] as string | undefined;
  const auth = await resolveSession(token);
  if (!auth) {
    throw unauthorized();
  }
  response.json({
    user: auth.user,
    expiresAt: auth.expiresAt.toISOString(),
  });
});

sessionRouter.delete("/", async (request, response) => {
  const token = request.cookies?.[config.cookieName] as string | undefined;
  if (token) {
    await prisma.sessions.deleteMany({
      where: { token_hash: hashSessionToken(token) },
    });
  }
  response.clearCookie(config.cookieName, sessionCookieOptions());
  response.status(204).end();
});
