import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';

const baseUrl = process.env.E2E_BASE_URL ?? 'http://localhost:5174/';

test('首页 → 记一餐 → 保存 → 返回所选日期列表 → 刷新后仍能看到这顿饭', async ({ page }) => {
  const foodName = '测试米饭-' + randomUUID().slice(0, 8);
  await page.goto(baseUrl);
  await expect(page.locator('.home-page .stats-grid')).toBeVisible();

  // 首页只保留今日摘要、今日餐饮和快捷入口；点快捷入口「记一餐」进入独立录入页。
  await page.locator('.quick-card').filter({ hasText: '记一餐' }).click();
  await expect(page).toHaveURL(/\/meals\/new\?date=\d{4}-\d{2}-\d{2}$/);
  const entryDate = new URL(page.url()).searchParams.get('date');
  expect(entryDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByLabel('录入日期')).toHaveValue(entryDate!);
  await expect(page.locator('#meal-form')).toBeVisible();

  await page.getByRole('combobox', { name: /^餐次/ }).selectOption('lunch');
  // The form initially offers a custom food, so no catalogue seed is required.
  await page.getByPlaceholder('例如：番茄炒蛋').fill(foodName);
  await page.getByRole('spinbutton', { name: /克数/ }).fill('120');

  const saved = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/meals' &&
    response.request().method() === 'POST'
  );
  await page.getByRole('button', { name: '保存这一餐' }).click();
  expect((await saved).status()).toBe(201);

  // 保存后回到这一天（today）的饮食记录列表，并显示新记录。
  await expect(page).toHaveURL(new RegExp(`/meals\\?date=${entryDate}$`));
  await expect(page.locator('.meals-page .date-input')).toHaveValue(entryDate!);
  await expect(page.locator('.toast')).toContainText('这一餐已保存');
  const recordedFood = page.getByText(foodName, { exact: true });
  await expect(recordedFood).toBeVisible();
  await expect(page.getByText(/^120\s*克$/)).toBeVisible();

  // 自定义食物不再显示“热量未知”：Fake 文本 Agent 命中“米饭”关键字，
  // 116 kcal/100g × 1.2 = 139.2 -> 卡片取整 139 千卡，蛋白 3.12g。
  const mealCard = page.locator('article.meal-card').filter({ hasText: foodName });
  await expect(mealCard).toHaveCount(1);
  await expect(mealCard.locator('.meal-energy')).toHaveText('139 千卡');
  const itemMeta = mealCard.locator('.meal-item-meta');
  await expect(itemMeta).toContainText('139 千卡');
  await expect(itemMeta).toContainText('蛋白 3.12g');
  await expect(mealCard.getByText('热量未知')).toHaveCount(0);

  // 刷新后 URL 的日期上下文和新记录都还在。
  await page.reload();
  await expect(page).toHaveURL(new RegExp(`/meals\\?date=${entryDate}$`));
  await expect(page.locator('.meals-page .date-input')).toHaveValue(entryDate!);
  await expect(recordedFood).toBeVisible();
  await expect(page.getByText(/^120\s*克$/)).toBeVisible();
  await expect(
    page.locator('article.meal-card').filter({ hasText: foodName }).locator('.meal-energy'),
  ).toHaveText('139 千卡');

  // 首页统计读取真实数据：文本 Agent 的估值已计入今日已知热量与蛋白质。
  await page.getByRole('navigation', { name: '侧边导航' })
    .getByRole('link', { name: /今日概览/ })
    .click();
  await expect(page).toHaveURL(baseUrl);
  await expect(page.locator('.home-page .stats-grid')).toBeVisible();
  const todayMeals = page.locator('.home-recent .today-meals-scroll');
  await expect(page.locator('.home-recent h2')).toHaveText('今日餐饮');
  await expect(todayMeals.locator('article.meal-card')).toContainText(foodName);
  await expect(page.locator('.home-recent-foot-count')).toContainText('今日共');
  await expect(page.locator('.home-recent-foot-note')).toContainText('可上下滚动查看');
  const energyCard = page.locator('.stat-card').filter({ hasText: '已知热量' });
  await expect(energyCard.locator('.stat-value')).toContainText('139');
  await expect(energyCard.locator('.stat-value')).toContainText('kcal');
  const proteinCard = page.locator('.stat-card').filter({ hasText: '蛋白质' });
  await expect(proteinCard.locator('.stat-value')).toContainText('3.1');
  await expect(proteinCard.locator('.stat-value')).toContainText('g');
  // 新数据都有估值，不再出现历史遗留的未知提示。
  await expect(page.locator('.unknown-note')).toHaveCount(0);
});
