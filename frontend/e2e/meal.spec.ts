import { test, expect } from '@playwright/test';

const baseUrl = process.env.E2E_BASE_URL ?? 'http://localhost:5174/';

test('手动记一餐：先校验再填 120 克并保存', async ({ page }) => {
  await page.goto(new URL('meals/new', baseUrl).href);
  await expect(page.locator('#meal-form')).toBeVisible();
  await page.getByLabel('餐次早餐午餐晚餐加餐').selectOption('breakfast');
  await page.getByRole('textbox', { name: '用餐时间' }).press('ArrowRight');
  await page.getByRole('textbox', { name: '用餐时间' }).press('ArrowRight');
  await page.getByRole('textbox', { name: '用餐时间' }).fill('');
  await page.getByRole('textbox', { name: '用餐时间' }).press('ArrowLeft');
  await page.getByLabel('食物自定义食物番茄炒蛋（85 千卡/100g）米饭（116').selectOption('06230515-ca98-45b8-a4eb-9dc008085ee6');
  await page.getByRole('button', { name: '保存这一餐' }).click();
  await page.getByRole('spinbutton', { name: '克数（可选）' }).click();
  await page.getByRole('spinbutton', { name: '克数（可选）' }).click();
  await page.getByRole('spinbutton', { name: '克数（可选）' }).click();
  await page.getByRole('spinbutton', { name: '克数（可选）' }).fill('120');
  await page.getByRole('button', { name: '保存这一餐' }).click();

  // 保存后回到所选日期的饮食记录列表，并看到刚记下的这一餐。
  await expect(page).toHaveURL(/\/meals\?date=\d{4}-\d{2}-\d{2}$/);
  await expect(page.locator('article.meal-card')).not.toHaveCount(0);
});
