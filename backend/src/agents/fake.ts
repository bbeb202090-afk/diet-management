import type { VisionCandidate, VisionOutput } from "../domain/draft";
import {
  CONCERN_DISCLAIMER,
  PLAN_DISCLAIMER,
  type ConcernAnalysisAgentInput,
  type ConcernAnalysisAgentOutput,
  type WeeklyPlanAgentInput,
  type WeeklyPlanAgentOutput,
} from "../domain/concern";
import {
  FOOD_NUTRITION_PROMPT_VERSION,
  type FoodNutritionAgentInput,
  type FoodNutritionAgentOutput,
} from "../domain/meal";
import {
  REPORT_DISCLAIMER,
  type ReportAgentInput,
  type ReportNarrativeOutput,
  type ReportPeriod,
} from "../domain/report";
import {
  AgentFailureError,
  AgentTimeoutError,
  type ReportAgent,
  type ReportAgentRequest,
  type TextAgent,
  type TextAgentRequest,
  type VisionAgent,
  type VisionAgentRequest,
} from "./types";

const delay = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Deterministic fake for the Playwright/E2E chain. The fixed image bytes are
 * not interpreted; only the optional `e2e-xxxx` marker in the uploaded
 * filename (used by the browser test to make records uniquely findable) and
 * the explicit test signal header (used by API tests) change its output.
 */
function markerFromFilename(filename: string | undefined): string | null {
  if (!filename) {
    return null;
  }
  const match = filename.match(/e2e-[a-z0-9]+/i);
  return match ? match[0].toLowerCase() : null;
}

export class FakeVisionAgent implements VisionAgent {
  readonly modelName = "fake-vision-v1";
  readonly provider = "fake" as const;

  async recognize(input: VisionAgentRequest): Promise<VisionOutput> {
    await delay(5);
    if (input.testSignal === "timeout") {
      throw new AgentTimeoutError("vision");
    }

    const rice: VisionCandidate = {
      candidateId: "c1",
      name: "米饭",
      estimatedGrams: 150,
      gramsRange: [120, 180],
      portionLabel: "一小碗",
      preparation: "plain",
      foodGroupHint: "staple",
      confidence: 0.82,
      needsConfirmation: ["grams"],
      notes: null,
    };

    const marker = markerFromFilename(input.filename);
    const second: VisionCandidate = marker
      ? {
          candidateId: "c2",
          name: `小菜-${marker}`,
          estimatedGrams: 80,
          gramsRange: [60, 100],
          portionLabel: "半份",
          preparation: "stir_fried",
          foodGroupHint: "mixed",
          confidence: 0.6,
          needsConfirmation: ["grams"],
          notes: null,
        }
      : {
          candidateId: "c2",
          name: "番茄炒蛋",
          estimatedGrams: 120,
          gramsRange: [90, 160],
          portionLabel: "半份",
          preparation: "stir_fried",
          foodGroupHint: "mixed",
          confidence: 0.7,
          needsConfirmation: ["grams", "oilLevel"],
          notes: "油量无法从照片判断",
        };

    return {
      schemaVersion: "meal-vision/v1",
      overallConfidence: 0.78,
      items: [rice, second],
      warnings: [],
    };
  }
}

const PERIOD_LABELS: Record<ReportPeriod, string> = {
  week: "本周",
  month: "本月",
  year: "本年",
};

export class FakeReportAgent implements ReportAgent {
  readonly modelName = "fake-report-v1";
  readonly provider = "fake" as const;

