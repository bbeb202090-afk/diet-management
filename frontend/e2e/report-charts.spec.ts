import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";

const baseUrl = process.env.E2E_BASE_URL ?? "http://localhost:5174/";
const pageUrl = (path: string) => new URL(path, baseUrl).href;

// Same grid as DailyBarChart.vue: the x position of a day column is computed
// from the canvas box so a click/tap lands exactly inside that day's band.
const GRID_LEFT = 46;
const GRID_RIGHT = 12;

type Food = { id: string; name: string };
type CreatedMeal = {
  id: string;
  items: Array<{ id: string; foodName: string }>;
};

test.use({ timezoneId: "Asia/Shanghai", locale: "zh-CN" });

async function startSession(request: APIRequestContext): Promise<void> {
  const res = await request.post(pageUrl("api/session"), {
    data: { timeZone: "Asia/Shanghai" },
  });
  expect(res.ok(), await res.text()).toBe(true);
}

async function foodFinder(
  request: APIRequestContext,
): Promise<(name: string) => string> {
  const res = await request.get(pageUrl("api/foods"));
  expect(res.ok()).toBe(true);
  const foods = (await res.json()) as Food[];
  const byName = new Map(foods.map((food) => [food.name, food.id]));
  return (name: string): string => {
    const id = byName.get(name);
    if (!id) {
      throw new Error(`演示食物里找不到：${name}`);
    }
    return id;
  };
}

async function addMeal(
  request: APIRequestContext,
  payload: {
    mealType: "breakfast" | "lunch" | "dinner" | "snack";
    eatenAt: string;
    items: Array<Record<string, unknown>>;
  },
): Promise<CreatedMeal> {
  const res = await request.post(pageUrl("api/meals"), { data: payload });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()) as CreatedMeal;
}

async function addActivity(
  request: APIRequestContext,
  payload: {
    activityType: string;
    startedAt: string;
    durationMinutes: number;
    intensity?: "light" | "moderate" | "vigorous";
  },
): Promise<void> {
  const res = await request.post(pageUrl("api/activities"), { data: payload });
  expect(res.status(), await res.text()).toBe(201);
}

function chart(page: Page, kind: "diet" | "activity"): Locator {
  return page.locator(`.daily-chart[data-chart="${kind}"]`);
}

async function chartCanvasBox(chartEl: Locator) {
  const canvas = chartEl.locator("canvas");
  await expect(canvas).toBeVisible();
  await chartEl.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  if (!box) {
    throw new Error("图表画布还没有布局尺寸");
  }
  return box;
}

function dayPointX(box: { width: number }, index: number, total: number): number {
  return (
    GRID_LEFT +
    ((index + 0.5) * (box.width - GRID_LEFT - GRID_RIGHT)) / total
  );
}

async function clickDay(
  page: Page,
  chartEl: Locator,
  index: number,
  total: number,
): Promise<void> {
  const box = await chartCanvasBox(chartEl);
  // Give ECharts a tick to finish initialising/animating the freshly mounted
  // chart before converting the pixel position back to a day index.
  await page.waitForTimeout(450);
  await page.mouse.click(
    box.x + dayPointX(box, index, total),
    box.y + box.height - 70,
  );
}

async function tapDay(
  page: Page,
  chartEl: Locator,
  index: number,
  total: number,
): Promise<void> {
  const box = await chartCanvasBox(chartEl);
  await page.waitForTimeout(450);
  await page.touchscreen.tap(
    box.x + dayPointX(box, index, total),
    box.y + box.height - 62,
  );
}

/**
 * Mock weekly report that covers every completeness state the charts must tell
 * apart: complete, partial (known + unknown item), all-unknown, and no meals at
 * all for diet; estimated kcal, unknown energy (legacy activity type) and no
 * sessions for activity. Real API writes always produce known nutrition and a
 * known activity type, so these legacy-data states are only reachable through
 * a mocked payload here.
 */
