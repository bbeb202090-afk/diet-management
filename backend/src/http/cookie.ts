import type { CookieOptions } from "express";
import { config } from "../config";

/**
 * Shared attributes for the anonymous session cookie. Secure is enabled by
 * config in production; clearing the cookie must use the same attributes so
 * the browser recognizes it as the same cookie.
 */
export function sessionCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: config.cookieSecure,
    path: "/",
  };
}
