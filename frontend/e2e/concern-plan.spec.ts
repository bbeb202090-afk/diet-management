import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

// The concern + weekly-plan flow runs in the real browser against the Vite
// dev server on :5174, which proxies /api to the standalone test backend on
// :3001 (started with `npm run start:test`, injecting FakeTextAgent).
const baseUrl = process.env.E2E_BASE_URL ?? "http://localhost:5174/";
const pageUrl = (path: string) => new URL(path, baseUrl).href;

test("新建困扰 → 分析 → 生成计划 → 修改一项 → 采用 → 刷新查看", async ({
  page,
}) => {
  const marker = randomUUID().slice(0, 8);
  const concernTitle = `晚饭后总想吃零食-${marker}`;
  const concernDescription =
    "晚饭后坐在沙发上看剧时，经常想吃甜食或薯片，第二天又有点后悔。";
  const editedTitle = `午后舒展与休息-${marker}`;
  const editedDetails = "午饭后站立或舒展 5 分钟，再休息一会儿。";

  // 1. 打开「我的困扰」，新建一条困扰并进入详情页。
  await page.goto(pageUrl("concerns"));
  await expect(page.getByRole("heading", { name: "添加困扰" })).toBeVisible();

  await page.getByLabel("困扰标题").fill(concernTitle);
  await page.getByLabel("困扰描述").fill(concernDescription);

  const created = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/concerns" &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "添加困扰" }).click();
  expect((await created).status()).toBe(201);

  await expect(page).toHaveURL(/\/concerns\/[0-9a-f-]{36}$/);
  const concernId = new URL(page.url()).pathname.replace(
    /^\/concerns\//,
    "",
  );
  expect(concernId).toMatch(/^[0-9a-f-]{36}$/);

  await expect(
    page.getByRole("heading", { name: concernTitle, level: 2, exact: true }),
  ).toBeVisible();
  await expect(page.getByText(concernDescription, { exact: true })).toBeVisible();
  // 详情页提供明确的返回入口。
  await expect(page.getByRole("link", { name: "← 返回我的困扰" })).toBeVisible();

  // 2. 分析困扰：结果保存并展示可能的影响因素和可尝试的行动。
  const analyzeButton = page.getByRole("button", { name: "分析困扰" });
  await expect(analyzeButton).toBeVisible();

  const analyzed = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname ===
        `/api/concerns/${concernId}/analyze` &&
      response.request().method() === "POST",
  );
  await analyzeButton.click();
  expect((await analyzed).status()).toBe(201);

  const analysisResult = page.locator(".analysis-result");
  await expect(analysisResult).toBeVisible();
  await expect(analysisResult.locator(".analysis-summary")).toContainText(
    concernTitle,
  );
  await expect(analysisResult).toContainText("可能的影响因素");
  await expect(analysisResult).toContainText("可以尝试的行动");
  await expect(analysisResult).toContainText("日常节奏与压力");

  // 3. 分析后详情页出现「制定一周计划」入口，进入独立的计划页。
  const nextStep = page.locator(".concern-next-step");
  await expect(nextStep).toBeVisible();
  const planLink = nextStep.getByRole("link", { name: "制定一周计划" });
  await expect(planLink).toBeVisible();
  await planLink.click();
  await expect(page).toHaveURL(
    new RegExp(`/concerns/${concernId}/plan$`),
  );
  await expect(page.getByRole("link", { name: "← 返回困扰详情" })).toBeVisible();

  // 补充条件，摘要复选框默认不勾选。
  await expect(
    page.getByRole("heading", { name: "生成一周计划" }),
  ).toBeVisible();
  await page.getByLabel("可用时间", { exact: true }).fill("工作日晚上 20 分钟");
  await page.getByLabel("饮食偏好", { exact: true }).fill("少辣，多蔬菜");
  await page
    .getByLabel("活动限制", { exact: true })
    .fill("膝盖不适，避免跳跃");

  const includeSummary = page.getByLabel("纳入我近 7 天的饮食和运动摘要");
  await expect(includeSummary).toBeVisible();
  await expect(includeSummary).not.toBeChecked();

  const planned = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/concerns/${concernId}/plans` &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "制定一周计划" }).click();
  const planResponse = await planned;
  expect(planResponse.status()).toBe(201);
  const planBody = (await planResponse.json()) as {
    id: string;
    status: string;
    items: Array<{ id: string }>;
  };
  // The browser must not opt into the private 7-day summary by default.
  expect(planResponse.request().postDataJSON()).toMatchObject({
    availableTime: "工作日晚上 20 分钟",
    dietaryPreferences: "少辣，多蔬菜",
    activityLimitations: "膝盖不适，避免跳跃",
    includeRecentSummary: false,
  });
  expect(planBody.status).toBe("draft");
  expect(planBody.items).toHaveLength(3);

  const planCard = page.locator(".plan-card");
  await expect(planCard).toBeVisible();
  await expect(planCard.locator(".status-pill")).toHaveText("草稿");
  await expect(planCard.locator(".plan-item")).toHaveCount(3);
  await expect(planCard).toContainText("未纳入近 7 天摘要");
  await expect(planCard).toContainText("工作日晚上 20 分钟");
  // A generated draft never leaves the opt-in checkbox checked.
  await expect(includeSummary).not.toBeChecked();

  // 4. 修改第二项（运动安排）：类别、标题和说明都改掉并保存。
  const itemId = planBody.items[1]!.id;
  const secondItem = planCard.locator(".plan-item").nth(1);
  await secondItem.getByRole("button", { name: "修改" }).click();

  const categorySelect = secondItem.getByLabel("安排类别");
  await expect(categorySelect).toBeVisible();
  await categorySelect.selectOption("other");
  await secondItem.getByLabel("安排标题").fill(editedTitle);
  await secondItem.getByLabel("安排说明").fill(editedDetails);

  const patched = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname ===
        `/api/weekly-plans/${planBody.id}/items/${itemId}` &&
      response.request().method() === "PATCH",
  );
  await secondItem.getByRole("button", { name: "保存修改" }).click();
  const patchResponse = await patched;
  expect(patchResponse.status()).toBe(200);
  expect(patchResponse.request().postDataJSON()).toEqual({
    category: "other",
    title: editedTitle,
    details: editedDetails,
  });

  const savedItem = planCard.locator(".plan-item").nth(1);
  await expect(savedItem.locator(".plan-category")).toHaveText("其他");
  await expect(savedItem.locator(".plan-item-title")).toHaveText(editedTitle);
  await expect(savedItem.locator(".plan-item-details")).toHaveText(
    editedDetails,
  );
  await expect(savedItem.getByRole("button", { name: "修改" })).toBeVisible();
  await expect(planCard.locator(".status-pill")).toHaveText("草稿");

  // 5. 采用计划：保存后状态变为「已采用」，草稿操作按钮不再显示。
  const adopted = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname ===
        `/api/weekly-plans/${planBody.id}/adopt` &&
      response.request().method() === "POST",
  );
  await planCard.getByRole("button", { name: "采用计划" }).click();
  const adoptResponse = await adopted;
  expect(adoptResponse.status()).toBe(200);
  expect((await adoptResponse.json()).alreadyAdopted).toBe(false);

  await expect(planCard.locator(".status-pill")).toHaveText("已采用");
  await expect(planCard.getByRole("button", { name: "采用计划" })).toHaveCount(
    0,
  );
  await expect(planCard.getByRole("button", { name: "修改" })).toHaveCount(0);
  await expect(planCard.getByRole("button", { name: "删除" })).toHaveCount(0);
  await expect(planCard.locator(".plan-item-title").nth(1)).toHaveText(
    editedTitle,
  );
  const adoptedNote = planCard.locator(".adopted-note");
  await expect(adoptedNote).toBeVisible();
  await expect(adoptedNote).not.toContainText("已采用");

  // 6. 刷新后仍停留在同一个计划页，修改后的「已采用」计划还在。
  await page.reload();
  await expect(page).toHaveURL(new RegExp(`/concerns/${concernId}/plan$`));
  await expect(
    page.getByRole("heading", { name: concernTitle, level: 2, exact: true }),
  ).toBeVisible();

  const reloadedPlan = page.locator(".plan-card");
  await expect(reloadedPlan).toBeVisible();
  await expect(page.locator(".status-pill")).toHaveCount(1);
  await expect(reloadedPlan.locator(".status-pill")).toHaveText("已采用");
  await expect(reloadedPlan.locator(".plan-item")).toHaveCount(3);
  await expect(reloadedPlan.locator(".plan-category").nth(1)).toHaveText("其他");
  await expect(reloadedPlan.locator(".plan-item-title").nth(1)).toHaveText(
    editedTitle,
  );
  await expect(reloadedPlan.locator(".plan-item-details").nth(1)).toHaveText(
    editedDetails,
  );
  await expect(reloadedPlan.locator(".adopted-note")).toBeVisible();
  await expect(reloadedPlan.locator(".adopted-note")).not.toContainText(
    "已采用",
  );
  await expect(
    reloadedPlan.getByRole("button", { name: "采用计划" }),
  ).toHaveCount(0);
  await expect(reloadedPlan.getByRole("button", { name: "修改" })).toHaveCount(0);
  await expect(reloadedPlan.getByRole("button", { name: "删除" })).toHaveCount(0);
  await expect(includeSummary).not.toBeChecked();

  // 7. 返回困扰详情：分析结果仍在，入口变为「查看一周计划」。
  await page.getByRole("link", { name: "← 返回困扰详情" }).click();
  await expect(page).toHaveURL(new RegExp(`/concerns/${concernId}$`));
  await expect(page.locator(".analysis-result")).toBeVisible();
  await expect(page.locator(".analysis-result")).toContainText(
    "可能的影响因素",
  );
  await expect(
    page.locator(".concern-next-step").getByRole("link", {
      name: "查看一周计划",
    }),
  ).toBeVisible();
});
