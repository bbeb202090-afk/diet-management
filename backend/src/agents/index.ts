import path from "node:path";
import { LocalImageStore, type ImageStore } from "../storage/image-store";
import { FakeReportAgent, FakeTextAgent, FakeVisionAgent } from "./fake";
import type { ReportAgent, TextAgent, VisionAgent } from "./types";

export type AppDependencies = {
  visionAgent: VisionAgent;
  reportAgent: ReportAgent;
  /** Shared text-model client for concern, plan and food nutrition tasks. */
  textAgent: TextAgent;
  imageStore: ImageStore;
  clock: () => Date;
};

function providerName(value: string | undefined): string {
  const provider = (value ?? "fake").trim().toLowerCase();
  return provider;
}

/**
 * Runtime dependencies are chosen once when the Express process starts, so
 * `vi.mock()` in an external test file is never needed: the test backend is
 * launched with `VISION_PROVIDER=fake`, `REPORT_PROVIDER=fake` and
 * `TEXT_PROVIDER=fake`.
 */
export function createRuntimeDependencies(): AppDependencies {
  const visionProvider = providerName(process.env.VISION_PROVIDER);
  const reportProvider = providerName(process.env.REPORT_PROVIDER);
  const textProvider = providerName(process.env.TEXT_PROVIDER);

  if (visionProvider !== "fake") {
    throw new Error(
      `不支持的 VISION_PROVIDER=${visionProvider}。测试/本地请使用 fake；真实模型联调需单独接入适配器。`,
    );
  }
  if (reportProvider !== "fake") {
    throw new Error(
      `不支持的 REPORT_PROVIDER=${reportProvider}。测试/本地请使用 fake；真实模型联调需单独接入适配器。`,
    );
  }
  if (textProvider !== "fake") {
    throw new Error(
      `不支持的 TEXT_PROVIDER=${textProvider}。测试/本地请使用 fake；真实模型联调需单独接入适配器。`,
    );
  }
  const usesFakeAgents =
    visionProvider === "fake" ||
    reportProvider === "fake" ||
    textProvider === "fake";
  // Real model adapters are not implemented yet. Production still refuses fake
  // agents by default; a deployment that intentionally runs the demo build on
  // Railway must opt in explicitly with ALLOW_FAKE_AGENTS_IN_PRODUCTION=true.
  const allowFakeAgentsInProduction =
    process.env.ALLOW_FAKE_AGENTS_IN_PRODUCTION === "true";

  if (
    process.env.NODE_ENV === "production" &&
    usesFakeAgents &&
    !allowFakeAgentsInProduction
  ) {
    throw new Error(
      "生产环境不允许使用 fake Agent（真实模型适配器尚未实现；如为明确知情的演示部署，请设置 ALLOW_FAKE_AGENTS_IN_PRODUCTION=true）",
    );
  }
  if (
    process.env.NODE_ENV === "production" &&
    usesFakeAgents &&
    allowFakeAgentsInProduction
  ) {
    console.warn(
      "[agents] 生产环境正在使用 fake Agent（ALLOW_FAKE_AGENTS_IN_PRODUCTION=true）：拍照识别、报告解读、困扰分析、计划与未知食物营养估算均为固定演示结果，真实模型适配器尚未接入。",
    );
  }

  const storageRoot =
    process.env.IMAGE_STORAGE_DIR ??
    path.resolve(process.cwd(), ".local-storage", "meal-images");

  return {
    visionAgent: new FakeVisionAgent(),
    reportAgent: new FakeReportAgent(),
    textAgent: new FakeTextAgent(),
    imageStore: new LocalImageStore(storageRoot),
    clock: () => new Date(),
  };
}