function buildMockWeekReport() {
  const daily = [
    {
      date: "2026-12-07",
      mealCount: 1,
      itemCount: 1,
      itemsWithKnownEnergy: 1,
      itemsWithUnknownEnergy: 0,
      energyKcalKnown: 353,
      activitySessions: 3,
      activityMinutes: 90,
      activityEnergyKcalKnown: 457,
    },
    {
      date: "2026-12-08",
      mealCount: 0,
      itemCount: 0,
      itemsWithKnownEnergy: 0,
      itemsWithUnknownEnergy: 0,
      energyKcalKnown: null,
      activitySessions: 0,
      activityMinutes: 0,
      activityEnergyKcalKnown: null,
    },
    {
      date: "2026-12-09",
      mealCount: 1,
      itemCount: 2,
      itemsWithKnownEnergy: 1,
      itemsWithUnknownEnergy: 1,
      energyKcalKnown: 139,
      activitySessions: 1,
      activityMinutes: 35,
      activityEnergyKcalKnown: 238,
    },
    {
      date: "2026-12-10",
      mealCount: 1,
      itemCount: 2,
      itemsWithKnownEnergy: 0,
      itemsWithUnknownEnergy: 2,
      energyKcalKnown: null,
      activitySessions: 0,
      activityMinutes: 0,
      activityEnergyKcalKnown: null,
    },
    {
      date: "2026-12-11",
      mealCount: 2,
      itemCount: 2,
      itemsWithKnownEnergy: 2,
      itemsWithUnknownEnergy: 0,
      energyKcalKnown: 420,
      // Has sessions, but the activity type cannot be estimated: unknown, not 0.
      activitySessions: 2,
      activityMinutes: 45,
      activityEnergyKcalKnown: null,
    },
    {
      date: "2026-12-12",
      mealCount: 0,
      itemCount: 0,
      itemsWithKnownEnergy: 0,
      itemsWithUnknownEnergy: 0,
      energyKcalKnown: null,
      activitySessions: 0,
      activityMinutes: 0,
      activityEnergyKcalKnown: null,
    },
    {
      date: "2026-12-13",
      mealCount: 0,
      itemCount: 0,
      itemsWithKnownEnergy: 0,
      itemsWithUnknownEnergy: 0,
      energyKcalKnown: null,
      activitySessions: 0,
      activityMinutes: 0,
      activityEnergyKcalKnown: null,
    },
  ];

  return {
    period: "week",
    range: {
      start: "2026-12-07",
      end: "2026-12-14",
      timeZone: "Asia/Shanghai",
    },
    empty: false,
    diet: {
      mealCount: 5,
      mealCountByType: { breakfast: 1, lunch: 2, dinner: 2, snack: 0 },
      recordedDays: 4,
      completeDays: 2,
      partialDays: 1,
      itemCount: 7,
      itemsWithKnownEnergy: 4,
      itemsWithUnknownEnergy: 3,
      nutritionCoveragePct: 57.14,
      energyKcalKnown: 912,
      proteinGKnown: 40,
      carbsGKnown: 90,
      fatGKnown: 25,
      vegetableDays: 2,
      photoMealCount: 0,
      manualMealCount: 5,
    },
    activity: {
      activitySessions: 6,
      activityMinutes: 170,
      activityDays: 3,
      // 12-07 457 + 12-09 238; 12-11 的两条运动类型未知，不计入也不按 0 计。
      activityEnergyKcalKnown: 695,
    },
    habits: {
      recordedDays: 4,
      completeDays: 2,
      vegetableDays: 2,
      nutritionCoveragePct: 57.14,
      activityDays: 3,
      evidence: {
        recordedDates: ["2026-12-07", "2026-12-09", "2026-12-10", "2026-12-11"],
        vegetableDates: ["2026-12-07", "2026-12-11"],
        activityDates: ["2026-12-07", "2026-12-09", "2026-12-11"],
      },
    },
    daily,
    narrative: {
      status: "ok",
      headline: "测试报告解读",
      sections: [],
      caveats: [],
      disclaimer: "统计基于已确认的记录，仅供日常参考，不替代医疗建议。",
    },
  };
}

