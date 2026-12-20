import type { RequestHandler } from "express";
import { config } from "../config";
import { sessionCookieOptions } from "../http/cookie";
import { resolveSession } from "../services/session";
import { unauthorized } from "../http/errors";

export const requireSession: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const token = request.cookies?.[config.cookieName] as string | undefined;
    if (!token) {
      throw unauthorized();
    }

    const auth = await resolveSession(token);
    if (!auth) {
      response.clearCookie(config.cookieName, sessionCookieOptions());
      throw unauthorized();
    }

    request.auth = auth;
    next();
  } catch (error) {
    next(error);
  }
};
