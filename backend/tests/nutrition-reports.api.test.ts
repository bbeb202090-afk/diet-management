import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";

// This suite talks to the standalone test backend on :3001, started with
// `npm run start:test` so FakeReportAgent / FakeVisionAgent are injected into
// that process. Nothing here mocks modules; every request is real HTTP and
// every number is aggregated by PostgreSQL + backend code.
const base = process.env.TEST_API_BASE ?? "http://127.0.0.1:3001";
const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  "postgresql://postgres@127.0.0.1:55432/diet_test";
const anchor = "2026-12-09";
const fixturePath = fileURLToPath(new URL("./fixtures/meal.png", import.meta.url));
const mealImage = fs.readFileSync(fixturePath);

async function withDb<T>(work: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    return await work(db);
  } finally {
    await db.end();
  }
}

type ApiClient = ReturnType<typeof request.agent>;
type Period = "week" | "month" | "year";

type Metrics = {
  mealCount: number;
  mealCountByType: Record<"breakfast" | "lunch" | "dinner" | "snack", number>;
  recordedDays: number;
  completeDays: number;
  partialDays: number;
  itemCount: number;
  itemsWithKnownEnergy: number;
  itemsWithUnknownEnergy: number;
  nutritionCoveragePct: number | null;
  energyKcalKnown: number | null;
  proteinGKnown: number | null;
  carbsGKnown: number | null;
  fatGKnown: number | null;
  vegetableDays: number;
  photoMealCount: number;
  manualMealCount: number;
  activitySessions: number;
  activityMinutes: number;
  activityDays: number;
  activityEnergyKcalKnown: number | null;
};

type ActivityStats = {
  activitySessions: number;
  activityMinutes: number;
  activityDays: number;
  activityEnergyKcalKnown: number | null;
};

type DietStats = Omit<
  Metrics,
  | "activitySessions"
  | "activityMinutes"
  | "activityDays"
  | "activityEnergyKcalKnown"
>;

type DailyPoint = {
  date: string;
  mealCount: number;
  itemCount: number;
  itemsWithKnownEnergy: number;
  itemsWithUnknownEnergy: number;
  energyKcalKnown: number | null;
  activitySessions: number;
  activityMinutes: number;
  activityEnergyKcalKnown: number | null;
};

type ReportBody = {
  period: Period;
  range: { start: string; end: string; timeZone: string };
  empty: boolean;
  diet: DietStats;
  activity: ActivityStats;
  metrics: Metrics;
  habits: {
    recordedDays: number;
    completeDays: number;
    vegetableDays: number;
    nutritionCoveragePct: number | null;
    activityDays: number;
    evidence: {
      recordedDates: string[];
      vegetableDates: string[];
      activityDates: string[];
    };
  };
  daily: DailyPoint[];
  narrative: {
    status: string;
    headline: string;
    sections: Array<{ key: string; metricKeys: string[]; text: string }>;
    caveats: string[];
    disclaimer: string;
  };
};

type FoodDto = {
  id: string;
  name: string;
  kcal_per_100g: number | null;
  protein_g_per_100g: number | null;
  carbs_g_per_100g: number | null;
  fat_g_per_100g: number | null;
};

async function newSession(): Promise<ApiClient> {
  const client = request.agent(base);
  const res = await client.post("/api/session").send({});
  expect([200, 201, 204]).toContain(res.status);
  expect(res.headers["set-cookie"]).toBeTruthy();
  return client;
}

async function fetchFoods(): Promise<Map<string, FoodDto>> {
  const res = await request(base).get("/api/foods").expect(200);
  const foods = res.body as FoodDto[];
  expect(Array.isArray(foods)).toBe(true);
  return new Map(foods.map((food) => [food.name, food]));
}

function foodItem(foods: Map<string, FoodDto>, name: string, grams: number) {
  const food = foods.get(name);
  expect(food, `food library should contain ${name}`).toBeTruthy();
  return { foodId: food!.id, name, portionGrams: grams };
}

async function addMeal(
  client: ApiClient,
  payload: {
    mealType: "breakfast" | "lunch" | "dinner" | "snack";
    eatenAt: string;
    items: Array<Record<string, unknown>>;
  },
): Promise<Record<string, unknown>> {
  const res = await client.post("/api/meals").send(payload).expect(201);
  return res.body as Record<string, unknown>;
}

async function addActivity(
  client: ApiClient,
  payload: {
    activityType: string;
    startedAt: string;
    durationMinutes: number;
    intensity?: "light" | "moderate" | "vigorous";
  },
): Promise<Record<string, unknown>> {
  const res = await client.post("/api/activities").send(payload).expect(201);
  return res.body as Record<string, unknown>;
}

async function uploadDraft(client: ApiClient, filename = "meal.png") {
  const res = await client
    .post("/api/meal-drafts")
    .attach("image", mealImage, { filename, contentType: "image/png" })
    .expect(201);
  return res.body as {
    id: string;
    status: string;
    candidates: Array<{
      candidateId: string;
      name: string;
      match: { status: string; foodId: string | null };
    }>;
  };
}

