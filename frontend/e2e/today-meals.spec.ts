import { expect, test } from "@playwright/test";

const baseUrl = process.env.E2E_BASE_URL ?? "http://localhost:5174/";

type MealType = "breakfast" | "lunch" | "dinner" | "snack";

type MockMeal = {
  id: string;
  mealType: MealType;
  eatenAt: string;
  createdAt: string;
  items: Array<{
    id: string;
    foodId: string | null;
    foodName: string;
    portionGrams: number | null;
    portionNote: string | null;
    nutritionSource: string | null;
    energyKcal: number | null;
    proteinG: number | null;
    carbsG: number | null;
    fatG: number | null;
  }>;
};

function localDay(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function atLocalTime(base: Date, hours: number, minutes: number): string {
  return new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate(),
    hours,
    minutes,
    0,
    0,
  ).toISOString();
}

function makeMeal(
  id: string,
  mealType: MealType,
  foodName: string,
  eatenAt: string,
  createdAt: string,
  energyKcal: number,
): MockMeal {
  return {
    id,
    mealType,
    eatenAt,
    createdAt,
    items: [
      {
        id: `${id}-item`,
        foodId: null,
        foodName,
        portionGrams: 150,
        portionNote: null,
        nutritionSource: "fake_text_agent",
        energyKcal,
        proteinG: 12.5,
        carbsG: 30,
        fatG: 8,
      },
    ],
  };
}

