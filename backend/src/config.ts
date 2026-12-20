import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`缺少 ${name}，请检查 backend/.env`);
  }
  return value;
}

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(`PORT 不合法: ${process.env.PORT}`);
}

export const config = {
  port,
  host: process.env.HOST ?? "127.0.0.1",
  databaseUrl: required("DATABASE_URL"),
  dbSchema: process.env.DB_SCHEMA ?? "diet",
  cookieName: "diet_session",
  cookieSecure:
    process.env.COOKIE_SECURE === "true" ||
    process.env.NODE_ENV === "production",
  sessionTtlMs: 30 * 24 * 60 * 60 * 1000,
  isTest: process.env.NODE_ENV === "test",
} as const;
