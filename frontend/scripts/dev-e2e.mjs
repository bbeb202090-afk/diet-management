import { createServer } from "vite";

/**
 * Starts the Vite dev server for Playwright E2E runs.
 *
 * Defaults:
 *   frontend: http://localhost:5174
 *   /api proxy target: http://127.0.0.1:3001 (the fake-Agent test backend)
 *
 * Run the backend first with:
 *   cd backend && npm run start:test
 */
const port = Number(process.env.E2E_FRONTEND_PORT ?? 5174);
process.env.VITE_API_TARGET ??= "http://127.0.0.1:3001";

const server = await createServer({
  server: {
    host: "0.0.0.0",
    port,
    strictPort: true,
  },
});
await server.listen();
console.log(
  `[e2e] frontend ready: http://localhost:${port} -> ${process.env.VITE_API_TARGET}`,
);