test("真实报告数据：周/月两根日期对齐的柱状图可点选某天查看完整度并跳转到当天记录", async ({ page }) => {
  const request = page.request;
  await startSession(request);
  const foodId = await foodFinder(request);

  // 12-08：午餐 米饭 150g(174) + 苹果 200g(104) = 278 kcal；骑行 40 分钟（未指定强度，
  // 6.8 MET × 60kg × 40/60h = 272 kcal）。
  await addMeal(request, {
    mealType: "lunch",
    eatenAt: "2026-12-08T12:10:00+08:00",
    items: [
      { foodId: foodId("米饭"), portionGrams: 150 },
      { foodId: foodId("苹果"), portionGrams: 200 },
    ],
  });
  await addActivity(request, {
    activityType: "cycling",
    startedAt: "2026-12-08T18:00:00+08:00",
    durationMinutes: 40,
  });

  // 12-09（锚点）：早餐 牛奶 250g(135) + 香蕉 120g(111.6)，午餐 米饭 200g(232)
  // + 鸡胸肉 100g(133) = 611.6 kcal、4 条明细全部可计算；步行 30 分钟（3.5 MET × 60kg × 0.5h = 105 kcal）。
  await addMeal(request, {
    mealType: "breakfast",
    eatenAt: "2026-12-09T08:10:00+08:00",
    items: [
      { name: "牛奶", portionGrams: 250 },
      { name: "香蕉", portionGrams: 120 },
    ],
  });
  await addMeal(request, {
    mealType: "lunch",
    eatenAt: "2026-12-09T12:20:00+08:00",
    items: [
      { foodId: foodId("米饭"), portionGrams: 200 },
      { foodId: foodId("鸡胸肉"), portionGrams: 100 },
    ],
  });
  await addActivity(request, {
    activityType: "walking",
    startedAt: "2026-12-09T19:00:00+08:00",
    durationMinutes: 30,
  });

  // 12-10：晚餐 番茄炒蛋 100g(85)；步行 20 分钟（3.5 MET × 60kg × 20/60h = 70 kcal）。
  await addMeal(request, {
    mealType: "dinner",
    eatenAt: "2026-12-10T18:40:00+08:00",
    items: [{ foodId: foodId("番茄炒蛋"), portionGrams: 100 }],
  });
  await addActivity(request, {
    activityType: "walking",
    startedAt: "2026-12-10T20:00:00+08:00",
    durationMinutes: 20,
  });

  await page.goto(pageUrl("reports?period=week&anchor=2026-12-09"));
  await expect(page.locator(".reports-page .page-title")).toContainText(
    "周报与月报",
  );
  await expect(page.locator(".report-tab.active")).toHaveText("本周");
  await expect(page.locator(".report-panel")).toContainText(
    "2026-12-07 至 2026-12-14",
  );

  // 两张图共用同一个日期轴与同一网格，所以画布横向对齐、尺寸一致。
  const diet = chart(page, "diet");
  const activity = chart(page, "activity");
  const dietBox = await chartCanvasBox(diet);
  const activityBox = await chartCanvasBox(activity);
  expect(activityBox.x).toBeCloseTo(dietBox.x, 0);
  expect(activityBox.width).toBeCloseTo(dietBox.width, 0);
  expect(activityBox.height).toBeCloseTo(dietBox.height, 0);
  expect(Math.round(dietBox.height)).toBe(240);

  const dietFooter = diet.locator(".daily-chart-footer");
  const dietTip = diet.locator(".chart-tip");
  const activityFooter = activity.locator(".daily-chart-footer");
  const activityTip = activity.locator(".chart-tip");

  // 运动图以消耗热量（kcal）展示，并标注 MET 估算口径。
  await expect(activity.locator(".daily-chart-heading h3")).toHaveText(
    "每日运动消耗热量",
  );
  await expect(activity.locator(".daily-chart-unit")).toHaveText("kcal");
  await expect(activity.locator(".daily-chart-legend")).toContainText("估算消耗");
  await expect(activity.locator(".daily-chart-legend")).toContainText("消耗未知");

  // 默认选中锚点 12-09：热量提示完整度，运动提示估算消耗、时长与次数。
  await expect(dietFooter).toContainText("12月9日 周三");
  await expect(dietFooter.locator(".daily-chart-badge")).toHaveText("完整");
  await expect(dietFooter).toContainText(
    "已知 611.6 kcal，4 条食物明细中 4 条可计算",
  );
  await expect(diet.locator(".daily-chart-link")).toHaveAttribute(
    "href",
    "/meals?date=2026-12-09",
  );

  await expect(activityFooter).toContainText("12月9日 周三");
  await expect(activityFooter.locator(".daily-chart-badge")).toHaveText(
    "已估算",
  );
  await expect(activityFooter).toContainText("消耗约 105 kcal");
  await expect(activityFooter).toContainText("运动 30 分钟 · 1 次运动");
  await expect(activityFooter).toContainText(
    "按 MET 与默认体重 60kg 估算，仅供参考",
  );
  await expect(activity.locator(".daily-chart-link")).toHaveAttribute(
    "href",
    "/activities?date=2026-12-09",
  );

  // 本周三次运动：骑行 40 分钟 272 + 步行 30 分钟 105 + 步行 20 分钟 70 = 447 kcal。
  const reportActivityStat = page.locator(".report-stat--activity");
  await expect(reportActivityStat).toContainText(
    "估算消耗：447 千卡（按 MET，仅供参考）",
  );

  // 点击饮食图 12-08（第 2 天）：详情条与提示框同步切换，链接指向当天饮食记录。
  await clickDay(page, diet, 1, 7);
  await expect(dietFooter).toContainText("12月8日 周二");
  await expect(dietFooter).toContainText(
    "已知 278 kcal，2 条食物明细中 2 条可计算",
  );
  await expect(dietTip).toBeVisible();
  await expect(dietTip).toContainText("12月8日 周二");
  await expect(dietTip).toContainText(
    "已知 278 kcal，2 条食物明细中 2 条可计算",
  );
  await expect(diet.locator(".daily-chart-link")).toHaveAttribute(
    "href",
    "/meals?date=2026-12-08",
  );

  await diet.locator(".daily-chart-link").click();
  await expect(page).toHaveURL(/\/meals\?date=2026-12-08$/);
  await expect(page.locator(".meals-page .date-input")).toHaveValue(
    "2026-12-08",
  );
  const mealCard = page.locator("article.meal-card");
  await expect(mealCard).toHaveCount(1);
  await expect(mealCard).toContainText("苹果");
  await expect(mealCard).toContainText("278");

  // 返回报告页：重新挂载后默认仍选中锚点 12-09。
  await page.goBack();
  await expect(page).toHaveURL(/\/reports\?period=week&anchor=2026-12-09$/);
  const activityAgain = chart(page, "activity");
  await expect(activityAgain.locator(".daily-chart-footer")).toContainText(
    "12月9日 周三",
  );

  // 点击运动图 12-10（第 4 天）：详情条、提示框与跳转链接都切到 12-10。
  await clickDay(page, activityAgain, 3, 7);
  const activityFooterAgain = activityAgain.locator(".daily-chart-footer");
  const activityTipAgain = activityAgain.locator(".chart-tip");
  await expect(activityFooterAgain).toContainText("12月10日 周四");
  await expect(activityFooterAgain).toContainText("消耗约 70 kcal");
  await expect(activityFooterAgain).toContainText("运动 20 分钟 · 1 次运动");
  await expect(activityTipAgain).toBeVisible();
  await expect(activityTipAgain).toContainText("消耗约 70 kcal");
  await expect(activityTipAgain).toContainText("运动 20 分钟 · 1 次运动");
  await expect(activityTipAgain).toContainText(
    "按 MET 与默认体重 60kg 估算，仅供参考",
  );
  await expect(activityAgain.locator(".daily-chart-link")).toHaveAttribute(
    "href",
    "/activities?date=2026-12-10",
  );

  await activityAgain.locator(".daily-chart-link").click();
  await expect(page).toHaveURL(/\/activities\?date=2026-12-10$/);
  await expect(page.locator(".activities-page .date-input")).toHaveValue(
    "2026-12-10",
  );
  const activityCard = page.locator("article.activity-card");
  await expect(activityCard).toHaveCount(1);
  await expect(activityCard.locator(".activity-duration")).toHaveText(
    "20 分钟",
  );

  // 回到报告页并切换「本月」：URL 保留基准日期，区间与 31 天日期轴随之更新。
  await page.goBack();
  await expect(page).toHaveURL(/\/reports\?period=week&anchor=2026-12-09$/);
  await expect(chart(page, "diet").locator("canvas")).toBeVisible();

  const monthResponse = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === "/api/reports" &&
      url.searchParams.get("period") === "month" &&
      response.status() === 200
    );
  });
  await page.locator(".report-tab").filter({ hasText: "本月" }).click();
  await monthResponse;
  await expect(page).toHaveURL(/\/reports\?period=month&anchor=2026-12-09$/);
  await expect(page.locator(".report-tab.active")).toHaveText("本月");
  await expect(page.locator(".reports-page .date-input")).toHaveValue(
    "2026-12-09",
  );
  await expect(page.locator(".report-panel")).toContainText(
    "2026-12-01 至 2027-01-01",
  );

  const monthDiet = chart(page, "diet");
  await expect(monthDiet.locator(".daily-chart-footer")).toContainText(
    "12月9日 周三",
  );
  await expect(monthDiet.locator(".daily-chart-footer")).toContainText(
    "已知 611.6 kcal，4 条食物明细中 4 条可计算",
  );

  // 月视图 31 天：点击第 10 天（12-10）仍能精确选中该日。
  await clickDay(page, monthDiet, 9, 31);
  const monthFooter = monthDiet.locator(".daily-chart-footer");
  const monthTip = monthDiet.locator(".chart-tip");
  await expect(monthFooter).toContainText("12月10日 周四");
  await expect(monthFooter).toContainText(
    "已知 85 kcal，1 条食物明细中 1 条可计算",
  );
  await expect(monthTip).toBeVisible();
  await expect(monthTip).toContainText("12月10日 周四");
  await expect(monthTip).toContainText(
    "已知 85 kcal，1 条食物明细中 1 条可计算",
  );
  await expect(monthDiet.locator(".daily-chart-link")).toHaveAttribute(
    "href",
    "/meals?date=2026-12-10",
  );
});

