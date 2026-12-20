import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.api.test.ts"],
    // The suites talk to the same standalone Express process and test DB.
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 30_000,
  },
});
