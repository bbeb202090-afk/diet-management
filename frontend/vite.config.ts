import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

// Development only: Vite serves the page on 5173 and forwards /api to Express.
// Production keeps the relative /api path and relies on same-origin proxying.
const apiTarget = process.env.VITE_API_TARGET ?? "http://127.0.0.1:3000";

export default defineConfig({
  plugins: [vue()],
  server: {
    // Listen on all interfaces so a phone on the same LAN can open the page.
    // The backend stays on 127.0.0.1; Vite forwards /api server-side.
    host: "0.0.0.0",
    port: 5173,
    proxy: {
      "/api": apiTarget,
    },
  },
});