test("热量图区分完整、部分未知、热量未知与无记录，提示框和详情条都给出完整度", async ({
  page,
}) => {
  const mockReport = buildMockWeekReport();
  await page.route(/\/api\/reports(\?|$)/, async (route) => {
    await route.fulfill({ json: mockReport });
  });

  await page.goto(pageUrl("reports?period=week&anchor=2026-12-09"));
  await expect(page.locator(".report-tab.active")).toHaveText("本周");
  await expect(page.locator(".report-panel")).toContainText(
    "2026-12-07 至 2026-12-14",
  );

  const diet = chart(page, "diet");
  const dietFooter = diet.locator(".daily-chart-footer");
  const dietTip = diet.locator(".chart-tip");

  // 锚点 12-09：2 条明细中 1 条可计算，显示部分未知与未计入说明。
  await expect(dietFooter).toContainText("12月9日 周三");
  await expect(dietFooter.locator(".daily-chart-badge")).toHaveText("部分未知");
  await expect(dietFooter).toContainText(
    "已知 139 kcal，2 条食物明细中 1 条可计算",
  );
  await expect(dietFooter).toContainText(
    "另有 1 条食物明细热量未知，未计入合计",
  );

  await clickDay(page, diet, 2, 7);
  await expect(dietTip).toBeVisible();
  await expect(dietTip.locator(".chart-tip-body")).toHaveClass(
    /chart-tip-body--known/,
  );
  await expect(dietTip).toContainText("12月9日 周三");
  await expect(dietTip).toContainText(
    "已知 139 kcal，2 条食物明细中 1 条可计算",
  );
  await expect(dietTip.locator(".chart-tip-extra")).toHaveText(
    "另有 1 条食物明细热量未知，未计入合计",
  );

  // 12-10：有餐但两条明细都不可计算：显示热量未知，不按 0 kcal 画柱。
  await clickDay(page, diet, 3, 7);
  await expect(dietFooter).toContainText("12月10日 周四");
  await expect(dietFooter.locator(".daily-chart-badge")).toHaveText("热量未知");
  await expect(dietFooter).toContainText("2 条食物明细均不可计算，未按 0 计");
  await expect(dietFooter).not.toContainText("kcal");
  await expect(dietTip).toBeVisible();
  await expect(dietTip.locator(".chart-tip-body")).toHaveClass(
    /chart-tip-body--unknown/,
  );
  await expect(dietTip).toContainText("热量未知");
  await expect(dietTip).toContainText("2 条食物明细均不可计算，未按 0 计");
  await expect(dietTip).not.toContainText("kcal");

  // 12-08：没记餐，显示无记录，而不是热量未知。
  await clickDay(page, diet, 1, 7);
  await expect(dietFooter).toContainText("12月8日 周二");
  await expect(dietFooter.locator(".daily-chart-badge")).toHaveText("无记录");
  await expect(dietFooter).toContainText("这一天还没有饮食记录");
  await expect(dietFooter).not.toContainText("热量未知");
  await expect(dietTip).toBeVisible();
  await expect(dietTip.locator(".chart-tip-body")).toHaveClass(
    /chart-tip-body--empty/,
  );
  await expect(dietTip).toContainText("无记录");
  await expect(dietTip).toContainText("这一天还没有饮食记录");
  await expect(dietTip).not.toContainText("热量未知");

  // 12-07：1 条明细全部可计算，显示完整。
  await clickDay(page, diet, 0, 7);
  await expect(dietFooter).toContainText("12月7日 周一");
  await expect(dietFooter.locator(".daily-chart-badge")).toHaveText("完整");
  await expect(dietFooter).toContainText(
    "已知 353 kcal，1 条食物明细中 1 条可计算",
  );
  await expect(dietTip).toBeVisible();
  await expect(dietTip).toContainText("已知 353 kcal，1 条食物明细中 1 条可计算");

  // 运动图：同一天轴上区分已估算消耗、消耗未知与无记录。
  const activity = chart(page, "activity");
  const activityFooter = activity.locator(".daily-chart-footer");
  const activityTip = activity.locator(".chart-tip");
  await expect(activityFooter).toContainText("12月9日 周三");
  await expect(activityFooter.locator(".daily-chart-badge")).toHaveText(
    "已估算",
  );
  await expect(activityFooter).toContainText("消耗约 238 kcal");
  await expect(activityFooter).toContainText("运动 35 分钟 · 1 次运动");
  await expect(activityFooter).toContainText(
    "按 MET 与默认体重 60kg 估算，仅供参考",
  );

  // 12-08：没有运动记录，留空而不是 0 kcal。
  await clickDay(page, activity, 1, 7);
  await expect(activityFooter).toContainText("12月8日 周二");
  await expect(activityFooter.locator(".daily-chart-badge")).toHaveText(
    "无记录",
  );
  await expect(activityFooter).toContainText("这一天还没有运动记录");
  await expect(activityTip).toBeVisible();
  await expect(activityTip.locator(".chart-tip-body")).toHaveClass(
    /chart-tip-body--activity-empty/,
  );
  await expect(activityTip).toContainText("这一天还没有运动记录");

  // 12-07：三次运动估算消耗 457 kcal。
  await clickDay(page, activity, 0, 7);
  await expect(activityFooter).toContainText("12月7日 周一");
  await expect(activityFooter.locator(".daily-chart-badge")).toHaveText(
    "已估算",
  );
  await expect(activityFooter).toContainText("消耗约 457 kcal");
  await expect(activityFooter).toContainText("运动 90 分钟 · 3 次运动");
  await expect(activityTip).toBeVisible();
  await expect(activityTip.locator(".chart-tip-body")).toHaveClass(
    /chart-tip-body--activity/,
  );
  await expect(activityTip).toContainText("消耗约 457 kcal");
  await expect(activityTip).toContainText("运动 90 分钟 · 3 次运动");
  await expect(activityTip).toContainText(
    "按 MET 与默认体重 60kg 估算，仅供参考",
  );
  await expect(activity.locator(".daily-chart-link")).toHaveAttribute(
    "href",
    "/activities?date=2026-12-07",
  );

  // 12-11：有运动但消耗未知（无法按 MET 估算）：用“消耗未知”虚线框，不显示
  // kcal，也不当作 0 kcal 画出柱子。
  await clickDay(page, activity, 4, 7);
  await expect(activityFooter).toContainText("12月11日 周五");
  await expect(activityFooter.locator(".daily-chart-badge")).toHaveText(
    "消耗未知",
  );
  await expect(activityFooter).toContainText("消耗未知");
  await expect(activityFooter).toContainText(
    "运动 45 分钟 · 2 次运动（未估算消耗，未按 0 计）",
  );
  await expect(activityFooter).not.toContainText("kcal");
  await expect(activityTip).toBeVisible();
  await expect(activityTip.locator(".chart-tip-body")).toHaveClass(
    /chart-tip-body--activity-unknown/,
  );
  await expect(activityTip).toContainText("消耗未知");
  await expect(activityTip).toContainText(
    "运动 45 分钟 · 2 次运动（未估算消耗，未按 0 计）",
  );
  await expect(activityTip).not.toContainText("kcal");
});

