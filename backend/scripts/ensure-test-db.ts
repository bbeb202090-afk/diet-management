import "dotenv/config";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Client } from "pg";

const DEFAULT_PORT = Number(process.env.TEST_PG_PORT ?? 55432);
const DEFAULT_URL = `postgresql://postgres@127.0.0.1:${DEFAULT_PORT}/diet_test`;

async function canConnect(url: string): Promise<boolean> {
  const client = new Client({
    connectionString: url,
    connectionTimeoutMillis: 1_000,
  });
  try {
    await client.connect();
    await client.query("SELECT 1");
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function waitFor(url: string, attempts = 40): Promise<void> {
  for (let index = 0; index < attempts; index += 1) {
    if (await canConnect(url)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`PostgreSQL did not become ready at ${url}`);
}

async function ensureDatabase(
  adminUrl: string,
  databaseName: string,
): Promise<void> {
  const client = new Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const existing = await client.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [databaseName],
    );
    if (!existing.rowCount) {
      await client.query(`CREATE DATABASE ${databaseName}`);
      console.log(`[test-db] created database ${databaseName}`);
    }
  } finally {
    await client.end();
  }
}

async function main(): Promise<void> {
  const explicit = process.env.TEST_DATABASE_URL;
  if (explicit) {
    if (!(await canConnect(explicit))) {
      throw new Error(
        `TEST_DATABASE_URL 无法连接，请检查独立测试库: ${explicit}`,
      );
    }
    console.log("[test-db] using TEST_DATABASE_URL");
    return;
  }

  const isWindows = process.platform === "win32";
  const pgBin =
    process.env.PG_BIN ?? (isWindows ? "D:\\Postgres\\bin" : "/usr/lib/postgresql/16/bin");
  const exe = isWindows ? ".exe" : "";
  const dataDir = path.resolve(process.cwd(), "../.pg-test");
  const logFile = path.join(dataDir, "server.log");
  const adminUrl = `postgresql://postgres@127.0.0.1:${DEFAULT_PORT}/postgres`;

  if (!fs.existsSync(path.join(dataDir, "PG_VERSION"))) {
    fs.mkdirSync(dataDir, { recursive: true });
    execFileSync(
      path.join(pgBin, `initdb${exe}`),
      [
        "-D",
        dataDir,
        "-U",
        "postgres",
        "--auth=trust",
        "--encoding=UTF8",
        "--locale=C",
      ],
      { stdio: "inherit" },
    );
  }

  if (!(await canConnect(adminUrl))) {
    execFileSync(
      path.join(pgBin, `pg_ctl${exe}`),
      [
        "-D",
        dataDir,
        "-o",
        `-p ${DEFAULT_PORT}`,
        "-l",
        logFile,
        "start",
      ],
      { stdio: "inherit" },
    );
  }

  await waitFor(adminUrl);
  await ensureDatabase(adminUrl, "diet_test");
  console.log(`[test-db] ready: ${DEFAULT_URL}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
