import { expect, test } from "@playwright/test";

const baseUrl = process.env.E2E_BASE_URL ?? "http://localhost:5174/";
const pageUrl = (path: string) => new URL(path, baseUrl).href;

test("记录快走 30 分钟，保存并刷新后当天仍能看到", async ({ page }) => {
  const sideNav = page.getByRole("navigation", { name: "侧边导航" });

  // 首页只有今日摘要、最近一餐和快捷入口；完整报告在独立的报告页。
  await page.goto(baseUrl);
  await expect(page.locator(".home-page .stats-grid")).toBeVisible();
  await expect(page.locator(".report-panel")).toHaveCount(0);
  await expect(page.locator("#activity-form")).toHaveCount(0);

  await page.locator(".quick-card").filter({ hasText: "报告" }).click();
  await expect(page).toHaveURL(
    /\/reports\?period=week&anchor=\d{4}-\d{2}-\d{2}$/,
  );

  // 新匿名会话没有任何记录：联合报告给出空时段提示。
  const report = page.locator(".report-panel");
  await expect(report).toContainText("这个时段还没有饮食或运动记录");

  // 进入运动记录页，新增运动使用抽屉表单。
  await sideNav.getByRole("link", { name: /运动记录/ }).click();
  await expect(page).toHaveURL(/\/activities$/);
  await page.getByRole("button", { name: "+ 记运动" }).click();

  const dialog = page.getByRole("dialog", { name: /记运动/ });
  await expect(dialog).toBeVisible();
  const form = dialog.locator("#activity-form");
  await expect(form).toBeVisible();

  await form.getByLabel("运动项目").selectOption("brisk_walking");
  await form.getByLabel("运动时长（分钟）").fill("30");

  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/activities" &&
      response.request().method() === "POST",
  );
  await form.getByRole("button", { name: "保存运动" }).click();
  expect((await saved).status()).toBe(201);

  // 抽屉保存后关闭，当天概览首卡优先展示运动总分钟数；没有热量数据也能记运动。
  await expect(dialog).toBeHidden();
  await expect(page.locator(".toast")).toContainText("这次运动已保存");
  const overview = page.locator(".stat-card--activity");
  await expect(overview.locator(".stat-value")).toContainText("30");
  await expect(overview).toContainText("分钟");
  await expect(overview).toContainText("1 次运动");

  // 保存后当天运动列表立即出现这条记录，热量保持未知。
  const activityCard = page
    .locator("article.activity-card")
    .filter({ hasText: "快走" });
  await expect(activityCard).toHaveCount(1);
  await expect(activityCard.locator(".activity-duration")).toHaveText(
    "30 分钟",
  );
  await expect(
    activityCard.getByText("消耗未知", { exact: true }),
  ).toBeVisible();

  // 只有运动、没有饮食时，联合报告仍分别给出运动统计和“暂无饮食记录”。
  await sideNav.getByRole("link", { name: /报告/ }).click();
  await expect(page).toHaveURL(/\/reports$/);
  await expect(report.locator(".report-stat--activity")).toContainText("1 次");
  await expect(report.locator(".report-stat--activity")).toContainText(
    "30 分钟",
  );
  await expect(report).toContainText("暂无饮食记录");

  // 刷新报告页（同一匿名会话 cookie），报告和查询参数保持不变。
  await page.reload();
  await expect(report.locator(".report-stat--activity")).toContainText(
    "30 分钟",
  );

  // 回到运动记录页，记录仍在当天列表和概览里。
  await sideNav.getByRole("link", { name: /运动记录/ }).click();
  await expect(page).toHaveURL(/\/activities$/);
  const reloadedCard = page
    .locator("article.activity-card")
    .filter({ hasText: "快走" });
  await expect(reloadedCard).toHaveCount(1);
  await expect(reloadedCard.locator(".activity-duration")).toHaveText(
    "30 分钟",
  );
  await expect(page.locator(".stat-card--activity .stat-value")).toContainText(
    "30",
  );

  // 选中的日期在 URL 查询参数里，刷新和直接访问后仍保留。
  const dateInput = page.locator(".activities-page .date-input");
  const selectedDate = await dateInput.inputValue();
  expect(selectedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await page.goto(pageUrl(`activities?date=${selectedDate}`));
  await expect(dateInput).toHaveValue(selectedDate);
  await expect(
    page.locator("article.activity-card").filter({ hasText: "快走" }),
  ).toHaveCount(1);
  await expect(page.locator(".report-stat--activity")).toHaveCount(0);
});