test("整周没有任何记录时保留空态，并可从报告直接去记第一餐", async ({
  page,
}) => {
  await page.goto(pageUrl("reports?period=week&anchor=2026-12-09"));
  await expect(page.locator(".report-tab.active")).toHaveText("本周");

  const empty = page.locator(".report-panel .report-empty");
  await expect(empty).toBeVisible();
  await expect(empty).toContainText("这个时段还没有饮食或运动记录");
  await expect(page.locator(".daily-chart")).toHaveCount(0);
  await expect(page.locator(".report-stats")).toHaveCount(0);
  await expect(page.locator(".report-disclaimer")).toBeVisible();

  const cta = empty.getByRole("link", { name: "去记第一餐" });
  await expect(cta).toHaveAttribute("href", "/meals/new?date=2026-12-09");
  await cta.click();
  await expect(page).toHaveURL(/\/meals\/new\?date=2026-12-09$/);
  await expect(page.locator("#meal-form")).toBeVisible();
  await expect(page.getByLabel("录入日期")).toHaveValue("2026-12-09");
});

test("只有运动没有饮食时：活动图正常画柱，热量图给出独立的记第一餐入口", async ({ page }) => {
  const request = page.request;
  await startSession(request);
  await addActivity(request, {
    activityType: "walking",
    startedAt: "2026-12-09T07:30:00+08:00",
    durationMinutes: 30,
  });

  await page.goto(pageUrl("reports?period=week&anchor=2026-12-09"));

  const panel = page.locator(".report-panel");
  await expect(panel.locator(".report-empty")).toHaveCount(0);
  await expect(panel.locator(".report-stat--diet")).toContainText("暂无饮食记录");
  await expect(panel.locator(".report-stat--activity")).toContainText("1 次");
  await expect(panel.locator(".report-stat--activity")).toContainText("30 分钟");
  // 步行 30 分钟（未指定强度）：3.5 MET × 60kg × 0.5h = 105 kcal。
  await expect(panel.locator(".report-stat--activity")).toContainText(
    "估算消耗：105 千卡（按 MET，仅供参考）",
  );

  const diet = chart(page, "diet");
  const activity = chart(page, "activity");

  // 热量图整周无饮食：卡内给出“去记第一餐”，选中日详情仍区分无记录。
  const dietEmpty = diet.locator(".daily-chart-empty-cta");
  await expect(dietEmpty).toBeVisible();
  await expect(dietEmpty).toContainText("这个时段还没有饮食记录");
  await expect(dietEmpty.getByRole("link", { name: "去记第一餐" })).toHaveAttribute(
    "href",
    "/meals/new?date=2026-12-09",
  );
  const dietFooter = diet.locator(".daily-chart-footer");
  await expect(dietFooter).toContainText("12月9日 周三");
  await expect(dietFooter.locator(".daily-chart-badge")).toHaveText("无记录");
  await expect(dietFooter).toContainText("这一天还没有饮食记录");
  await expect(diet.locator(".daily-chart-link")).toHaveAttribute(
    "href",
    "/meals?date=2026-12-09",
  );

  // 消耗图有数据：不显示空态入口，详情条给出估算消耗、时长与次数。
  await expect(activity.locator(".daily-chart-empty-cta")).toHaveCount(0);
  const activityFooter = activity.locator(".daily-chart-footer");
  await expect(activityFooter).toContainText("12月9日 周三");
  await expect(activityFooter.locator(".daily-chart-badge")).toHaveText("已估算");
  await expect(activityFooter).toContainText("消耗约 105 kcal");
  await expect(activityFooter).toContainText("运动 30 分钟 · 1 次运动");
  await expect(activityFooter).toContainText(
    "按 MET 与默认体重 60kg 估算，仅供参考",
  );
  await expect(activity.locator(".daily-chart-link")).toHaveAttribute(
    "href",
    "/activities?date=2026-12-09",
  );
});

