import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

const baseUrl = process.env.E2E_BASE_URL ?? 'http://localhost:5174/';
const RICE_FOOD_ID = '06230515-ca98-45b8-a4eb-9dc008085ee6';

test('修改已添加的餐食：改名称、克数、餐次/时间并新增食物库明细，保存后列表和刷新都更新', async ({
  page,
}) => {
  const suffix = randomUUID().slice(0, 8);
  const foodName = `edit-米线-${suffix}`;
  const updatedName = `鸡胸肉-${suffix}`;
  const day = '2026-12-17';

  // 先手动记一餐：自定义米线 120g -> Fake Agent 110 kcal/100g × 1.2 = 132 千卡。
  await page.goto(new URL(`meals/new?date=${day}`, baseUrl).href);
  await expect(page.locator('#meal-form')).toBeVisible();
  await page.getByRole('combobox', { name: /^餐次/ }).selectOption('lunch');
  await page.getByPlaceholder('例如：番茄炒蛋').fill(foodName);
  await page.getByRole('spinbutton', { name: /克数/ }).fill('120');

  const created = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/meals' &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: '保存这一餐' }).click();
  expect((await created).status()).toBe(201);

  await expect(page).toHaveURL(new RegExp(`/meals\\?date=${day}$`));
  const createdCard = page
    .locator('article.meal-card')
    .filter({ hasText: foodName });
  await expect(createdCard).toHaveCount(1);
  await expect(createdCard.locator('.meal-energy')).toHaveText('132 千卡');
  await expect(createdCard.locator('.meal-item-meta')).toContainText('蛋白 2.64g');

  // 从卡片上的“修改”进入独立编辑页，表单应带出原有餐次、时间和明细。
  await createdCard.getByRole('link', { name: '修改' }).click();
  await expect(page).toHaveURL(/\/meals\/[0-9a-f-]+\/edit$/);
  await expect(page.locator('.meal-edit-page .page-eyebrow')).toHaveText('修改餐食');
  await expect(page.locator('#meal-form')).toBeVisible();
  await expect(page.locator('#meal-form h2')).toHaveText('修改餐食');
  await expect(page.getByRole('combobox', { name: /^餐次/ })).toHaveValue('lunch');
  await expect(page.locator('#meal-form input[type="time"]')).toHaveValue('12:00');

  const firstItem = page.locator('.item-editor').first();
  await expect(firstItem.locator('select')).toHaveValue('');
  await expect(page.getByPlaceholder('例如：番茄炒蛋')).toHaveValue(foodName);
  await expect(firstItem.getByRole('spinbutton', { name: /克数/ })).toHaveValue('120');

  // 修改：晚餐 18:30，自定义食物改为鸡胸肉 200g（133 kcal/100g × 2 = 266 千卡），
  // 再新增一条食物库“米饭”100g（116 千卡）。
  await page.getByRole('combobox', { name: /^餐次/ }).selectOption('dinner');
  await page.locator('#meal-form input[type="time"]').fill('18:30');
  await page.getByPlaceholder('例如：番茄炒蛋').fill(updatedName);
  await firstItem.getByRole('spinbutton', { name: /克数/ }).fill('200');

  await page.getByRole('button', { name: '+ 添加明细' }).click();
  const secondItem = page.locator('.item-editor').nth(1);
  await secondItem.locator('select').selectOption(RICE_FOOD_ID);
  await secondItem.getByRole('spinbutton', { name: /克数/ }).fill('100');

  const patched = page.waitForResponse(
    (response) =>
      /^\/api\/meals\/[0-9a-f-]+$/.test(new URL(response.url()).pathname) &&
      response.request().method() === 'PATCH',
  );
  await page.getByRole('button', { name: '保存修改' }).click();
  expect((await patched).status()).toBe(200);

  // 保存后回到原日期列表，提示“这一餐已更新”，卡片显示新快照。
  await expect(page).toHaveURL(new RegExp(`/meals\\?date=${day}$`));
  await expect(page.locator('.meals-page .date-input')).toHaveValue(day);
  await expect(page.locator('.toast')).toContainText('这一餐已更新');

  const updatedCard = page
    .locator('article.meal-card')
    .filter({ hasText: updatedName });
  await expect(updatedCard).toHaveCount(1);
  await expect(updatedCard.locator('.meal-type')).toHaveText('晚餐');
  await expect(updatedCard.locator('.meal-title time')).toHaveText('18:30');
  await expect(updatedCard.locator('.meal-energy')).toHaveText('382 千卡');
  await expect(updatedCard.locator('.meal-item')).toHaveCount(2);

  const chickenItem = updatedCard
    .locator('.meal-item')
    .filter({ hasText: updatedName });
  await expect(chickenItem.locator('.meal-item-name')).toHaveText(updatedName);
  await expect(chickenItem.locator('.meal-item-portion')).toHaveText('200 克');
  await expect(chickenItem.locator('.meal-item-meta')).toContainText('266 千卡');
  await expect(chickenItem.locator('.meal-item-meta')).toContainText('蛋白 49.2g');

  const riceItem = updatedCard.locator('.meal-item').filter({ hasText: '米饭' });
  await expect(riceItem.locator('.meal-item-name')).toHaveText('米饭');
  await expect(riceItem.locator('.meal-item-portion')).toHaveText('100 克');
  await expect(riceItem.locator('.meal-item-meta')).toContainText('116 千卡');
  await expect(riceItem.locator('.meal-item-meta')).toContainText('蛋白 2.6g');

  // 刷新后修改仍保留，旧名称不再出现。
  await page.reload();
  const reloadedCard = page
    .locator('article.meal-card')
    .filter({ hasText: updatedName });
  await expect(reloadedCard).toHaveCount(1);
  await expect(reloadedCard.locator('.meal-energy')).toHaveText('382 千卡');
  await expect(reloadedCard.locator('.meal-item')).toHaveCount(2);
  await expect(page.getByText(foodName, { exact: true })).toHaveCount(0);
});

