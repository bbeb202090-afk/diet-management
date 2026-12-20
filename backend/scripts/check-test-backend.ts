/**
 * Fail fast before API tests if the standalone test backend is missing or was
 * not started with the fixed fake Agents.
 */
const base = process.env.TEST_API_BASE ?? "http://127.0.0.1:3001";

async function main(): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${base}/api/health`);
  } catch {
    throw new Error(
      `无法连接测试后端 ${base}。请先在 backend 目录运行 npm run start:test（独立进程，注入 fake Agent）。`,
    );
  }

  if (!response.ok) {
    throw new Error(`测试后端健康检查失败：HTTP ${response.status}`);
  }
  const health = (await response.json()) as {
    database?: string;
    agents?: { vision?: string; report?: string; text?: string };
  };
  if (health.database !== "up") {
    throw new Error("测试后端数据库不可用，请先运行 npm run test:db:setup。");
  }
  if (
    !health.agents?.vision?.startsWith("fake") ||
    !health.agents?.report?.startsWith("fake") ||
    !health.agents?.text?.startsWith("fake")
  ) {
    throw new Error(
      `测试后端没有注入固定 Agent（vision=${health.agents?.vision}，report=${health.agents?.report}，text=${health.agents?.text}）。请使用 npm run start:test 启动，而不是普通 npm start。`,
    );
  }
  console.log(
    `[test-backend] ok: ${base} (vision=${health.agents.vision}, report=${health.agents.report}, text=${health.agents.text})`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

export {};