test("旧后端报告没有 daily 时：前端按日回退拉取并画出两张柱状图与估算消耗", async ({
  page,
}) => {
  const request = page.request;
  await startSession(request);
  const foodId = await foodFinder(request);

  // 12-09：午餐 米饭 100g(116)；快走 30 分钟中等强度 129 kcal。
  await addMeal(request, {
    mealType: "lunch",
    eatenAt: "2026-12-09T12:10:00+08:00",
    items: [{ foodId: foodId("米饭"), portionGrams: 100 }],
  });
  await addActivity(request, {
    activityType: "brisk_walking",
    startedAt: "2026-12-09T08:00:00+08:00",
    durationMinutes: 30,
    intensity: "moderate",
  });

  type MockedReport = {
    daily?: unknown;
    activity: { activityEnergyKcalKnown?: number | null };
  };
  type MockedActivity = Record<string, unknown>;
  let reportRequests = 0;
  const activityDates: string[] = [];

  await page.route(/\/api\/reports(\?|$)/, async (route) => {
    reportRequests += 1;
    const response = await route.fetch();
    const json = (await response.json()) as MockedReport;
    // 模拟旧后端：响应里没有 daily，运动消耗合计恒为 NULL。
    delete json.daily;
    json.activity.activityEnergyKcalKnown = null;
    await route.fulfill({ response, json });
  });

  // 模拟更旧的 /api/activities：即使有运动记录，estimatedEnergyKcal 也恒为 NULL，
  // 前端需要用同一套 MET 公式兜底算出 129 kcal。
  await page.route(/\/api\/activities(\?|$)/, async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    const url = new URL(route.request().url());
    activityDates.push(url.searchParams.get("date") ?? "");
    const response = await route.fetch();
    const json = (await response.json()) as MockedActivity[];
    await route.fulfill({
      response,
      json: json.map((activity) => ({
        ...activity,
        estimatedEnergyKcal: null,
        estimationMethod: null,
      })),
    });
  });

  await page.goto(pageUrl("reports?period=week&anchor=2026-12-09"));
  const panel = page.locator(".report-panel");
  await expect(panel.locator(".daily-charts-error")).toHaveCount(0);
  await expect(panel.locator(".report-empty")).toHaveCount(0);

  // 不再是两张卡各自的空态按钮，而是两张真正有数据的柱状图。
  const diet = chart(page, "diet");
  const activity = chart(page, "activity");
  await expect(diet.locator("canvas")).toBeVisible();
  await expect(activity.locator("canvas")).toBeVisible();
  await expect(diet.locator(".daily-chart-empty-cta")).toHaveCount(0);
  await expect(activity.locator(".daily-chart-empty-cta")).toHaveCount(0);

  const dietFooter = diet.locator(".daily-chart-footer");
  const activityFooter = activity.locator(".daily-chart-footer");
  await expect(dietFooter).toContainText("12月9日 周三");
  await expect(dietFooter.locator(".daily-chart-badge")).toHaveText("完整");
  await expect(dietFooter).toContainText(
    "已知 116 kcal，1 条食物明细中 1 条可计算",
  );
  await expect(activityFooter).toContainText("12月9日 周三");
  await expect(activityFooter.locator(".daily-chart-badge")).toHaveText(
    "已估算",
  );
  await expect(activityFooter).toContainText("消耗约 129 kcal");
  await expect(activityFooter).toContainText("运动 30 分钟 · 1 次运动");
  await expect(activityFooter).toContainText(
    "按 MET 与默认体重 60kg 估算，仅供参考",
  );

  const weekDates = [
    "2026-12-07",
    "2026-12-08",
    "2026-12-09",
    "2026-12-10",
    "2026-12-11",
    "2026-12-12",
    "2026-12-13",
  ];
  expect(reportRequests).toBe(1);
  expect(activityDates).toEqual(weekDates);

  // 切到「本月」：回退按 [range.start, range.end) 拉取 12-01 至 12-31，共 31 天，
  // 不会把右端点 2027-01-01 当成区间内的日期。
  await page.locator(".report-tab").filter({ hasText: "本月" }).click();
  await expect(page).toHaveURL(/\/reports\?period=month&anchor=2026-12-09$/);
  const monthActivity = chart(page, "activity");
  const monthActivityFooter = monthActivity.locator(".daily-chart-footer");
  await expect(monthActivityFooter).toContainText("12月9日 周三");
  await expect(monthActivityFooter).toContainText("消耗约 129 kcal");
  await expect(monthActivityFooter.locator(".daily-chart-badge")).toHaveText(
    "已估算",
  );
  expect(reportRequests).toBe(2);
  expect(activityDates).toHaveLength(7 + 31);
  expect(activityDates.slice(7)).toEqual(
    Array.from(
      { length: 31 },
      (_, index) => `2026-12-${String(index + 1).padStart(2, "0")}`,
    ),
  );
});

