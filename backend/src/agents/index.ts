import path from "node:path";
import { LocalImageStore, type ImageStore } from "../storage/image-store";
import { FakeReportAgent, FakeTextAgent, FakeVisionAgent } from "./fake";
import type { ReportAgent, TextAgent, VisionAgent } from "./types";

export type AppDependencies = {
  visionAgent: VisionAgent;
  reportAgent: ReportAgent;
  /** Shared text-model client for concern analysis and weekly plan tasks. */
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
  if (
    process.env.NODE_ENV === "production" &&
    (visionProvider === "fake" ||
      reportProvider === "fake" ||
      textProvider === "fake")
  ) {
    throw new Error("生产环境不允许使用 fake Agent");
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
