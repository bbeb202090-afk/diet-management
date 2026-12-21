import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import request from "supertest";
import { describe, expect, it } from "vitest";

// This suite talks to the standalone test backend on :3001. It must be started
// with `npm run start:test`, which injects FakeVisionAgent into that process.
const base = process.env.TEST_API_BASE ?? "http://127.0.0.1:3001";
const date = "2026-12-20";
const eatenAt = `${date}T12:15:00+08:00`;
const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  "postgresql://postgres@127.0.0.1:55432/diet_test";

const fixturePath = fileURLToPath(new URL("./fixtures/meal.png", import.meta.url));
const mealImage = fs.readFileSync(fixturePath);

type ApiClient = ReturnType<typeof request.agent>;

async function withDb<T>(work: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    return await work(db);
  } finally {
    await db.end();
  }
}

async function newSession(): Promise<ApiClient> {
  const client = request.agent(base);
  const res = await client.post("/api/session").send({});
  expect([200, 201, 204]).toContain(res.status);
  expect(res.headers["set-cookie"]).toBeTruthy();
  return client;
}

async function listMeals(client: ApiClient, day = date) {
  const res = await client.get("/api/meals").query({ date: day }).expect(200);
  expect(Array.isArray(res.body)).toBe(true);
  return res.body as Array<{
    id: string;
    items: Array<Record<string, unknown>>;
  }>;
}

function createDraft(
  client: ApiClient,
  options: { filename?: string; visionSignal?: string } = {},
) {
  const req = client
    .post("/api/meal-drafts")
    .attach("image", mealImage, {
      filename: options.filename ?? "meal.png",
      contentType: "image/png",
    });
  if (options.visionSignal) {
    req.set("x-test-vision", options.visionSignal);
  }
  return req;
}

function draftConfirmBody(
  draft: {
    id: string;
    candidates: Array<{
      candidateId: string;
      name: string;
      match: { status: string; foodId: string | null };
    }>;
  },
  riceGrams: number,
) {
  return {
    mealType: "lunch",
    eatenAt,
    items: draft.candidates.map((candidate, index) => ({
      candidateId: candidate.candidateId,
      foodId: candidate.match.foodId,
      name: candidate.name,
      portionGrams:
        candidate.name === "米饭" ? riceGrams : index === 0 ? riceGrams : 120,
      cookingStyle: "normal",
    })),
  };
}