test("v7 旧后端 daily 缺少运动能量字段时：只为有运动的日期补算消耗", async ({
  page,
}) => {
  const request = page.request;
  await startSession(request);
  const foodId = await foodFinder(request);

  // 12-09：午餐 米饭 100g(116)；步行 30 分钟（未指定强度）105 kcal。
  await addMeal(request, {
    mealType: "lunch",
    eatenAt: "2026-12-09T12:10:00+08:00",
    items: [{ foodId: foodId("米饭"), portionGrams: 100 }],
  });
  await addActivity(request, {
    activityType: "walking",
    startedAt: "2026-12-09T19:00:00+08:00",
    durationMinutes: 30,
  });
  // 12-10：只有一餐，没有运动，不应触发运动接口补算。
  await addMeal(request, {
    mealType: "dinner",
    eatenAt: "2026-12-10T18:40:00+08:00",
    items: [{ foodId: foodId("番茄炒蛋"), portionGrams: 100 }],
  });

  let reportRequests = 0;
  const activityDates: string[] = [];

  await page.route(/\/api\/reports(\?|$)/, async (route) => {
    reportRequests += 1;
    const response = await route.fetch();
    const json = (await response.json()) as {
      daily?: Array<Record<string, unknown>>;
      activity: { activityEnergyKcalKnown?: number | null };
    };
    // 模拟 v7 后端：daily 已有，但每个点都还没有 activityEnergyKcalKnown。
    if (Array.isArray(json.daily)) {
      json.daily = json.daily.map((point) => {
        const copy = { ...point };
        delete copy.activityEnergyKcalKnown;
        return copy;
      });
    }
    json.activity.activityEnergyKcalKnown = null;
    await route.fulfill({ response, json });
  });

  await page.route(/\/api\/activities(\?|$)/, async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    const url = new URL(route.request().url());
    activityDates.push(url.searchParams.get("date") ?? "");
    const response = await route.fetch();
    const json = (await response.json()) as Array<Record<string, unknown>>;
    await route.fulfill({
      response,
      json: json.map((activity) => ({
        ...activity,
        estimatedEnergyKcal: null,
        estimationMethod: null,
      })),
    });
  });

  await page.goto(pageUrl("reports?period=week&anchor=2026-12-09"));
  await expect(page.locator(".report-panel .daily-charts-error")).toHaveCount(0);

  const diet = chart(page, "diet");
  const activity = chart(page, "activity");
  await expect(diet.locator(".daily-chart-footer")).toContainText(
    "已知 116 kcal，1 条食物明细中 1 条可计算",
  );
  const activityFooter = activity.locator(".daily-chart-footer");
  await expect(activityFooter).toContainText("12月9日 周三");
  await expect(activityFooter.locator(".daily-chart-badge")).toHaveText(
    "已估算",
  );
  await expect(activityFooter).toContainText("消耗约 105 kcal");
  await expect(activityFooter).toContainText("运动 30 分钟 · 1 次运动");

  // daily 本身已存在，所以报告只请求一次；运动接口只为 12-09 这一天补算。
  expect(reportRequests).toBe(1);
  expect(activityDates).toEqual(["2026-12-09"]);
});

