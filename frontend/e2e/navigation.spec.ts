import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

const baseUrl = process.env.E2E_BASE_URL ?? "http://localhost:5174/";
const pageUrl = (path: string) => new URL(path, baseUrl).href;

test("查看指定日期后记一餐：录入日期沿用该日，保存返回该日列表，刷新和后退保留上下文", async ({
  page,
}) => {
  const day = "2026-12-18";
  const nextDay = "2026-12-19";
  const foodName = `上下文餐-${randomUUID().slice(0, 8)}`;

  // 直接访问列表页的指定日期（刷新/直达可用），桌面端显示侧边导航。
  await page.goto(pageUrl(`meals?date=${day}`));
  await expect(page.locator(".sidebar")).toBeVisible();
  await expect(page.locator(".bottom-nav")).toBeHidden();

  const sideNav = page.getByRole("navigation", { name: "侧边导航" });
  const mealsNav = sideNav.getByRole("link", { name: /饮食记录/ });
  await expect(mealsNav).toHaveClass(/active/);
  await expect(mealsNav).toHaveAttribute("aria-current", "page");

  await expect(page.locator(".meals-page .date-input")).toHaveValue(day);
  await expect(page.locator(".date-label")).toContainText("12月18日");
  await expect(page.locator(".empty-title")).toHaveText("这一天还没有记录");

  // 点击「记一餐」，录入日期默认是正在查看的 12 月 18 日。
  await page.getByRole("link", { name: "+ 记一餐" }).click();
  await expect(page).toHaveURL(new RegExp(`/meals/new\\?date=${day}$`));
  await expect(page.getByLabel("录入日期")).toHaveValue(day);
  await expect(page.locator(".meal-new-page .page-title")).toContainText(
    "12月18日",
  );
  // 子路由 /meals/new 仍让侧边栏「饮食记录」保持选中。
  await expect(mealsNav).toHaveClass(/active/);
  await expect(mealsNav).toHaveAttribute("aria-current", "page");

  await page.getByRole("combobox", { name: /^餐次/ }).selectOption("dinner");
  await page.getByPlaceholder("例如：番茄炒蛋").fill(foodName);
  await page.getByRole("spinbutton", { name: /克数/ }).fill("150");

  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/meals" &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "保存这一餐" }).click();
  expect((await saved).status()).toBe(201);

  // 保存后回到 12 月 18 日的列表，并显示刚保存的新记录。
  await expect(page).toHaveURL(new RegExp(`/meals\\?date=${day}$`));
  await expect(page.locator(".meals-page .date-input")).toHaveValue(day);
  await expect(page.locator(".toast")).toContainText("这一餐已保存");
  const mealCard = page
    .locator("article.meal-card")
    .filter({ hasText: foodName });
  await expect(mealCard).toHaveCount(1);
  await expect(mealCard.locator(".meal-item-portion")).toHaveText("150 克");

  // 切换到后一天：日期写入 URL 查询参数，列表变为空。
  await page.getByRole("button", { name: "后一天" }).click();
  await expect(page).toHaveURL(new RegExp(`/meals\\?date=${nextDay}$`));
  await expect(page.locator(".meals-page .date-input")).toHaveValue(nextDay);
  await expect(page.locator(".empty-title")).toHaveText("这一天还没有记录");

  // 浏览器后退回到 12 月 18 日，记录仍在。
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/meals\\?date=${day}$`));
  await expect(page.locator(".meals-page .date-input")).toHaveValue(day);
  await expect(mealCard).toHaveCount(1);

  // 刷新后日期上下文和记录仍可见。
  await page.reload();
  await expect(page).toHaveURL(new RegExp(`/meals\\?date=${day}$`));
  await expect(page.locator(".meals-page .date-input")).toHaveValue(day);
  await expect(mealCard).toHaveCount(1);

  // 前进回到后一天，URL 与日期选择器仍一致。
  await page.goForward();
  await expect(page).toHaveURL(new RegExp(`/meals\\?date=${nextDay}$`));
  await expect(page.locator(".meals-page .date-input")).toHaveValue(nextDay);
});

test("报告周期与基准日期保留在 URL 查询参数，刷新和后退后仍保留", async ({
  page,
}) => {
  await page.goto(pageUrl("reports?period=month&anchor=2026-12-18"));

  const activeTab = page.locator(".report-tab.active");
  const dateInput = page.locator(".reports-page .date-input");
  const report = page.locator(".report-panel");

  await expect(activeTab).toHaveText("本月");
  await expect(activeTab).toHaveAttribute("aria-pressed", "true");
  await expect(dateInput).toHaveValue("2026-12-18");
  await expect(report).toContainText("这个时段还没有饮食或运动记录");

  // 切换周期写入 URL，基准日期不变。
  await page.getByRole("button", { name: "本周" }).click();
  await expect(page).toHaveURL(/\/reports\?period=week&anchor=2026-12-18$/);
  await expect(activeTab).toHaveText("本周");
  await expect(report).toContainText("这个时段还没有饮食或运动记录");

  // 切换基准日期保留 period=week。
  await page.getByRole("button", { name: "后一天" }).click();
  await expect(page).toHaveURL(/\/reports\?period=week&anchor=2026-12-19$/);
  await expect(dateInput).toHaveValue("2026-12-19");
  await expect(activeTab).toHaveText("本周");

  // 后退两步依次恢复「周 / 12-18」和「月 / 12-18」。
  await page.goBack();
  await expect(page).toHaveURL(/\/reports\?period=week&anchor=2026-12-18$/);
  await expect(activeTab).toHaveText("本周");
  await expect(dateInput).toHaveValue("2026-12-18");

  await page.goBack();
  await expect(page).toHaveURL(/\/reports\?period=month&anchor=2026-12-18$/);
  await expect(activeTab).toHaveText("本月");
  await expect(dateInput).toHaveValue("2026-12-18");

  // 刷新后仍停留在「月报 / 12-18」。
  await page.reload();
  await expect(page).toHaveURL(/\/reports\?period=month&anchor=2026-12-18$/);
  await expect(activeTab).toHaveText("本月");
  await expect(dateInput).toHaveValue("2026-12-18");
  await expect(report).toContainText("这个时段还没有饮食或运动记录");

  // 不带查询参数直接访问报告页：默认本周 + 今天。
  await page.goto(pageUrl("reports"));
  await expect(page.locator(".report-tab.active")).toHaveText("本周");
  const today = await page.evaluate(() => {
    const now = new Date();
    const pad = (value: number) => String(value).padStart(2, "0");
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  });
  await expect(page.locator(".reports-page .date-input")).toHaveValue(today);
  await expect(page.locator(".report-panel")).toContainText(
    "这个时段还没有饮食或运动记录",
  );
});

test("手机宽度下底部五项导航可以切换五个页面并显示选中态", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseUrl);

  await expect(page.locator(".sidebar")).toBeHidden();
  await expect(page.locator(".mobile-topbar")).toBeVisible();
  const bottomNav = page.getByRole("navigation", { name: "底部导航" });
  await expect(bottomNav).toBeVisible();
  await expect(bottomNav.locator(".bottom-link")).toHaveCount(5);

  const sections = [
    {
      name: "首页",
      pattern: /\/$/,
      target: ".home-page .page-title",
      text: "今天",
    },
    {
      name: "饮食",
      pattern: /\/meals$/,
      target: ".meals-page .page-title",
      text: "按日期查看每一餐",
    },
    {
      name: "运动",
      pattern: /\/activities$/,
      target: ".activities-page .page-title",
      text: "按日期查看运动",
    },
    {
      name: "困扰",
      pattern: /\/concerns$/,
      target: ".concerns-hero",
      text: "把困扰写下来",
    },
    {
      name: "报告",
      pattern: /\/reports$/,
      target: ".reports-page .page-title",
      text: "周报与月报",
    },
  ];

  for (const section of sections) {
    const link = bottomNav.getByRole("link", {
      name: section.name,
      exact: true,
    });
    await link.click();
    await expect(page).toHaveURL(section.pattern);
    await expect(link).toHaveClass(/active/);
    await expect(link).toHaveAttribute("aria-current", "page");
    await expect(bottomNav.locator(".bottom-link.active")).toHaveCount(1);
    await expect(
      bottomNav.locator('.bottom-link[aria-current="page"]'),
    ).toHaveCount(1);
    await expect(page.locator(section.target)).toContainText(section.text);
  }

  // 刷新和直接访问手机端页面仍然正常，底部导航保持选中。
  await page.reload();
  const reportLink = bottomNav.getByRole("link", { name: "报告", exact: true });
  await expect(reportLink).toHaveClass(/active/);
  await expect(page.locator(".reports-page .page-title")).toContainText(
    "周报与月报",
  );

  // 进入子页面（记一餐）时底部「饮食」仍保持选中。
  await bottomNav.getByRole("link", { name: "饮食", exact: true }).click();
  await expect(page).toHaveURL(/\/meals$/);
  await page.getByRole("link", { name: "+ 记一餐" }).click();
  await expect(page).toHaveURL(/\/meals\/new\?date=\d{4}-\d{2}-\d{2}$/);
  const mealsLink = bottomNav.getByRole("link", { name: "饮食", exact: true });
  await expect(mealsLink).toHaveClass(/active/);
  await expect(mealsLink).toHaveAttribute("aria-current", "page");
  await expect(page.locator("#meal-form")).toBeVisible();
});