describe("拍照记餐草稿 HTTP 接口（固定测试图片 + 固定 Agent）", () => {
  it("创建草稿返回两条候选，确认前不产生正式餐食", async () => {
    const client = await newSession();
    const before = await listMeals(client);
    expect(before).toHaveLength(0);

    const res = await createDraft(client).expect(201);
    expect(res.body.status).toBe("ready");
    expect(typeof res.body.id).toBe("string");
    expect(res.body.candidates).toHaveLength(2);

    const [rice, tomato] = res.body.candidates;
    expect(rice).toMatchObject({
      candidateId: "c1",
      name: "米饭",
      estimatedGrams: 150,
      needsConfirmation: ["grams"],
    });
    expect(rice.match).toMatchObject({
      status: "matched",
      foodName: "米饭",
      matchType: "exact",
    });
    expect(tomato).toMatchObject({
      candidateId: "c2",
      name: "番茄炒蛋",
      estimatedGrams: 120,
    });
    expect(tomato.match).toMatchObject({
      status: "matched",
      foodName: "番茄炒蛋",
      matchType: "exact",
    });

    // Model output must not carry nutrition or database identifiers.
    expect(rice).not.toHaveProperty("energyKcal");
    expect(rice).not.toHaveProperty("foodId");
    expect(Array.isArray(res.body.warnings)).toBe(true);

    // Draft is persisted with the unmodified model candidates.
    const fetched = await client
      .get(`/api/meal-drafts/${res.body.id}`)
      .expect(200);
    expect(fetched.body.status).toBe("ready");
    expect(fetched.body.candidates).toHaveLength(2);

    // Still no formal meal: draft candidates alone do not count anywhere.
    const after = await listMeals(client);
    expect(after).toHaveLength(before.length);

    // Other anonymous callers cannot read this draft.
    await request(base).get(`/api/meal-drafts/${res.body.id}`).expect(401);
  });

  it("把候选米饭改成 120 克后确认，第一版查询接口读回 120 克并按食物库重算营养", async () => {
    const client = await newSession();
    const draft = (await createDraft(client).expect(201)).body;

    const confirmed = await client
      .post(`/api/meal-drafts/${draft.id}/confirm`)
      .send(draftConfirmBody(draft, 120))
      .expect(201);

    expect(typeof confirmed.body.id).toBe("string");
    expect(confirmed.body.mealType).toBe("lunch");

    const savedMeals = await listMeals(client);
    expect(savedMeals).toHaveLength(1);
    expect(savedMeals[0]!.id).toBe(confirmed.body.id);

    const savedItems = savedMeals[0]!.items;
    const savedRice = savedItems.find((item) => item.foodName === "米饭");
    expect(savedRice).toBeTruthy();
    expect(savedRice).toMatchObject({
      portionGrams: 120,
      foodId: draft.candidates[0].match.foodId,
    });
    // 116 kcal/100g * 1.2 = 139.2, protein 2.6 * 1.2 = 3.12 (from food library)
    expect(Number(savedRice!.energyKcal)).toBeCloseTo(139.2, 2);
    expect(Number(savedRice!.proteinG)).toBeCloseTo(3.12, 2);
    expect(Number(savedRice!.carbsG)).toBeCloseTo(31.08, 2);
    expect(Number(savedRice!.fatG)).toBeCloseTo(0.36, 2);

    const savedTomato = savedItems.find(
      (item) => item.foodName === "番茄炒蛋",
    );
    expect(savedTomato).toBeTruthy();
    expect(savedTomato!.portionGrams).toBe(120);
    expect(Number(savedTomato!.energyKcal)).toBeCloseTo(102, 2);

    // Raw model candidates keep 150g for audit; user edits only go to meal_items.
    const afterDraft = await client
      .get(`/api/meal-drafts/${draft.id}`)
      .expect(200);
    expect(afterDraft.body.status).toBe("confirmed");
    const storedRice = afterDraft.body.candidates.find(
      (candidate: { candidateId: string }) => candidate.candidateId === "c1",
    );
    expect(storedRice.estimatedGrams).toBe(150);

    // Repeating a confirm returns the same meal (200), not a new one.
    const repeated = await client
      .post(`/api/meal-drafts/${draft.id}/confirm`)
      .send(draftConfirmBody(draft, 120))
      .expect(200);
    expect(repeated.body.id).toBe(confirmed.body.id);
    expect(await listMeals(client)).toHaveLength(1);
  });

  it("同一草稿并发两次确认返回同一餐食 ID，数据库只新增一餐", async () => {
    const client = await newSession();
    const draft = (await createDraft(client).expect(201)).body;
    const payload = draftConfirmBody(draft, 120);

    const [first, second] = await Promise.all([
      client
        .post(`/api/meal-drafts/${draft.id}/confirm`)
        .send(payload),
      client
        .post(`/api/meal-drafts/${draft.id}/confirm`)
        .send(payload),
    ]);

    expect([first.status, second.status].sort()).toEqual([200, 201]);
    expect(typeof first.body.id).toBe("string");
    expect(second.body.id).toBe(first.body.id);

    const meals = await listMeals(client);
    expect(meals).toHaveLength(1);
    expect(meals[0]!.id).toBe(first.body.id);

    const db = new Client({ connectionString: databaseUrl });
    await db.connect();
    try {
      const mealRows = await db.query(
        "SELECT count(*)::int AS count FROM diet.meal_logs WHERE recognition_draft_id = $1",
        [draft.id],
      );
      expect(mealRows.rows[0].count).toBe(1);

      const itemRows = await db.query(
        `SELECT count(*)::int AS count
           FROM diet.meal_items mi
           JOIN diet.meal_logs ml ON ml.id = mi.meal_id
          WHERE ml.recognition_draft_id = $1`,
        [draft.id],
      );
      expect(itemRows.rows[0].count).toBe(2);
    } finally {
      await db.end();
    }
  });

  it("A、B 独立会话：B 不能确认或读取 A 的草稿，A 仍可正常确认", async () => {
    const alice = await newSession();
    const bob = await newSession();
    const draft = (await createDraft(alice).expect(201)).body;

    const stolen = await bob
      .post(`/api/meal-drafts/${draft.id}/confirm`)
      .send(draftConfirmBody(draft, 120))
      .expect(404);
    expect(stolen.body.error.code).toBe("DRAFT_NOT_FOUND");
    await bob.get(`/api/meal-drafts/${draft.id}`).expect(404);
    expect(await listMeals(bob)).toHaveLength(0);

    // Alice's draft is untouched and she can still confirm it.
    const stillThere = await alice
      .get(`/api/meal-drafts/${draft.id}`)
      .expect(200);
    expect(stillThere.body.status).toBe("ready");

    const confirmed = await alice
      .post(`/api/meal-drafts/${draft.id}/confirm`)
      .send(draftConfirmBody(draft, 120))
      .expect(201);
    expect(typeof confirmed.body.id).toBe("string");
    expect(await listMeals(alice)).toHaveLength(1);
    expect(await listMeals(bob)).toHaveLength(0);
  });

  it("模拟识别超时返回可重试错误，餐食数量不变，随后可重试成功", async () => {
    const client = await newSession();
    const before = await listMeals(client);

    const timedOut = await createDraft(client, { visionSignal: "timeout" });
    expect(timedOut.status).toBe(504);
    expect(timedOut.body.error.code).toBe("VISION_TIMEOUT");
    expect(timedOut.body.error.retryable).toBe(true);
    expect(timedOut.body.error.message).toMatch(/重试/);

    expect(await listMeals(client)).toHaveLength(before.length);

    // The same client can retry; a ready draft still is not a formal meal.
    const retried = await createDraft(client).expect(201);
    expect(retried.body.status).toBe("ready");
    expect(retried.body.candidates).toHaveLength(2);
    expect(await listMeals(client)).toHaveLength(before.length);
  });

  it("确认草稿含未匹配食物时由 Fake 文本 Agent 估算；Agent 失败/超时不写库且草稿可重试", async () => {
    const client = await newSession();
    const draft = (await createDraft(client).expect(201)).body;
    const rice = draft.candidates[0];
    const payload = {
      mealType: "lunch",
      eatenAt,
      items: [
        {
          candidateId: rice.candidateId,
          foodId: rice.match.foodId,
          name: rice.name,
          portionGrams: 120,
          cookingStyle: "normal",
        },
        // 未匹配食物库的自定义明细：旧版营养为 NULL，现在必须走文本 Agent。
        { name: "米线", portionGrams: 120 },
      ],
    };

    const failed = await client
      .post(`/api/meal-drafts/${draft.id}/confirm`)
      .set("x-test-text", "fail")
      .send(payload)
      .expect(502);
    expect(failed.body.error.code).toBe("AGENT_FAILED");
    expect(failed.body.error.retryable).toBe(true);
    expect(await listMeals(client)).toHaveLength(0);
    const stillReady = await client
      .get(`/api/meal-drafts/${draft.id}`)
      .expect(200);
    expect(stillReady.body.status).toBe("ready");

    const timedOut = await client
      .post(`/api/meal-drafts/${draft.id}/confirm`)
      .set("x-test-text", "timeout")
      .send(payload)
      .expect(504);
    expect(timedOut.body.error.code).toBe("AGENT_TIMEOUT");
    expect(timedOut.body.error.retryable).toBe(true);
    expect(await listMeals(client)).toHaveLength(0);

    const confirmed = await client
      .post(`/api/meal-drafts/${draft.id}/confirm`)
      .send(payload)
      .expect(201);
    const savedRice = confirmed.body.items.find(
      (item: { foodName: string }) => item.foodName === "米饭",
    );
    expect(savedRice).toMatchObject({
      nutritionSource: "food_reference",
      energyKcal: 139.2,
    });
    const savedNoodles = confirmed.body.items.find(
      (item: { foodName: string }) => item.foodName === "米线",
    );
    expect(savedNoodles).toMatchObject({
      foodId: null,
      portionGrams: 120,
      nutritionSource: "text_agent",
      energyKcal: 132,
      proteinG: 2.64,
      carbsG: 29.4,
      fatG: 0.48,
    });
    expect(await listMeals(client)).toHaveLength(1);
  });

  it("修改拍照确认的餐食：保持 source/recognition_draft_id，并按 foodId 原地保留照片元数据", async () => {
    const client = await newSession();
    const draft = (await createDraft(client).expect(201)).body;
    const confirmed = await client
      .post(`/api/meal-drafts/${draft.id}/confirm`)
      .send(draftConfirmBody(draft, 120))
      .expect(201);
    const mealId = confirmed.body.id as string;
    const originalRice = (confirmed.body.items as Array<Record<string, unknown>>).find(
      (item) => item.foodName === "米饭",
    );
    expect(originalRice).toBeTruthy();
    const riceFoodId = originalRice!.foodId as string;

    // 修改：米饭改为 100g（不带明细 id，靠同 foodId 匹配原行），删除番茄炒蛋，
    // 新增一条自定义食物。
    const patched = await client
      .patch(`/api/meals/${mealId}`)
      .send({
        mealType: "dinner",
        eatenAt: `${date}T18:30:00+08:00`,
        items: [
          { foodId: riceFoodId, name: "米饭", portionGrams: 100 },
          { name: "米线", portionGrams: 120 },
        ],
      })
      .expect(200);

    expect(patched.body.mealType).toBe("dinner");
    const patchedRice = (patched.body.items as Array<Record<string, unknown>>).find(
      (item) => item.foodName === "米饭",
    );
    expect(patchedRice).toMatchObject({
      id: originalRice!.id,
      foodId: riceFoodId,
      portionGrams: 100,
      nutritionSource: "food_reference",
      energyKcal: 116,
    });
    const patchedNoodles = (patched.body.items as Array<Record<string, unknown>>).find(
      (item) => item.foodName === "米线",
    );
    expect(patchedNoodles).toMatchObject({
      foodId: null,
      nutritionSource: "text_agent",
      energyKcal: 132,
    });
    expect(patched.body.items).toHaveLength(2);

    await withDb(async (db) => {
      const meal = await db.query(
        `SELECT source, recognition_draft_id
           FROM diet.meal_logs
          WHERE id = $1`,
        [mealId],
      );
      expect(meal.rows).toHaveLength(1);
      expect(meal.rows[0].source).toBe("photo");
      expect(meal.rows[0].recognition_draft_id).toBe(draft.id);

      const items = await db.query(
        `SELECT id, food_name, cooking_style, source_candidate_id
           FROM diet.meal_items
          WHERE meal_id = $1
          ORDER BY position ASC`,
        [mealId],
      );
      expect(items.rows).toHaveLength(2);
      const dbRice = items.rows.find((row) => row.food_name === "米饭");
      expect(dbRice).toMatchObject({
        id: originalRice!.id,
        cooking_style: "normal",
        source_candidate_id: "c1",
      });
    });

    // 草稿保持已确认，仍关联修改后的这餐。
    const afterDraft = await client
      .get(`/api/meal-drafts/${draft.id}`)
      .expect(200);
    expect(afterDraft.body.status).toBe("confirmed");
    const afterMeals = await listMeals(client, date);
    expect(afterMeals).toHaveLength(1);
    expect(afterMeals[0]!.id).toBe(mealId);
  });

  it("确认请求夹带营养字段会被 422 拒绝，草稿与餐食都不变", async () => {
    const client = await newSession();
    const draft = (await createDraft(client).expect(201)).body;
    const rice = draft.candidates[0];

    const rejected = await client
      .post(`/api/meal-drafts/${draft.id}/confirm`)
      .send({
        mealType: "lunch",
        eatenAt,
        items: [
          {
            candidateId: rice.candidateId,
            foodId: rice.match.foodId,
            portionGrams: 120,
            energyKcal: 1,
          },
        ],
      })
      .expect(422);

    expect(rejected.body.error.fields).toHaveProperty("energyKcal");
    expect(await listMeals(client)).toHaveLength(0);
    const unchanged = await client
      .get(`/api/meal-drafts/${draft.id}`)
      .expect(200);
    expect(unchanged.body.status).toBe("ready");
  });
});
