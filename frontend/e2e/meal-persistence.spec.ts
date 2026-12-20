import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';

test('记录120克食物，刷新后仍能看到这顿饭', async ({ page }) => {
  const foodName = '测试米饭-' + randomUUID().slice(0, 8);
  await page.goto('http://localhost:5174/');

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

  const recordedFood = page.getByText(foodName, { exact: true });
  await expect(recordedFood).toBeVisible();
  await page.reload();
  await expect(recordedFood).toBeVisible();
  await expect(page.getByText(/^120\s*克$/)).toBeVisible();
});
