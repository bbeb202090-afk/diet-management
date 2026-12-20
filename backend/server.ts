import { createApp } from "./src/app";
import { config } from "./src/config";
import { disconnectPrisma } from "./src/db";

const app = createApp();
const server = app.listen(config.port, config.host, () => {
  console.log(`后端已启动：http://${config.host}:${config.port}`);
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`收到 ${signal}，正在关闭...`);
  server.close(async () => {
    await disconnectPrisma();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