async function getReport(
  client: ApiClient,
  period: Period,
  anchorDate: string,
  headers: Record<string, string> = {},
): Promise<ReportBody> {
  let http = client.get("/api/reports").query({ period, anchor: anchorDate });
  for (const [name, value] of Object.entries(headers)) {
    http = http.set(name, value);
  }
  const res = await http.expect(200).expect("Content-Type", /json/);
  return res.body as ReportBody;
}

function expectWeekMetrics(metrics: Metrics) {
  expect(metrics).toEqual({
    mealCount: 4,
    mealCountByType: { breakfast: 1, lunch: 2, dinner: 1, snack: 0 },
    recordedDays: 2,
    completeDays: 1,
    partialDays: 1,
    itemCount: 5,
    itemsWithKnownEnergy: 4,
    itemsWithUnknownEnergy: 1,
    nutritionCoveragePct: 80,
    // 米饭150g 174 + 米饭100g 116 + 鸡胸肉100g 133 + 苹果200g 104 = 527
    energyKcalKnown: 527,
    proteinGKnown: 31.7,
    carbsGKnown: 92.35,
    fatGKnown: 3.65,
    vegetableDays: 0,
    photoMealCount: 1,
    manualMealCount: 3,
    // 2026-12-07 三次运动：快走 30 + 步行 20 + 骑行 40 = 90 分钟，运动 1 天
    // 估算消耗：快走 30 中等 129 + 步行 20 低强度 56 + 骑行 40 中等 272 = 457 kcal
    activitySessions: 3,
    activityMinutes: 90,
    activityDays: 1,
    activityEnergyKcalKnown: 457,
  });
}

const expectWeekActivity = {
  activitySessions: 3,
  activityMinutes: 90,
  activityDays: 1,
  activityEnergyKcalKnown: 457,
} satisfies ActivityStats;

const expectWeekDiet = {
  mealCount: 4,
  mealCountByType: { breakfast: 1, lunch: 2, dinner: 1, snack: 0 },
  recordedDays: 2,
  completeDays: 1,
  partialDays: 1,
  itemCount: 5,
  itemsWithKnownEnergy: 4,
  itemsWithUnknownEnergy: 1,
  nutritionCoveragePct: 80,
  energyKcalKnown: 527,
  proteinGKnown: 31.7,
  carbsGKnown: 92.35,
  fatGKnown: 3.65,
  vegetableDays: 0,
  photoMealCount: 1,
  manualMealCount: 3,
} satisfies DietStats;