test.describe("报告图表（手机 390×844）", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("手机点按某天显示详情和提示框，并可跳到当天饮食或运动记录", async ({ page }) => {
    const request = page.request;
    await startSession(request);
    const foodId = await foodFinder(request);

    // 12-09：米饭 150g(174) + 苹果 100g(52) = 226 kcal；骑行 35 分钟
    // （未指定强度：6.8 MET × 60kg × 35/60h = 238 kcal）。
    await addMeal(request, {
      mealType: "lunch",
      eatenAt: "2026-12-09T12:10:00+08:00",
      items: [
        { foodId: foodId("米饭"), portionGrams: 150 },
        { foodId: foodId("苹果"), portionGrams: 100 },
      ],
    });
    await addActivity(request, {
      activityType: "cycling",
      startedAt: "2026-12-09T18:30:00+08:00",
      durationMinutes: 35,
    });
    // 12-10：米饭 100g(116)。
    await addMeal(request, {
      mealType: "lunch",
      eatenAt: "2026-12-10T12:15:00+08:00",
      items: [{ foodId: foodId("米饭"), portionGrams: 100 }],
    });
    // 12-08：步行 20 分钟（未指定强度：3.5 MET × 60kg × 20/60h = 70 kcal）。
    await addActivity(request, {
      activityType: "walking",
      startedAt: "2026-12-08T19:00:00+08:00",
      durationMinutes: 20,
    });

    await page.goto(pageUrl("reports?period=week&anchor=2026-12-09"));
    await expect(page.locator(".sidebar")).toBeHidden();
    await expect(page.locator(".bottom-nav")).toBeVisible();

    const diet = chart(page, "diet");
    const activity = chart(page, "activity");
    const dietBox = await chartCanvasBox(diet);
    const activityBox = await chartCanvasBox(activity);
    expect(Math.round(dietBox.height)).toBe(216);
    expect(Math.round(activityBox.height)).toBe(216);
    expect(Math.round(dietBox.width)).toBeGreaterThan(280);
    expect(activityBox.x).toBeCloseTo(dietBox.x, 0);
    expect(activityBox.width).toBeCloseTo(dietBox.width, 0);

    await expect(diet.locator(".daily-chart-footer")).toContainText("12月9日 周三");
    await expect(diet.locator(".daily-chart-footer")).toContainText(
      "已知 226 kcal，2 条食物明细中 2 条可计算",
    );
    await expect(activity.locator(".daily-chart-footer")).toContainText(
      "消耗约 238 kcal",
    );
    await expect(activity.locator(".daily-chart-footer")).toContainText(
      "运动 35 分钟 · 1 次运动",
    );

    // 手机点按饮食图 12-10（第 4 天）：详情条、提示框和跳转链接都切到该日。
    await tapDay(page, diet, 3, 7);
    const dietFooter = diet.locator(".daily-chart-footer");
    const dietTip = diet.locator(".chart-tip");
    await expect(dietFooter).toContainText("12月10日 周四");
    await expect(dietFooter).toContainText(
      "已知 116 kcal，1 条食物明细中 1 条可计算",
    );
    await expect(dietTip).toBeVisible();
    await expect(dietTip).toContainText("12月10日 周四");
    await expect(dietTip).toContainText(
      "已知 116 kcal，1 条食物明细中 1 条可计算",
    );
    await expect(diet.locator(".daily-chart-link")).toHaveAttribute(
      "href",
      "/meals?date=2026-12-10",
    );

    await diet.locator(".daily-chart-link").tap();
    await expect(page).toHaveURL(/\/meals\?date=2026-12-10$/);
    await expect(page.locator(".meals-page .date-input")).toHaveValue(
      "2026-12-10",
    );
    await expect(
      page.locator("article.meal-card").filter({ hasText: "米饭" }),
    ).toHaveCount(1);

    // 返回报告页，点按运动图 12-08（第 2 天）并跳到当天运动记录。
    await page.goBack();
    await expect(page).toHaveURL(/\/reports\?period=week&anchor=2026-12-09$/);
    const activityAgain = chart(page, "activity");
    await tapDay(page, activityAgain, 1, 7);
    const activityFooter = activityAgain.locator(".daily-chart-footer");
    const activityTip = activityAgain.locator(".chart-tip");
    await expect(activityFooter).toContainText("12月8日 周二");
    await expect(activityFooter).toContainText("消耗约 70 kcal");
    await expect(activityFooter).toContainText("运动 20 分钟 · 1 次运动");
    await expect(activityTip).toBeVisible();
    await expect(activityTip).toContainText("消耗约 70 kcal");
    await expect(activityTip).toContainText("运动 20 分钟 · 1 次运动");
    await expect(activityAgain.locator(".daily-chart-link")).toHaveAttribute(
      "href",
      "/activities?date=2026-12-08",
    );

    await activityAgain.locator(".daily-chart-link").tap();
    await expect(page).toHaveURL(/\/activities\?date=2026-12-08$/);
    await expect(page.locator(".activities-page .date-input")).toHaveValue(
      "2026-12-08",
    );
    await expect(
      page.locator("article.activity-card").locator(".activity-duration"),
    ).toHaveText("20 分钟");
  });
});