test("今日餐饮：按用餐时间从早到晚排列全部餐食，并可在卡片内上下滚动", async ({
  page,
}) => {
  const now = new Date();
  const today = localDay(now);
  const dayStart = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0,
  ).toISOString();

  const breakfast = makeMeal(
    "11111111-1111-4111-8111-111111111111",
    "breakfast",
    "燕麦酸奶杯",
    atLocalTime(now, 7, 30),
    dayStart,
    350,
  );
  const lunch = makeMeal(
    "22222222-2222-4222-8222-222222222222",
    "lunch",
    "番茄牛肉饭",
    atLocalTime(now, 12, 10),
    dayStart,
    520,
  );
  const snack = makeMeal(
    "33333333-3333-4333-8333-333333333333",
    "snack",
    "苹果",
    atLocalTime(now, 15, 0),
    dayStart,
    180,
  );
  const dinner = makeMeal(
    "44444444-4444-4444-8444-444444444444",
    "dinner",
    "清蒸鲈鱼配时蔬",
    atLocalTime(now, 18, 40),
    dayStart,
    610,
  );

  // The backend normally returns meals oldest-first; deliberately shuffle the
  // response so the home page's own eatenAt ordering is what is verified.
  await page.route(/\/api\/meals\?date=\d{4}-\d{2}-\d{2}$/, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([dinner, breakfast, snack, lunch]),
    }),
  );
  await page.route(/\/api\/activities\?date=\d{4}-\d{2}-\d{2}$/, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: "[]",
    }),
  );

  await page.goto(baseUrl);
  await expect(page.locator(".home-page .stats-grid")).toBeVisible();

  // The old single-meal heading is gone; the section keeps the compatible
  // .home-recent class and the link to the full meals page for today.
  await expect(
    page.locator(".home-recent h2#today-meals-title"),
  ).toHaveText("今日餐饮");
  await expect(page.locator(".home-recent")).not.toContainText("最近一餐");
  await expect(
    page.locator(".home-recent .section-head").getByRole("link", {
      name: "查看今日饮食 →",
    }),
  ).toHaveAttribute("href", `/meals?date=${today}`);

  const cards = page.locator(".today-meals-scroll article.meal-card");
  await expect(cards).toHaveCount(4);
  await expect(cards.locator(".meal-type")).toHaveText([
    "早餐",
    "午餐",
    "加餐",
    "晚餐",
  ]);
  await expect(cards.locator(".meal-title time")).toHaveText([
    "07:30",
    "12:10",
    "15:00",
    "18:40",
  ]);
  await expect(cards.locator(".meal-item-name")).toHaveText([
    "燕麦酸奶杯",
    "番茄牛肉饭",
    "苹果",
    "清蒸鲈鱼配时蔬",
  ]);

  // The list is a focusable, scrollable region inside the card; the summary
  // footer sits outside it and does not scroll away.
  const scroll = page.locator(".home-recent .today-meals-scroll");
  const region = page.getByRole("region", {
    name: "今日餐饮列表，按用餐时间从早到晚排列",
  });
  await expect(region).toBeVisible();
  await expect(region).toHaveAttribute("tabindex", "0");
  await expect(scroll).toBeVisible();

  const footer = page.locator(".today-meals-card > .home-recent-foot");
  await expect(footer.locator(".home-recent-foot-count")).toHaveText(
    "今日共 4 餐 · 4 条明细",
  );
  await expect(footer.locator(".home-recent-foot-note")).toHaveText(
    "按用餐时间从早到晚 · 可上下滚动查看",
  );
  await expect(page.locator(".today-meals-scroll .home-recent-foot")).toHaveCount(
    0,
  );
  const footerTopBefore = (await footer.boundingBox())!.y;

  const metrics = await scroll.evaluate((el) => ({
    overflowY: getComputedStyle(el).overflowY,
    clientHeight: el.clientHeight,
    scrollHeight: el.scrollHeight,
    scrollTop: el.scrollTop,
  }));
  expect(metrics.overflowY).toBe("auto");
  expect(metrics.clientHeight).toBeGreaterThan(0);
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
  expect(metrics.scrollTop).toBe(0);

  // The first meal starts at the top and the last meal is not visible yet.
  const visibleRange = async () =>
    scroll.evaluate((el) => {
      const container = el.getBoundingClientRect();
      const mealCards = Array.from(el.querySelectorAll("article.meal-card"));
      return mealCards.map((card) => {
        const rect = card.getBoundingClientRect();
        return {
          top: Math.round(rect.top - container.top),
          bottom: Math.round(rect.bottom - container.top),
          height: Math.round(rect.height),
          clientHeight: Math.round(container.height),
          scrollTop: Math.round(el.scrollTop),
        };
      });
    });
  const initialCards = await visibleRange();
  expect(initialCards[0].top).toBeGreaterThanOrEqual(-1);
  expect(initialCards[0].bottom).toBeLessThanOrEqual(
    initialCards[0].clientHeight + 1,
  );
  expect(initialCards[3].top).toBeGreaterThan(
    initialCards[3].clientHeight,
  );

  await scroll.evaluate((el) => {
    el.scrollTo({ top: el.scrollHeight });
  });
  await expect
    .poll(() => scroll.evaluate((el) => Math.round(el.scrollTop)))
    .toBeGreaterThan(0);

  // After scrolling down, the last (dinner) meal is fully visible inside the
  // scroll viewport and the fixed footer has not moved.
  const scrolledCards = await visibleRange();
  expect(scrolledCards[3].bottom).toBeLessThanOrEqual(
    scrolledCards[3].clientHeight + 1,
  );
  expect(scrolledCards[3].top).toBeGreaterThanOrEqual(-1);
  expect(scrolledCards[0].bottom).toBeLessThan(0);
  const footerTopAfter = (await footer.boundingBox())!.y;
  expect(Math.abs(footerTopAfter - footerTopBefore)).toBeLessThan(1);
  await expect(footer).toBeVisible();

  // Keyboard users can move the scroll region with Home/End.
  await region.focus();
  await page.keyboard.press("Home");
  await expect
    .poll(() => scroll.evaluate((el) => Math.round(el.scrollTop)))
    .toBe(0);
  await page.keyboard.press("End");
  await expect
    .poll(() => scroll.evaluate((el) => Math.round(el.scrollTop)))
    .toBeGreaterThan(0);
});