describe("周/月/年营养报告 HTTP 接口（真实聚合 + 固定报告 Agent）", () => {
  let alice: ApiClient;
  let bob: ApiClient;

  beforeAll(async () => {
    const foods = await fetchFoods();
    alice = await newSession();
    bob = await newSession();

    const session = await alice.get("/api/session").expect(200);
    expect(session.body.user.timeZone).toBe("Asia/Shanghai");

    // ---- Alice：区间内餐食（全部手动 + 一餐拍照确认） ----
    // 2026-11-30 属于 2026 年，但不属于 12 月，也不属于 12-07 开始的那一周。
    await addMeal(alice, {
      mealType: "breakfast",
      eatenAt: "2026-11-30T08:00:00+08:00",
      items: [foodItem(foods, "米饭", 100)],
    });
    // 2026-12-03 属于 12 月，但不属于 12-07 开始的那一周。
    await addMeal(alice, {
      mealType: "lunch",
      eatenAt: "2026-12-03T12:00:00+08:00",
      items: [foodItem(foods, "米饭", 100)],
    });
    // 2026-12-07（周一）：早午晚齐全的一天。
    await addMeal(alice, {
      mealType: "breakfast",
      eatenAt: "2026-12-07T08:00:00+08:00",
      items: [foodItem(foods, "苹果", 200)],
    });
    await addMeal(alice, {
      mealType: "lunch",
      eatenAt: "2026-12-07T12:00:00+08:00",
      items: [foodItem(foods, "鸡胸肉", 100)],
    });
    await addMeal(alice, {
      mealType: "dinner",
      eatenAt: "2026-12-07T18:30:00+08:00",
      items: [foodItem(foods, "米饭", 100)],
    });

    // 2026-12-10 午餐由草稿确认：米饭 150g（匹配食物库）+ 自定义“神秘汤”仅文字份量。
    const draft = await uploadDraft(alice, "report-photo-meal.png");
    const riceCandidate = draft.candidates.find(
      (candidate) => candidate.name === "米饭",
    );
    expect(riceCandidate).toBeTruthy();
    expect(riceCandidate!.match.status).toBe("matched");

    const confirmed = await alice
      .post(`/api/meal-drafts/${draft.id}/confirm`)
      .send({
        mealType: "lunch",
        eatenAt: "2026-12-10T12:15:00+08:00",
        items: [
          {
            candidateId: riceCandidate!.candidateId,
            foodId: riceCandidate!.match.foodId,
            name: "米饭",
            portionGrams: 150,
          },
          {
            name: "神秘汤",
            portionNote: "一碗",
          },
        ],
      })
      .expect(201);
    expect(Array.isArray(confirmed.body.items)).toBe(true);
    expect(confirmed.body.items).toHaveLength(2);
    // 新写入的自定义食物由文本 Agent 估算（Fake 默认按 100g：150 kcal 等）。
    const confirmedSoup = confirmed.body.items.find(
      (item: { foodName: string }) => item.foodName === "神秘汤",
    );
    expect(confirmedSoup).toMatchObject({
      nutritionSource: "text_agent",
      energyKcal: 150,
      proteinG: 8,
      carbsG: 15,
      fatG: 6,
    });
    // 为了继续覆盖“历史遗留的未知营养缺口”，把这条已确认的明细改成旧版
    // 的 NULL 快照（数据库 CHECK 约束允许 nutrition_source 与四项营养全空）。
    await withDb(async (db) => {
      await db.query(
        `UPDATE diet.meal_items
            SET nutrition_source = NULL,
                energy_kcal = NULL,
                protein_g = NULL,
                carbs_g = NULL,
                fat_g = NULL
          WHERE meal_id = $1 AND food_name = '神秘汤'`,
        [confirmed.body.id],
      );
    });

    // ---- Alice：未确认草稿（不得计入报告） ----
    const unconfirmed = await uploadDraft(alice, "report-unconfirmed.png");
    expect(unconfirmed.status).toBe("ready");

    // ---- Alice：2026 年边界之外的餐食（不得计入 2026 年报） ----
    // 2025-12-31 23:59:59+08:00 在 2026-01-01 00:00:00+08:00 之前
    await addMeal(alice, {
      mealType: "lunch",
      eatenAt: "2025-12-31T23:59:59+08:00",
      items: [foodItem(foods, "米饭", 100)],
    });
    // 2027-01-01 00:00:00+08:00 正好等于 2026 年半开区间的右端点
    await addMeal(alice, {
      mealType: "breakfast",
      eatenAt: "2027-01-01T00:00:00+08:00",
      items: [foodItem(foods, "米饭", 100)],
    });

    // ---- Alice：本周运动（同一天三次，均无可靠热量估算） ----
    await addActivity(alice, {
      activityType: "brisk_walking",
      startedAt: "2026-12-07T07:00:00+08:00",
      durationMinutes: 30,
      intensity: "moderate",
    });
    await addActivity(alice, {
      activityType: "walking",
      startedAt: "2026-12-07T19:00:00+08:00",
      durationMinutes: 20,
      intensity: "light",
    });
    await addActivity(alice, {
      activityType: "cycling",
      startedAt: "2026-12-07T20:00:00+08:00",
      durationMinutes: 40,
      intensity: "moderate",
    });

    // ---- Bob：本周内的一餐和一次运动（均不得出现在 Alice 的报告里） ----
    await addMeal(bob, {
      mealType: "lunch",
      eatenAt: "2026-12-10T12:15:00+08:00",
      items: [foodItem(foods, "米饭", 200)],
    });
    await addActivity(bob, {
      activityType: "running",
      startedAt: "2026-12-10T18:00:00+08:00",
      durationMinutes: 60,
      intensity: "vigorous",
    });
  });

  it("week 报告：只统计本人本周已确认餐食，并保留未知营养缺口", async () => {
    const report = await getReport(alice, "week", anchor);

    expect(report.period).toBe("week");
    expect(report.range).toEqual({
      start: "2026-12-07",
      end: "2026-12-14",
      timeZone: "Asia/Shanghai",
    });
    expect(report.empty).toBe(false);
    expectWeekMetrics(report.metrics);
    expect(report.diet).toEqual(expectWeekDiet);
    expect(report.activity).toEqual(expectWeekActivity);
    expect(report.habits).toEqual({
      recordedDays: 2,
      completeDays: 1,
      vegetableDays: 0,
      nutritionCoveragePct: 80,
      activityDays: 1,
      evidence: {
        recordedDates: ["2026-12-07", "2026-12-10"],
        vegetableDates: [],
        activityDates: ["2026-12-07"],
      },
    });
  });

  it("daily：按本地日补齐整个区间，区分无记录、热量未知与已知热量", async () => {
    const week = await getReport(alice, "week", anchor);
    expect(week.daily.map((day) => day.date)).toEqual([
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-13",
    ]);
    // 12-07：苹果 200g(104) + 鸡胸肉 100g(133) + 米饭 100g(116) = 353；
    // 同日三次运动 30 + 20 + 40 = 90 分钟，估算消耗 129 + 56 + 272 = 457 kcal。
    expect(week.daily[0]).toEqual({
      date: "2026-12-07",
      mealCount: 3,
      itemCount: 3,
      itemsWithKnownEnergy: 3,
      itemsWithUnknownEnergy: 0,
      energyKcalKnown: 353,
      activitySessions: 3,
      activityMinutes: 90,
      activityEnergyKcalKnown: 457,
    });
    // 12-10：米饭 150g(174) 可计算 + 神秘汤历史 NULL 明细不可计算。
    expect(week.daily[3]).toEqual({
      date: "2026-12-10",
      mealCount: 1,
      itemCount: 2,
      itemsWithKnownEnergy: 1,
      itemsWithUnknownEnergy: 1,
      energyKcalKnown: 174,
      activitySessions: 0,
      activityMinutes: 0,
      activityEnergyKcalKnown: null,
    });
    // 无记录的一天：mealCount 为 0，热量保持 null（未知不等于 0）。
    expect(week.daily[1]).toEqual({
      date: "2026-12-08",
      mealCount: 0,
      itemCount: 0,
      itemsWithKnownEnergy: 0,
      itemsWithUnknownEnergy: 0,
      energyKcalKnown: null,
      activitySessions: 0,
      activityMinutes: 0,
      activityEnergyKcalKnown: null,
    });

    const month = await getReport(alice, "month", anchor);
    expect(month.daily).toHaveLength(31);
    expect(month.daily[0]!.date).toBe("2026-12-01");
    expect(month.daily[30]!.date).toBe("2026-12-31");
    expect(month.daily[2]).toEqual({
      date: "2026-12-03",
      mealCount: 1,
      itemCount: 1,
      itemsWithKnownEnergy: 1,
      itemsWithUnknownEnergy: 0,
      energyKcalKnown: 116,
      activitySessions: 0,
      activityMinutes: 0,
      activityEnergyKcalKnown: null,
    });
    // 每日合计与区间合计一致，且 11-30 的餐食不进入 12 月 daily。
    const dailyEnergy = month.daily.reduce(
      (sum, day) => sum + (day.energyKcalKnown ?? 0),
      0,
    );
    expect(dailyEnergy).toBe(month.metrics.energyKcalKnown);
    expect(month.metrics.energyKcalKnown).toBe(643);
    expect(
      month.daily.reduce((sum, day) => sum + day.activityMinutes, 0),
    ).toBe(month.activity.activityMinutes);
    expect(
      month.daily.reduce(
        (sum, day) => sum + (day.activityEnergyKcalKnown ?? 0),
        0,
      ),
    ).toBe(month.activity.activityEnergyKcalKnown);
    expect(month.daily.some((day) => day.date === "2026-11-30")).toBe(false);

    // 整个区间无记录时仍返回完整日期轴，所有天都是无记录且热量 null。
    const fresh = await newSession();
    const emptyWeek = await getReport(fresh, "week", anchor);
    expect(emptyWeek.empty).toBe(true);
    expect(emptyWeek.daily).toHaveLength(7);
    expect(
      emptyWeek.daily.every(
        (day) =>
          day.mealCount === 0 &&
          day.energyKcalKnown === null &&
          day.activityMinutes === 0 &&
          day.activityEnergyKcalKnown === null,
      ),
    ).toBe(true);
  });

  it("历史遗留的未知营养明细：读取时保持 NULL，报告中单独计入未知而不当作 0", async () => {
    const res = await alice
      .get("/api/meals")
      .query({ date: "2026-12-10" })
      .expect(200);
    const meals = res.body as Array<{
      items: Array<Record<string, unknown>>;
    }>;
    expect(meals).toHaveLength(1);
    expect(meals[0]!.items).toHaveLength(2);

    const soup = meals[0]!.items.find((item) => item.foodName === "神秘汤");
    expect(soup).toBeTruthy();
    expect(soup).toMatchObject({
      foodId: null,
      portionGrams: null,
      portionNote: "一碗",
      nutritionSource: null,
      energyKcal: null,
      proteinG: null,
      carbsG: null,
      fatG: null,
    });

    const rice = meals[0]!.items.find((item) => item.foodName === "米饭");
    expect(rice).toMatchObject({ portionGrams: 150, energyKcal: 174 });

    // 报告里未知那条只计入 unknown 数，覆盖率是 4/5，而不是把未知当 0 后仍算 100%。
    const report = await getReport(alice, "week", anchor);
    expect(report.metrics.itemsWithUnknownEnergy).toBe(1);
    expect(report.metrics.itemsWithKnownEnergy).toBe(4);
    expect(report.metrics.nutritionCoveragePct).toBe(80);
    expect(report.metrics.energyKcalKnown).toBe(527);
  });

  it("month 与 year 报告：同一聚合逻辑，按自然月和自然年汇总且不串入区间外餐食", async () => {
    const month = await getReport(alice, "month", anchor);
    expect(month.period).toBe("month");
    expect(month.range).toEqual({
      start: "2026-12-01",
      end: "2027-01-01",
      timeZone: "Asia/Shanghai",
    });
    expect(month.empty).toBe(false);
    expect(month.metrics).toEqual({
      mealCount: 5,
      mealCountByType: { breakfast: 1, lunch: 3, dinner: 1, snack: 0 },
      recordedDays: 3,
      completeDays: 1,
      partialDays: 2,
      itemCount: 6,
      itemsWithKnownEnergy: 5,
      itemsWithUnknownEnergy: 1,
      nutritionCoveragePct: 83.3,
      // 527 + 米饭100g(116) = 643
      energyKcalKnown: 643,
      proteinGKnown: 34.3,
      carbsGKnown: 118.25,
      fatGKnown: 3.95,
      vegetableDays: 0,
      photoMealCount: 1,
      manualMealCount: 4,
      activitySessions: 3,
      activityMinutes: 90,
      activityDays: 1,
      activityEnergyKcalKnown: 457,
    });
    expect(month.activity).toEqual(expectWeekActivity);
    expect(month.diet.mealCount).toBe(5);
    expect(month.habits).toEqual({
      recordedDays: 3,
      completeDays: 1,
      vegetableDays: 0,
      nutritionCoveragePct: 83.3,
      activityDays: 1,
      evidence: {
        recordedDates: ["2026-12-03", "2026-12-07", "2026-12-10"],
        vegetableDates: [],
        activityDates: ["2026-12-07"],
      },
    });

    const year = await getReport(alice, "year", anchor);
    expect(year.period).toBe("year");
    expect(year.range).toEqual({
      start: "2026-01-01",
      end: "2027-01-01",
      timeZone: "Asia/Shanghai",
    });
    expect(year.empty).toBe(false);
    expect(year.metrics).toEqual({
      mealCount: 6,
      mealCountByType: { breakfast: 2, lunch: 3, dinner: 1, snack: 0 },
      recordedDays: 4,
      completeDays: 1,
      partialDays: 3,
      itemCount: 7,
      itemsWithKnownEnergy: 6,
      itemsWithUnknownEnergy: 1,
      nutritionCoveragePct: 85.7,
      // 643 + 米饭100g(116) = 759
      energyKcalKnown: 759,
      proteinGKnown: 36.9,
      carbsGKnown: 144.15,
      fatGKnown: 4.25,
      vegetableDays: 0,
      photoMealCount: 1,
      manualMealCount: 5,
      activitySessions: 3,
      activityMinutes: 90,
      activityDays: 1,
      activityEnergyKcalKnown: 457,
    });
    expect(year.activity).toEqual(expectWeekActivity);
    expect(year.diet.mealCount).toBe(6);
    expect(year.habits).toEqual({
      recordedDays: 4,
      completeDays: 1,
      vegetableDays: 0,
      nutritionCoveragePct: 85.7,
      activityDays: 1,
      evidence: {
        recordedDates: [
          "2026-11-30",
          "2026-12-03",
          "2026-12-07",
          "2026-12-10",
        ],
        vegetableDates: [],
        activityDates: ["2026-12-07"],
      },
    });
  });

  it("week 采用用户时区的半开区间 [周一 00:00, 下周一 00:00)", async () => {
    const client = await newSession();
    const foods = await fetchFoods();
    // 用食物库条目聚焦时间边界，不依赖文本 Agent 对自定义食物的估值。
    const customMeal = (mealType: "breakfast" | "lunch" | "dinner", eatenAt: string) =>
      addMeal(client, {
        mealType,
        eatenAt,
        items: [foodItem(foods, "米饭", 100)],
      });

    // 上周日最后一秒 -> 不在本周
    await customMeal("breakfast", "2026-12-06T23:59:59+08:00");
    // 本周一 00:00 整 -> 在本周
    await customMeal("lunch", "2026-12-07T00:00:00+08:00");
    // 本周日最后一秒 -> 在本周
    await customMeal("dinner", "2026-12-13T23:59:59+08:00");
    // 下周一 00:00 整 -> 不在本周
    await customMeal("breakfast", "2026-12-14T00:00:00+08:00");

    // 运动使用同一套半开区间。
    await addActivity(client, {
      activityType: "walking",
      startedAt: "2026-12-06T23:59:59+08:00",
      durationMinutes: 10,
    });
    await addActivity(client, {
      activityType: "walking",
      startedAt: "2026-12-07T00:00:00+08:00",
      durationMinutes: 10,
    });
    await addActivity(client, {
      activityType: "brisk_walking",
      startedAt: "2026-12-13T23:59:59+08:00",
      durationMinutes: 20,
    });
    await addActivity(client, {
      activityType: "walking",
      startedAt: "2026-12-14T00:00:00+08:00",
      durationMinutes: 10,
    });

    const week = await getReport(client, "week", anchor);
    expect(week.range).toEqual({
      start: "2026-12-07",
      end: "2026-12-14",
      timeZone: "Asia/Shanghai",
    });
    expect(week.metrics.mealCount).toBe(2);
    expect(week.metrics.recordedDays).toBe(2);
    expect(week.metrics.completeDays).toBe(0);
    expect(week.metrics.partialDays).toBe(2);
    expect(week.metrics.itemCount).toBe(2);
    expect(week.metrics.itemsWithKnownEnergy).toBe(2);
    expect(week.metrics.itemsWithUnknownEnergy).toBe(0);
    // 两餐各 100g 米饭：116 × 2 = 232 kcal，蛋白 2.6 × 2 = 5.2g。
    expect(week.metrics.energyKcalKnown).toBe(232);
    expect(week.metrics.proteinGKnown).toBe(5.2);
    expect(week.metrics.carbsGKnown).toBe(51.8);
    expect(week.metrics.fatGKnown).toBe(0.6);
    expect(week.habits.evidence.recordedDates).toEqual([
      "2026-12-07",
      "2026-12-13",
    ]);

    // 本周内两次运动（10 + 20），边界外两次不计入。
    // 估算消耗：步行 10 分钟 35 + 快走 20 分钟 86 = 121 kcal。
    expect(week.metrics.activitySessions).toBe(2);
    expect(week.metrics.activityMinutes).toBe(30);
    expect(week.metrics.activityDays).toBe(2);
    expect(week.activity).toEqual({
      activitySessions: 2,
      activityMinutes: 30,
      activityDays: 2,
      activityEnergyKcalKnown: 121,
    });
    expect(
      week.daily.find((day) => day.date === "2026-12-07")
        ?.activityEnergyKcalKnown,
    ).toBe(35);
    expect(
      week.daily.find((day) => day.date === "2026-12-13")
        ?.activityEnergyKcalKnown,
    ).toBe(86);
    expect(week.habits.activityDays).toBe(2);
    expect(week.habits.evidence.activityDates).toEqual([
      "2026-12-07",
      "2026-12-13",
    ]);

    // 同样的四餐、四次运动都在 2026 年 12 月内。
    const month = await getReport(client, "month", anchor);
    expect(month.metrics.mealCount).toBe(4);
    expect(month.metrics.recordedDays).toBe(4);
    expect(month.metrics.activitySessions).toBe(4);
    expect(month.metrics.activityMinutes).toBe(50);
    expect(month.metrics.activityDays).toBe(4);
  });

  it("同一天两餐、三次运动：联合报告分别汇总，不因餐食与运动组合产生重复计数", async () => {
    const client = await newSession();
    const foods = await fetchFoods();
    const day = "2026-12-08";

    await addMeal(client, {
      mealType: "breakfast",
      eatenAt: `${day}T08:00:00+08:00`,
      items: [foodItem(foods, "米饭", 100)],
    });
    await addMeal(client, {
      mealType: "lunch",
      eatenAt: `${day}T12:00:00+08:00`,
      items: [foodItem(foods, "米饭", 100)],
    });
    await addActivity(client, {
      activityType: "brisk_walking",
      startedAt: `${day}T08:30:00+08:00`,
      durationMinutes: 30,
      intensity: "moderate",
    });
    await addActivity(client, {
      activityType: "walking",
      startedAt: `${day}T12:30:00+08:00`,
      durationMinutes: 20,
      intensity: "light",
    });
    await addActivity(client, {
      activityType: "cycling",
      startedAt: `${day}T18:00:00+08:00`,
      durationMinutes: 40,
      intensity: "moderate",
    });

    for (const period of ["week", "month"] as const) {
      const report = await getReport(client, period, anchor);

      expect(report.period).toBe(period);
      expect(report.empty).toBe(false);
      // 两次餐食就是 2，不是 2 × 3 = 6；三次运动就是 3，也不是 3 × 2 = 6。
      expect(report.metrics).toMatchObject({
        mealCount: 2,
        mealCountByType: { breakfast: 1, lunch: 1, dinner: 0, snack: 0 },
        recordedDays: 1,
        completeDays: 0,
        partialDays: 1,
        itemCount: 2,
        itemsWithKnownEnergy: 2,
        itemsWithUnknownEnergy: 0,
        nutritionCoveragePct: 100,
        energyKcalKnown: 232,
        activitySessions: 3,
        activityMinutes: 90,
        activityDays: 1,
        activityEnergyKcalKnown: 457,
      });
      expect(report.diet).toMatchObject({
        mealCount: 2,
        recordedDays: 1,
        itemCount: 2,
        nutritionCoveragePct: 100,
        energyKcalKnown: 232,
      });
      expect(report.activity).toEqual({
        activitySessions: 3,
        activityMinutes: 90,
        activityDays: 1,
        activityEnergyKcalKnown: 457,
      });
      expect(report.habits.activityDays).toBe(1);
      expect(report.habits.evidence.activityDates).toEqual([day]);

      expect(report.narrative.status).toBe("ok");
      expect(report.narrative.headline.trim().length).toBeGreaterThan(0);
      const referencedKeys = report.narrative.sections.flatMap(
        (section) => section.metricKeys,
      );
      expect(referencedKeys).toContain("mealCount");
      expect(referencedKeys).toContain("activitySessions");
      expect(referencedKeys).toContain("activityMinutes");
    }
  });

  it("只有饮食记录时：联合报告正常生成，运动统计为 0 且消耗保持 NULL", async () => {
    const client = await newSession();
    const foods = await fetchFoods();
    await addMeal(client, {
      mealType: "breakfast",
      eatenAt: "2026-12-09T08:00:00+08:00",
      items: [foodItem(foods, "米饭", 100)],
    });

    const report = await getReport(client, "week", anchor);
    expect(report.empty).toBe(false);
    expect(report.metrics).toMatchObject({
      mealCount: 1,
      recordedDays: 1,
      completeDays: 0,
      partialDays: 1,
      itemCount: 1,
      itemsWithKnownEnergy: 1,
      itemsWithUnknownEnergy: 0,
      energyKcalKnown: 116,
      activitySessions: 0,
      activityMinutes: 0,
      activityDays: 0,
      activityEnergyKcalKnown: null,
    });
    expect(report.diet.mealCount).toBe(1);
    expect(report.activity).toEqual({
      activitySessions: 0,
      activityMinutes: 0,
      activityDays: 0,
      activityEnergyKcalKnown: null,
    });
    expect(report.habits.recordedDays).toBe(1);
    expect(report.habits.activityDays).toBe(0);
    expect(report.habits.evidence.activityDates).toEqual([]);
    expect(report.narrative.status).toBe("ok");
    expect(report.narrative.headline.trim().length).toBeGreaterThan(0);
    expect(report.narrative.sections.length).toBeGreaterThan(0);
    const referencedKeys = report.narrative.sections.flatMap(
      (section) => section.metricKeys,
    );
    expect(referencedKeys).toContain("mealCount");
    expect(referencedKeys).not.toContain("activitySessions");

    // Even when the narrative Agent fails, diet + activity stats survive.
    const degraded = await getReport(client, "week", anchor, {
      "x-test-report": "fail",
    });
    expect(degraded.metrics).toEqual(report.metrics);
    expect(degraded.diet).toEqual(report.diet);
    expect(degraded.activity).toEqual(report.activity);
    expect(degraded.narrative.status).toBe("unavailable");
  });

  it("只有运动记录时：联合报告正常生成，饮食统计为 0 且按 MET 估算运动消耗", async () => {
    const client = await newSession();
    await addActivity(client, {
      activityType: "brisk_walking",
      startedAt: "2026-12-09T08:00:00+08:00",
      durationMinutes: 30,
      intensity: "moderate",
    });

    const report = await getReport(client, "week", anchor);
    expect(report.empty).toBe(false);
    expect(report.metrics).toMatchObject({
      mealCount: 0,
      recordedDays: 0,
      completeDays: 0,
      partialDays: 0,
      itemCount: 0,
      itemsWithKnownEnergy: 0,
      itemsWithUnknownEnergy: 0,
      nutritionCoveragePct: null,
      energyKcalKnown: null,
      proteinGKnown: null,
      carbsGKnown: null,
      fatGKnown: null,
      photoMealCount: 0,
      manualMealCount: 0,
      activitySessions: 1,
      activityMinutes: 30,
      activityDays: 1,
      // 快走 4.3 MET × 60kg × 0.5 小时 = 129 kcal
      activityEnergyKcalKnown: 129,
    });
    expect(report.diet.mealCount).toBe(0);
    expect(report.diet.nutritionCoveragePct).toBeNull();
    expect(report.activity).toEqual({
      activitySessions: 1,
      activityMinutes: 30,
      activityDays: 1,
      activityEnergyKcalKnown: 129,
    });
    expect(
      report.daily.find((day) => day.date === "2026-12-09"),
    ).toEqual({
      date: "2026-12-09",
      mealCount: 0,
      itemCount: 0,
      itemsWithKnownEnergy: 0,
      itemsWithUnknownEnergy: 0,
      energyKcalKnown: null,
      activitySessions: 1,
      activityMinutes: 30,
      activityEnergyKcalKnown: 129,
    });
    expect(report.habits).toEqual({
      recordedDays: 0,
      completeDays: 0,
      vegetableDays: 0,
      nutritionCoveragePct: null,
      activityDays: 1,
      evidence: {
        recordedDates: [],
        vegetableDates: [],
        activityDates: ["2026-12-09"],
      },
    });
    expect(report.narrative.status).toBe("ok");
    expect(report.narrative.headline.trim().length).toBeGreaterThan(0);
    expect(report.narrative.sections.length).toBeGreaterThan(0);
    const referencedKeys = report.narrative.sections.flatMap(
      (section) => section.metricKeys,
    );
    expect(referencedKeys).not.toContain("mealCount");
    expect(referencedKeys).toContain("activitySessions");
    expect(referencedKeys).toContain("activityMinutes");
    expect(referencedKeys).toContain("activityDays");

    const degraded = await getReport(client, "week", anchor, {
      "x-test-report": "fail",
    });
    expect(degraded.metrics).toEqual(report.metrics);
    expect(degraded.metrics.activityMinutes).toBe(30);
    expect(degraded.diet).toEqual(report.diet);
    expect(degraded.activity).toEqual(report.activity);
    expect(degraded.narrative.status).toBe("unavailable");
  });

  it("空时段返回空状态，即便报告 Agent 被设置为失败也不会变成不可用", async () => {
    const client = await newSession();
    const report = await getReport(client, "week", anchor, {
      "x-test-report": "fail",
    });

    expect(report.empty).toBe(true);
    expect(report.metrics).toEqual({
      mealCount: 0,
      mealCountByType: { breakfast: 0, lunch: 0, dinner: 0, snack: 0 },
      recordedDays: 0,
      completeDays: 0,
      partialDays: 0,
      itemCount: 0,
      itemsWithKnownEnergy: 0,
      itemsWithUnknownEnergy: 0,
      nutritionCoveragePct: null,
      energyKcalKnown: null,
      proteinGKnown: null,
      carbsGKnown: null,
      fatGKnown: null,
      vegetableDays: 0,
      photoMealCount: 0,
      manualMealCount: 0,
      activitySessions: 0,
      activityMinutes: 0,
      activityDays: 0,
      activityEnergyKcalKnown: null,
    });
    expect(report.diet).toMatchObject({
      mealCount: 0,
      recordedDays: 0,
      itemCount: 0,
      nutritionCoveragePct: null,
      energyKcalKnown: null,
    });
    expect(report.activity).toEqual({
      activitySessions: 0,
      activityMinutes: 0,
      activityDays: 0,
      activityEnergyKcalKnown: null,
    });
    expect(report.habits).toEqual({
      recordedDays: 0,
      completeDays: 0,
      vegetableDays: 0,
      nutritionCoveragePct: null,
      activityDays: 0,
      evidence: {
        recordedDates: [],
        vegetableDates: [],
        activityDates: [],
      },
    });
    expect(report.narrative.status).toBe("empty");
    expect(report.narrative.sections).toEqual([]);
    expect(Array.isArray(report.narrative.caveats)).toBe(true);
    expect(typeof report.narrative.disclaimer).toBe("string");
  });

  it("报告文字 Agent 失败时仍返回 200 和已算好的统计，仅将解读标记为不可用", async () => {
    const normal = await getReport(alice, "week", anchor);
    const degraded = await getReport(alice, "week", anchor, {
      "x-test-report": "fail",
    });

    expect(degraded.empty).toBe(false);
    expect(degraded.range).toEqual(normal.range);
    expect(degraded.metrics).toEqual(normal.metrics);
    expect(degraded.habits).toEqual(normal.habits);
    expect(degraded.diet).toEqual(normal.diet);
    expect(degraded.activity).toEqual(normal.activity);
    expectWeekMetrics(degraded.metrics);
    expect(degraded.activity).toEqual(expectWeekActivity);

    expect(degraded.narrative.status).toBe("unavailable");
    expect(degraded.narrative.sections).toEqual([]);
    expect(typeof degraded.narrative.headline).toBe("string");
    expect(degraded.narrative.caveats.length).toBeGreaterThan(0);
    for (const caveat of degraded.narrative.caveats) {
      expect(typeof caveat).toBe("string");
    }
    expect(typeof degraded.narrative.disclaimer).toBe("string");
  });

  it("自然语言解读只校验约定字段：结构、类型和指标键引用，不绑定具体措辞", async () => {
    const report = await getReport(alice, "week", anchor);
    const { narrative, metrics } = report;

    expect(narrative).toBeTypeOf("object");
    expect(narrative.status).toBe("ok");
    expect(typeof narrative.headline).toBe("string");
    expect(narrative.headline.trim().length).toBeGreaterThan(0);

    expect(Array.isArray(narrative.sections)).toBe(true);
    expect(narrative.sections.length).toBeGreaterThan(0);
    // The Agent received both groups and referenced diet + activity metrics.
    const referencedKeys = narrative.sections.flatMap(
      (section) => section.metricKeys,
    );
    expect(referencedKeys).toContain("mealCount");
    expect(referencedKeys).toContain("activitySessions");
    expect(referencedKeys).toContain("activityMinutes");
    const metricKeys = new Set(Object.keys(metrics));
    for (const section of narrative.sections) {
      expect(typeof section.key).toBe("string");
      expect(section.key.trim().length).toBeGreaterThan(0);
      expect(typeof section.text).toBe("string");
      expect(section.text.trim().length).toBeGreaterThan(0);
      expect(Array.isArray(section.metricKeys)).toBe(true);
      expect(section.metricKeys.length).toBeGreaterThan(0);
      // Agent 只能引用后端算出的指标键，不能自造指标。
      for (const key of section.metricKeys) {
        expect(metricKeys.has(key), `unknown metric key: ${key}`).toBe(true);
      }
    }

    expect(Array.isArray(narrative.caveats)).toBe(true);
    for (const caveat of narrative.caveats) {
      expect(typeof caveat).toBe("string");
    }
    expect(typeof narrative.disclaimer).toBe("string");
    expect(narrative.disclaimer.trim().length).toBeGreaterThan(0);
  });

  it("报告接口要求会话且拒绝不合法的 period", async () => {
    await request(base)
      .get("/api/reports")
      .query({ period: "week", anchor })
      .expect(401);

    const client = await newSession();
    await client
      .get("/api/reports")
      .query({ period: "decade", anchor })
      .expect(422);
  });
});
