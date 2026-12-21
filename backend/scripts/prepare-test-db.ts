import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { Client } from "pg";

/**
 * Prepares the disposable PostgreSQL test database:
 *  - applies the baseline schema (idempotent, never drops anything);
 *  - applies every migration in db/migrations (all are written to be idempotent,
 *    including 004_demo_foods.sql which idempotently inserts the four demo foods);
 *  - seeds the four demo foods when the foods table is empty, using fixed IDs
 *    so the existing manual Playwright test keeps finding "米饭".
 *
 * This script refuses to run against anything that is not named `diet_test`.
 */
const DEFAULT_URL = "postgresql://postgres@127.0.0.1:55432/diet_test";

const DEMO_FOODS = [
  {
    id: "06230515-ca98-45b8-a4eb-9dc008085ee6",
    name: "米饭",
    kcal: 116,
    protein: 2.6,
    carbs: 25.9,
    fat: 0.3,
  },
  {
    id: "6b9dbfb8-4192-4a1a-9c3b-d000197a5dad",
    name: "番茄炒蛋",
    kcal: 85,
    protein: 4.8,
    carbs: 3.9,
    fat: 5.6,
  },
  {
    id: "1f0c125c-6257-40aa-b051-0a370836e98c",
    name: "苹果",
    kcal: 52,
    protein: 0.3,
    carbs: 13.8,
    fat: 0.2,
  },
  {
    id: "2d1d1244-a1b4-47bb-a0d5-d0a2c1a915da",
    name: "鸡胸肉",
    kcal: 133,
    protein: 24.6,
    carbs: 0,
    fat: 2.5,
  },
] as const;

async function main(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL ?? DEFAULT_URL;
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (databaseName !== "diet_test") {
    throw new Error(
      `[test-db] 拒绝操作非测试数据库 "${databaseName}"，只允许 diet_test`,
    );
  }

  const root = path.resolve(process.cwd(), "..");
  const schemaSql = fs.readFileSync(path.join(root, "db", "schema.sql"), "utf8");
  const migrationsDir = path.join(root, "db", "migrations");
  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const baseline = await client.query(
      "SELECT to_regclass('diet.food_recognition_drafts') AS table_name",
    );
    if (!baseline.rows[0]?.table_name) {
      // Fresh database: create the current baseline directly.
      await client.query(schemaSql);
    }
    // Existing database: only forward migrations run; every migration in this
    // repository is idempotent so the command can safely be repeated.
    for (const file of migrationFiles) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      await client.query(sql);
    }

    for (const food of DEMO_FOODS) {
      const existing = await client.query(
        "SELECT 1 FROM diet.foods WHERE name = $1 LIMIT 1",
        [food.name],
      );
      if (existing.rowCount) {
        continue;
      }
      await client.query(
        `INSERT INTO diet.foods
           (id, name, source_name, kcal_per_100g, protein_g_per_100g, carbs_g_per_100g, fat_g_per_100g)
         VALUES ($1, $2, '演示食物库', $3, $4, $5, $6)`,
        [food.id, food.name, food.kcal, food.protein, food.carbs, food.fat],
      );
    }
  } finally {
    await client.end();
  }

  console.log(`[test-db] schema and migrations ready: ${url}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