  async generate(input: ReportAgentRequest): Promise<ReportNarrativeOutput> {
    await delay(5);
    if (input.testSignal === "fail") {
      throw new AgentFailureError("report", "模拟报告 Agent 失败");
    }

    const { diet, activity } = input;
    const label = PERIOD_LABELS[input.period];
    const hasDiet = diet.mealCount > 0;
    const hasActivity = activity.activitySessions > 0;

    const headline =
      hasDiet && hasActivity
        ? `${label}记录了 ${diet.mealCount} 餐和 ${activity.activitySessions} 次运动，累计运动 ${activity.activityMinutes} 分钟`
        : hasActivity
          ? `${label}记录了 ${activity.activitySessions} 次运动，累计 ${activity.activityMinutes} 分钟`
          : `${label}记录了 ${diet.recordedDays} 天，共 ${diet.mealCount} 餐`;

    const sections: ReportNarrativeOutput["sections"] = [];

    if (hasDiet) {
      const coverageText =
        diet.itemCount === 0
          ? `${label}暂无饮食明细，无法计算营养覆盖率。`
          : `${label}共 ${diet.itemCount} 条明细，其中 ${diet.itemsWithKnownEnergy} 条有已知热量，覆盖率为 ${diet.nutritionCoveragePct}%。`;
      const energyText =
        diet.energyKcalKnown === null
          ? `${label}没有可用的已知热量合计，未知营养没有按 0 计算。`
          : `${label}已知热量合计为 ${diet.energyKcalKnown} 千卡，只代表有营养数据的部分。`;

      sections.push(
        {
          key: "diet",
          metricKeys: ["recordedDays", "completeDays", "mealCount"],
          text: `${label}有 ${diet.recordedDays} 天留下饮食记录，其中 ${diet.completeDays} 天早午晚三餐齐全；未记录的天数不能代表没有摄入。`,
        },
        {
          key: "nutrition",
          metricKeys: [
            "nutritionCoveragePct",
            "itemsWithKnownEnergy",
            "itemsWithUnknownEnergy",
            "energyKcalKnown",
          ],
          text: `${coverageText}${energyText}`,
        },
      );
    }

    if (hasActivity) {
      const activityEnergyText =
        activity.activityEnergyKcalKnown === null
          ? `${label}运动消耗缺少可估算的活动类型，按未知保留，没有按 0 计算。`
          : `${label}运动消耗按活动类型、强度与时长用 MET 估算合计约 ${activity.activityEnergyKcalKnown} 千卡（默认体重 60kg，仅供参考）。`;
      sections.push({
        key: "activity",
        metricKeys: [
          "activitySessions",
          "activityMinutes",
          "activityDays",
          "activityEnergyKcalKnown",
        ],
        text: `${label}共记录 ${activity.activitySessions} 次运动，累计 ${activity.activityMinutes} 分钟，分布在 ${activity.activityDays} 天。${activityEnergyText}`,
      });
    }

    const caveats: string[] = [];
    if (diet.itemsWithUnknownEnergy > 0) {
      caveats.push(
        `有 ${diet.itemsWithUnknownEnergy} 条明细没有可用营养数据，热量合计只代表已知部分。`,
      );
    }
    if (hasActivity) {
      caveats.push(
        activity.activityEnergyKcalKnown === null
          ? "运动消耗缺少可估算的活动类型，按未知保留，未按 0 计算。"
          : "运动消耗为按 MET 与默认体重 60kg 估算的参考值，不代表实测消耗。",
      );
    }

    return {
      schemaVersion: "report/v1",
      headline,
      sections,
      caveats,
      disclaimer: REPORT_DISCLAIMER,
    };
  }
}

