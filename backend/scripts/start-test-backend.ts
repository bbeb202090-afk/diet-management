/**
 * Starts the test backend with the fixed Agent implementations injected into
 * this process at startup. Tests run over real HTTP against this process, so
 * vi.mock() is neither needed nor able to replace the agents.
 *
 * Defaults (override with env vars):
 *   DATABASE_URL=postgresql://postgres@127.0.0.1:55432/diet_test
 *   PORT=3001
 *   VISION_PROVIDER=fake
 *   REPORT_PROVIDER=fake
 *   TEXT_PROVIDER=fake
 */
process.env.DATABASE_URL ??= "postgresql://postgres@127.0.0.1:55432/diet_test";
process.env.COOKIE_SECURE = "false";
process.env.PORT ??= "3001";
process.env.VISION_PROVIDER = "fake";
process.env.REPORT_PROVIDER = "fake";
process.env.TEXT_PROVIDER = "fake";

async function main(): Promise<void> {
  await import("../server");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

export {};
