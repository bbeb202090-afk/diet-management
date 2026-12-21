import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

// The photo flow talks to the standalone test backend on :3001 through the
// Vite proxy. That backend is started with `npm run start:test` (backend),
// which injects the fixed fake vision/report Agents into its own process.
const baseUrl = process.env.E2E_BASE_URL ?? "http://localhost:5174/";
const fixturePath = fileURLToPath(new URL("./fixtures/meal.png", import.meta.url));
const fixture = fs.readFileSync(fixturePath);

test("上传照片识别草稿，把米饭改成 120 克确认后刷新仍可见", async ({ page }) => {
  // The fake Agent turns `e2e-<id>` in the uploaded filename into a second
  // unmatched candidate called `小菜-e2e-<id>`, giving this run a unique dish.
  const marker = `e2e-${randomUUID().slice(0, 8)}`;
  const dishName = `小菜-${marker}`;
  const uploadName = `meal-${marker}.png`;

  // 首页快捷入口「拍照记餐」直达录入页的拍照识别标签。
  await page.goto(baseUrl);
  await expect(page.locator(".home-page .stats-grid")).toBeVisible();
  await page.locator(".quick-card").filter({ hasText: "拍照记餐" }).click();
  await expect(page).toHaveURL(/\/meals\/new\?date=\d{4}-\d{2}-\d{2}&mode=photo$/);
  const selectedDate = new URL(page.url()).searchParams.get("date");
  expect(selectedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await expect(page.locator(".mode-tab.active")).toHaveText("拍照识别");

  const photo = page.getByRole("region", { name: "拍照记餐" });
  await expect(photo).toBeVisible();

  await photo.getByLabel("照片餐别").selectOption("lunch");
  await photo.getByLabel("餐食照片").setInputFiles({
    name: uploadName,
    mimeType: "image/png",
    buffer: fixture,
  });

  // 1. Upload the fixed image and wait for the draft candidates.
  const uploadResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/meal-drafts" &&
      response.request().method() === "POST",
  );
  await photo.getByRole("button", { name: "识别照片" }).click();
  const uploaded = await uploadResponse;
  expect(uploaded.status()).toBe(201);

  const riceCandidate = photo
    .locator(".candidate-item")
    .filter({ hasText: "米饭" });
  await expect(riceCandidate).toBeVisible();
  await expect(
    riceCandidate.getByText("已匹配食物库：米饭", { exact: false }),
  ).toBeVisible();

  const dishCandidate = photo
    .locator(".candidate-item")
    .filter({ hasText: dishName });
  await expect(dishCandidate).toBeVisible();
  await expect(
    dishCandidate.getByText("未匹配到食物库", { exact: false }),
  ).toBeVisible();

  // Draft exists but is not a formal meal yet.
  await expect(
    page.locator("article.meal-card").filter({ hasText: dishName }),
  ).toHaveCount(0);

  // 2. Change the rice candidate from 150 g to 120 g.
  const riceGrams = photo.getByRole("spinbutton", {
    name: "候选 1 重量（克）",
  });
  await expect(riceGrams).toHaveValue("150");
  await riceGrams.fill("120");
  await expect(riceGrams).toHaveValue("120");

  // 3. Confirm the draft and wait for the real HTTP response.
  const confirmResponse = page.waitForResponse(
    (response) =>
      /^\/api\/meal-drafts\/[0-9a-f-]+\/confirm$/.test(
        new URL(response.url()).pathname,
      ) && response.request().method() === "POST",
  );
  await photo.getByRole("button", { name: "保存识别结果" }).click();
  const confirmed = await confirmResponse;
  expect(confirmed.status()).toBe(201);

  // 4. 保存后返回所选日期的饮食记录列表，其中包含这一餐（米饭 120 克）。
  await expect(page).toHaveURL(new RegExp(`/meals\\?date=${selectedDate}$`));
  const mealCard = page
    .locator("article.meal-card")
    .filter({ hasText: dishName });
  await expect(mealCard).toHaveCount(1);

  const savedRice = mealCard.locator(".meal-item").filter({ hasText: "米饭" });
  await expect(savedRice.locator(".meal-item-name")).toHaveText("米饭");
  await expect(savedRice.locator(".meal-item-portion")).toHaveText("120 克");
  // 116 kcal/100g * 1.2 = 139.2 -> 139 千卡, recomputed by the backend.
  await expect(savedRice.getByText("139 千卡")).toBeVisible();

  // 未匹配食物库的自定义明细由文本 Agent 估算：默认 150 kcal/100g × 0.8 = 120 千卡，
  // 蛋白 8 × 0.8 = 6.4g，不再保持“热量未知”。
  const savedDish = mealCard
    .locator(".meal-item")
    .filter({ hasText: dishName });
  await expect(savedDish.locator(".meal-item-portion")).toHaveText("80 克");
  await expect(savedDish.locator(".meal-item-meta")).toContainText("120 千卡");
  await expect(savedDish.locator(".meal-item-meta")).toContainText("蛋白 6.4g");
  await expect(savedDish.getByText("热量未知")).toHaveCount(0);
  // 整餐合计：139.2 + 120 = 259.2 -> 259 千卡。
  await expect(mealCard.locator(".meal-energy")).toHaveText("259 千卡");

  // 5. Reload: the confirmed meal persists in the selected day's list.
  await page.reload();
  const reloadedCard = page
    .locator("article.meal-card")
    .filter({ hasText: dishName });
  await expect(reloadedCard).toHaveCount(1);
  await expect(
    reloadedCard.getByText(dishName, { exact: true }),
  ).toBeVisible();
  const reloadedRice = reloadedCard
    .locator(".meal-item")
    .filter({ hasText: "米饭" });
  await expect(reloadedRice.locator(".meal-item-portion")).toHaveText("120 克");
  const reloadedDish = reloadedCard
    .locator(".meal-item")
    .filter({ hasText: dishName });
  await expect(reloadedDish.locator(".meal-item-meta")).toContainText("120 千卡");

  // 6. 从列表页再次进入拍照记餐：mode=photo 保留在 URL 中，刷新后拍照区域仍在。
  await page.getByRole("link", { name: "拍照记餐" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/meals/new\\?date=${selectedDate}&mode=photo$`),
  );
  await expect(page.getByRole("region", { name: "拍照记餐" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("region", { name: "拍照记餐" })).toBeVisible();
  await expect(page.locator(".mode-tab.active")).toHaveText("拍照识别");
});