function clip(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

function fakeConcernAnalysis(
  input: ConcernAnalysisAgentInput,
): ConcernAnalysisAgentOutput {
  const title = clip(input.concern.title, 80);
  return {
    schemaVersion: "concern-analysis/v1",
    summary: `围绕“${title}”的可能影响因素与可尝试行动如下，仅供自我观察参考。`,
    factors: [
      {
        title: "日常节奏与压力",
        explanation: `“${title}”可能与作息、进餐时间、工作或学习安排的变化有关；先留意它在哪些时段或场景更容易出现。`,
      },
      {
        title: "饮食与活动习惯",
        explanation:
          "饮食不规律、久坐或活动量波动时，困扰可能更容易持续。这只是需要结合你自己的记录去观察的可能因素。",
      },
    ],
    actions: [
      {
        title: "记录 3 天观察",
        suggestion:
          "接下来 3 天，在困扰出现时简单记下时间、当时在做的事和前后感受，先不急着下结论。",
      },
      {
        title: "从一个小时刻开始",
        suggestion:
          "选一件最容易做到的小事开始，例如按可用时间规律喝水、饭后散步 10 分钟或提前 15 分钟休息。",
      },
    ],
    caveats: [
      "以上只是基于文字描述的可能因素，不是诊断；如果困扰持续、加重或影响日常生活，请咨询医生或心理专业人士。",
    ],
    disclaimer: CONCERN_DISCLAIMER,
  };
}

function fakeWeeklyPlan(input: WeeklyPlanAgentInput): WeeklyPlanAgentOutput {
  const title = clip(input.concern.title, 110);
  const availableTime = input.preferences.availableTime;
  const dietaryPreferences = input.preferences.dietaryPreferences;
  const activityLimitations = input.preferences.activityLimitations;

  const summaryParts = [
    `围绕“${clip(input.concern.title, 80)}”，结合已保存的分析与你的补充条件，给出本周可以尝试的安排。`,
  ];
  if (input.includeRecentSummary && input.recentSummary) {
    const { range, empty, diet, activity } = input.recentSummary;
    const recordText = empty
      ? "暂未记录饮食或运动"
      : `记录 ${diet.mealCount} 餐、${diet.recordedDays} 天饮食记录、${activity.activitySessions} 次运动、累计 ${activity.activityMinutes} 分钟`;
    summaryParts.push(
      `已参考近 7 天记录（${range.start} 至 ${range.end}）：${recordText}。`,
    );
  } else {
    summaryParts.push(
      "未参考近 7 天饮食与运动记录，仅依据困扰描述、分析结果和补充条件制定。",
    );
  }

  const dietParts: string[] = [];
  if (availableTime) {
    dietParts.push(
      `可用时间：${clip(availableTime, 80)}，把备餐和用餐尽量放在这些时段`,
    );
  }
  if (dietaryPreferences) {
    dietParts.push(`饮食偏好：${clip(dietaryPreferences, 100)}，在可选范围内优先满足`);
  }
  dietParts.push("每餐搭配一份蔬菜或水果，保持规律三餐");

  const activityParts: string[] = [];
  if (availableTime) {
    activityParts.push(`可放在 ${clip(availableTime, 60)}`);
  }
  if (activityLimitations) {
    activityParts.push(
      `活动限制：${clip(activityLimitations, 120)}，只选择不受限且安全的项目`,
    );
  } else {
    activityParts.push("选择低冲击、可随时停止的项目");
  }
  activityParts.push(
    "本周安排 2 次 20 分钟快走或舒展，感到不适立即停止；这是计划安排，不代表已完成，也不会计入实际运动记录",
  );

  const caveats = [
    "计划中的运动只是安排，不代表已完成，也不会写入实际运动记录。",
    input.includeRecentSummary && input.recentSummary
      ? "近期摘要只代表已确认的饮食与运动记录，未记录的日子不代表没有发生。"
      : "本次未参考你的近期饮食与运动记录。",
    "计划需结合自身情况调整；如出现不适或困扰加重，请咨询专业人士。",
  ];

  return {
    schemaVersion: "weekly-plan/v1",
    title: `${title}的一周计划`,
    summary: summaryParts.join(""),
    items: [
      {
        category: "diet",
        title: "规律安排饮食",
        details: `${dietParts.join("；")}。`,
      },
      {
        category: "activity",
        title: "安排温和运动",
        details: `${activityParts.join("；")}。`,
      },
      {
        category: "other",
        title: "记录与复盘",
        details:
          "每天用 1 分钟记下困扰出现的场景和感受，周末回看一次变化，再决定下周是否调整安排。",
      },
    ],
    caveats,
    disclaimer: PLAN_DISCLAIMER,
  };
}

/**
 * Deterministic per-100g nutrition table for the fake nutrition estimator.
 * Values are rough common-food references; the first matching keyword wins,
 * otherwise DEFAULT_FOOD_NUTRITION is used.
 */
const FAKE_FOOD_NUTRITION_PER_100G: Array<{
  keywords: string[];
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}> = [
  { keywords: ["米饭"], kcal: 116, protein: 2.6, carbs: 25.9, fat: 0.3 },
  { keywords: ["米线", "米粉", "过桥米线"], kcal: 110, protein: 2.2, carbs: 24.5, fat: 0.4 },
  { keywords: ["番茄炒蛋"], kcal: 85, protein: 4.8, carbs: 3.9, fat: 5.6 },
  { keywords: ["苹果"], kcal: 52, protein: 0.3, carbs: 13.8, fat: 0.2 },
  { keywords: ["鸡胸肉"], kcal: 133, protein: 24.6, carbs: 0, fat: 2.5 },
  { keywords: ["鸡蛋"], kcal: 144, protein: 13.3, carbs: 2.8, fat: 8.8 },
  { keywords: ["牛奶"], kcal: 54, protein: 3.0, carbs: 3.4, fat: 3.2 },
  { keywords: ["面条"], kcal: 110, protein: 3.5, carbs: 22.5, fat: 0.8 },
  { keywords: ["香蕉"], kcal: 93, protein: 1.4, carbs: 22.0, fat: 0.2 },
];

const DEFAULT_FOOD_NUTRITION = {
  kcal: 150,
  protein: 8,
  carbs: 15,
  fat: 6,
};

function fakeFoodNutrition(
  input: FoodNutritionAgentInput,
): FoodNutritionAgentOutput {
  const name = input.foodName.trim();
  const per100g =
    FAKE_FOOD_NUTRITION_PER_100G.find((entry) =>
      entry.keywords.some((keyword) => name.includes(keyword)),
    ) ?? DEFAULT_FOOD_NUTRITION;

  return {
    schemaVersion: FOOD_NUTRITION_PROMPT_VERSION,
    kcalPer100g: per100g.kcal,
    proteinGPer100g: per100g.protein,
    carbsGPer100g: per100g.carbs,
    fatGPer100g: per100g.fat,
    // The fake Agent only analyses the food and estimates portion grams when
    // the input has none; the backend service does the portion calculation.
    estimatedGrams: input.portionGrams === null ? 100 : null,
  };
}

/**
 * Deterministic stand-in for the shared text-model client. Concern analysis,
 * weekly plan and food nutrition estimation go through `generate()`; the task
 * decides which structured output is returned. The test signal header lets
 * API tests simulate failure/timeout without any external call.
 */
export class FakeTextAgent implements TextAgent {
  readonly modelName = "fake-text-v1";
  readonly provider = "fake" as const;

  async generate(request: TextAgentRequest): Promise<unknown> {
    await delay(5);

    if (request.task === "concern_analysis") {
      if (request.testSignal === "fail") {
        throw new AgentFailureError("concern", "模拟困扰分析 Agent 失败");
      }
      if (request.testSignal === "timeout") {
        throw new AgentTimeoutError("concern");
      }
      return fakeConcernAnalysis(request.input);
    }

    if (request.task === "food_nutrition") {
      if (request.testSignal === "fail") {
        throw new AgentFailureError("nutrition", "模拟营养估算 Agent 失败");
      }
      if (request.testSignal === "timeout") {
        throw new AgentTimeoutError("nutrition");
      }
      return fakeFoodNutrition(request.input);
    }

    if (request.testSignal === "fail") {
      throw new AgentFailureError("plan", "模拟一周计划 Agent 失败");
    }
    if (request.testSignal === "timeout") {
      throw new AgentTimeoutError("plan");
    }
    return fakeWeeklyPlan(request.input);
  }
}
