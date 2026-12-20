import { createHash, randomBytes } from "node:crypto";
import { config } from "../config";
import { prisma } from "../db";
import { assertValidTimeZone } from "../domain/time";
import type { SessionInput } from "../domain/session";
import { ApiError } from "../http/errors";

export type SessionUser = {
  id: string;
  displayName: string;
  timeZone: string;
};

export type SessionAuth = {
  sessionId: string;
  userId: string;
  user: SessionUser;
  expiresAt: Date;
};

export type StartedSession = {
  created: boolean;
  token: string;
  sessionId: string;
  user: SessionUser;
  expiresAt: Date;
};

export function generateSessionToken(): string {
  return `diet_${randomBytes(32).toString("base64url")}`;
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function resolveSession(
  token: string | undefined,
): Promise<SessionAuth | null> {
  if (!token) {
    return null;
  }

  const session = await prisma.sessions.findUnique({
    where: { token_hash: hashSessionToken(token) },
    include: { users: true },
  });

  if (!session) {
    return null;
  }

  if (session.expires_at.getTime() <= Date.now()) {
    await prisma.sessions
      .deleteMany({ where: { id: session.id } })
      .catch(() => undefined);
    return null;
  }

  await prisma.sessions
    .update({
      where: { id: session.id },
      data: { last_seen_at: new Date() },
    })
    .catch(() => undefined);

  return {
    sessionId: session.id,
    userId: session.user_id,
    user: {
      id: session.users.id,
      displayName: session.users.display_name,
      timeZone: session.users.time_zone,
    },
    expiresAt: session.expires_at,
  };
}

/**
 * Reuses a valid cookie when possible. If there is no usable session, the user
 * and session rows are created in one transaction so a half-created identity
 * can never be observed.
 */
export async function startSession(
  existingToken: string | undefined,
  input: SessionInput,
): Promise<StartedSession> {
  const requestedTimeZone = input.timeZone;
  if (requestedTimeZone) {
    assertValidTimeZone(requestedTimeZone);
  }

  const existing = await resolveSession(existingToken);
  if (existing && existingToken) {
    let user = existing.user;
    if (requestedTimeZone && requestedTimeZone !== user.timeZone) {
      const updated = await prisma.users.update({
        where: { id: existing.userId },
        data: { time_zone: requestedTimeZone },
      });
      user = {
        id: updated.id,
        displayName: updated.display_name,
        timeZone: updated.time_zone,
      };
    }

    return {
      created: false,
      token: existingToken,
      sessionId: existing.sessionId,
      user,
      expiresAt: existing.expiresAt,
    };
  }

  const timeZone = requestedTimeZone ?? "Asia/Shanghai";
  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + config.sessionTtlMs);

  const created = await prisma.$transaction(async (transaction) => {
    const user = await transaction.users.create({
      data: {
        display_name: "匿名用户",
        time_zone: timeZone,
      },
    });
    const session = await transaction.sessions.create({
      data: {
        user_id: user.id,
        token_hash: hashSessionToken(token),
        expires_at: expiresAt,
      },
    });
    return { user, session };
  });

  return {
    created: true,
    token,
    sessionId: created.session.id,
    user: {
      id: created.user.id,
      displayName: created.user.display_name,
      timeZone: created.user.time_zone,
    },
    expiresAt,
  };
}

export function assertSessionAuth(
  auth: SessionAuth | undefined,
): asserts auth is SessionAuth {
  if (!auth) {
    throw new ApiError(401, "UNAUTHORIZED", "请先建立会话");
  }
}
