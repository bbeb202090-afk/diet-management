import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';

const baseUrl = process.env.E2E_BASE_URL ?? 'http://localhost:5174/';

test('首页 → 记一餐 → 保存 → 返回所选日期列表 → 刷新后仍能看到这顿饭', async ({ page }) => {
  const foodName = '测试米饭-' + randomUUID().slice(0, 8);
  await page.goto(baseUrl);
  await expect(page.locator('.home-page .stats-grid')).toBeVisible();

  // 首页只保留今日摘要、最近一餐和快捷入口；点快捷入口「记一餐」进入独立录入页。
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

  // 刷新后 URL 的日期上下文和新记录都还在。
  await page.reload();
  await expect(page).toHaveURL(new RegExp(`/meals\\?date=${entryDate}$`));
  await expect(page.locator('.meals-page .date-input')).toHaveValue(entryDate!);
  await expect(recordedFood).toBeVisible();
  await expect(page.getByText(/^120\s*克$/)).toBeVisible();

  // 首页统计读取真实数据：这条自定义食物营养未知，热量和蛋白质显示「—」。
  await page.getByRole('navigation', { name: '侧边导航' })
    .getByRole('link', { name: /今日概览/ })
    .click();
  await expect(page).toHaveURL(baseUrl);
  await expect(page.locator('.home-page .stats-grid')).toBeVisible();
  const recentMeal = page.locator('.home-recent');
  await expect(recentMeal.locator('article.meal-card')).toContainText(foodName);
  await expect(
    page.locator('.stat-card').filter({ hasText: '已知热量' }).locator('.stat-value'),
  ).toHaveText('—');
  await expect(
    page.locator('.stat-card').filter({ hasText: '蛋白质' }).locator('.stat-value'),
  ).toHaveText('—');
  await expect(page.locator('.unknown-note')).toContainText('未计入热量汇总');
});