test('修改不存在的餐食：显示餐食不存在并可返回饮食记录', async ({ page }) => {
  await page.goto(
    new URL('meals/00000000-0000-4000-8000-000000000000/edit', baseUrl).href,
  );
  await expect(page.locator('.meal-edit-page .empty-title')).toHaveText(
    '餐食不存在',
  );
  await expect(page.locator('#meal-form')).toHaveCount(0);
  await page
    .locator('.meal-edit-page .center-card')
    .getByRole('link', { name: '返回饮食记录' })
    .click();
  await expect(page).toHaveURL(/\/meals$/);
  await expect(page.locator('.meals-page')).toBeVisible();
});

test('后端仍是旧版接口时：不误报餐食不存在，提示后端尚未更新并可重试', async ({
  page,
}) => {
  // Simulate an older backend deployment that lacks GET /api/meals/:id and
  // answers with the generic 404 NOT_FOUND "接口不存在".
  let calls = 0;
  await page.route('**/api/meals/*', async (route) => {
    if (route.request().method() === 'GET') {
      calls += 1;
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({
          error: {
            code: 'NOT_FOUND',
            message: '接口不存在',
            requestId: '00000000-0000-4000-8000-000000000001',
          },
        }),
      });
      return;
    }
    await route.continue();
  });

  await page.goto(
    new URL('meals/11111111-1111-4111-8111-111111111111/edit', baseUrl).href,
  );
  const card = page.locator('.meal-edit-page .center-card');
  await expect(card.locator('.empty-title')).toHaveText('餐食加载失败');
  await expect(card).toContainText('当前后端服务尚未更新');
  await expect(card).not.toContainText('餐食不存在');
  await expect(page.locator('#meal-form')).toHaveCount(0);

  await card.getByRole('button', { name: '重试' }).click();
  await expect.poll(() => calls).toBe(2);
  await expect(card.locator('.empty-title')).toHaveText('餐食加载失败');
});
