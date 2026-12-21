import { randomUUID } from "node:crypto";
import { DateTime } from "luxon";
import { Client } from "pg";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";

// This suite talks to the standalone test backend on :3001, started with
// `npm run start:test` so FakeVisionAgent / FakeReportAgent / FakeTextAgent
// are injected into that process. Every request is real HTTP and the stored
// rows are verified through the HTTP API and, where noted, directly in
// PostgreSQL (the same pattern as recognition-drafts.api.test.ts).
const base = process.env.TEST_API_BASE ?? "http://127.0.0.1:3001";
const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  "postgresql://postgres@127.0.0.1:55432/diet_test";

const zone = "Asia/Shanghai";
const today = DateTime.now().setZone(zone).startOf("day");
const todayDate = isoDate(today);

type ApiClient = ReturnType<typeof request.agent>;

type ErrorResponse = {
  error: {
    code: string;
    message: string;
    retryable?: boolean;
    fields?: Record<string, string>;
  };
};

type ConcernAnalysis = {
  id: string;
  concernId: string;
  summary: string;
  factors: Array<{ title: string; explanation: string }>;
  actions: Array<{ title: string; suggestion: string }>;
  caveats: string[];
  disclaimer: string;
  modelName: string;
  createdAt: string;
};

type PlanItem = {
  id: string;
  planId: string;
  category: "diet" | "activity" | "other";
  title: string;
  details: string;
  position: number;
};

type RecentSummary = {
  included: boolean;
  range: { start: string; end: string; timeZone: string } | null;
  empty: boolean | null;
  diet: Record<string, unknown> | null;
  activity: {
    activitySessions: number;
    activityMinutes: number;
    activityDays: number;
    activityEnergyKcalKnown: number | null;
  } | null;
};

type WeeklyPlan = {
  id: string;
  concernId: string;
  analysisId: string | null;
  status: "draft" | "adopted";
  title: string;
  summary: string;
  inputs: {
    availableTime: string | null;
    dietaryPreferences: string | null;
    activityLimitations: string | null;
    includeRecentSummary: boolean;
  };
  recentSummary: RecentSummary;
  caveats: string[];
  disclaimer: string;
  modelName: string;
  adoptedAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: PlanItem[];
};

type ConcernSummary = {
  id: string;
  title: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  latestAnalysisAt: string | null;
  latestPlan: {
    id: string;
    title: string;
    status: "draft" | "adopted";
    updatedAt: string;
  } | null;
};

type ConcernDetail = {
  id: string;
  title: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  latestAnalysis: ConcernAnalysis | null;
  latestPlan: WeeklyPlan | null;
};

let riceFoodId = "";

beforeAll(async () => {
  const res = await request(base).get("/api/foods").expect(200);
  const rice = (res.body as Array<{ id: string; name: string }>).find(
    (food) => food.name === "米饭",
  );
  expect(rice, "food library should contain 米饭").toBeTruthy();
  riceFoodId = rice!.id;
});

function isoDate(day: DateTime): string {
  const value = day.toISODate();
  if (!value) {
    throw new Error("无法计算本地日期");
  }
  return value;
}

/** Local timestamp `offsetDays` ago (negative = future) at hour:minute +08:00. */
function localTimestamp(offsetDays: number, hour: number, minute = 0): string {
  const value = today
    .minus({ days: offsetDays })
    .set({ hour, minute, second: 0, millisecond: 0 })
    .toISO({ suppressMilliseconds: true });
  if (!value) {
    throw new Error("无法计算本地时间");
  }
  return value;
}

async function newSession(): Promise<ApiClient> {
  const client = request.agent(base);
  const res = await client.post("/api/session").send({});
  expect([200, 201, 204]).toContain(res.status);
  expect(res.headers["set-cookie"]).toBeTruthy();
  return client;
}

async function createConcern(
  client: ApiClient,
  title = "晚饭后总想吃零食",
  description = "晚饭后坐在沙发上看剧时，经常想吃甜食或薯片，第二天又有点后悔。",
): Promise<ConcernDetail> {
  const res = await client
    .post("/api/concerns")
    .send({ title, description })
    .expect(201);
  return res.body as ConcernDetail;
}

function analyzeRequest(
  client: ApiClient,
  concernId: string,
  signal?: string,
) {
  let req = client.post(`/api/concerns/${concernId}/analyze`);
  if (signal) {
    req = req.set("x-test-text", signal);
  }
  return req;
}

async function analyzeConcern(
  client: ApiClient,
  concernId: string,
): Promise<ConcernAnalysis> {
  const res = await analyzeRequest(client, concernId).expect(201);
  return res.body as ConcernAnalysis;
}

function planRequest(
  client: ApiClient,
  concernId: string,
  body: Record<string, unknown>,
  signal?: string,
) {
  let req = client.post(`/api/concerns/${concernId}/plans`).send(body);
  if (signal) {
    req = req.set("x-test-text", signal);
  }
  return req;
}

async function createDraftPlan(
  client: ApiClient,
  concernId: string,
  body: Record<string, unknown> = {},
): Promise<WeeklyPlan> {
  const res = await planRequest(client, concernId, body).expect(201);
  return res.body as WeeklyPlan;
}

async function addMeal(
  client: ApiClient,
  eatenAt: string,
  mealType: "breakfast" | "lunch" | "dinner" | "snack",
): Promise<void> {
  await client
    .post("/api/meals")
    .send({
      mealType,
      eatenAt,
      items: [{ foodId: riceFoodId, portionGrams: 100 }],
    })
    .expect(201);
}

async function addActivity(
  client: ApiClient,
  startedAt: string,
  durationMinutes: number,
  activityType = "brisk_walking",
): Promise<void> {
  await client
    .post("/api/activities")
    .send({
      activityType,
      startedAt,
      durationMinutes,
      intensity: "moderate",
    })
    .expect(201);
}

async function withDb<T>(work: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    return await work(db);
  } finally {
    await db.end();
  }
}

describe("第四版：我的困扰与行动计划 HTTP 接口", () => {
  describe("会话、困扰 CRUD 与归属", () => {
    it("未建立匿名会话时所有困扰与计划接口返回 401", async () => {
      const anon = request(base);
      const concernId = randomUUID();
      const planId = randomUUID();
      const itemId = randomUUID();

      const requests = [
        await anon.get("/api/concerns"),
        await anon.post("/api/concerns").send({ title: "x", description: "y" }),
        await anon.get(`/api/concerns/${concernId}`),
        await anon
          .patch(`/api/concerns/${concernId}`)
          .send({ title: "x" }),
        await anon.delete(`/api/concerns/${concernId}`),
        await anon.post(`/api/concerns/${concernId}/analyze`),
        await anon.post(`/api/concerns/${concernId}/plans`).send({}),
        await anon.get(`/api/weekly-plans/${planId}`),
        await anon.post(`/api/weekly-plans/${planId}/adopt`),
        await anon
          .patch(`/api/weekly-plans/${planId}/items/${itemId}`)
          .send({ title: "x" }),
        await anon.delete(`/api/weekly-plans/${planId}/items/${itemId}`),
      ];

      for (const res of requests) {
        expect(res.status).toBe(401);
        expect((res.body as ErrorResponse).error.code).toBe("UNAUTHORIZED");
      }
    });

    it("困扰 CRUD：创建、列表、详情、编辑、校验与删除", async () => {
      const client = await newSession();

      const invalidBodies: Array<{
        body: Record<string, unknown>;
        field: string;
      }> = [
        { body: {}, field: "title" },
        { body: { title: "   ", description: "描述" }, field: "title" },
        { body: { title: "标题", description: "   " }, field: "description" },
        {
          body: { title: "标".repeat(121), description: "描述" },
          field: "title",
        },
        {
          body: { title: "标题", description: "描".repeat(2001) },
          field: "description",
        },
        {
          body: { title: "标题", description: "描述", userId: randomUUID() },
          field: "userId",
        },
      ];
      for (const { body, field } of invalidBodies) {
        const res = await client.post("/api/concerns").send(body).expect(422);
        expect((res.body as ErrorResponse).error.code).toBe("VALIDATION_ERROR");
        expect((res.body as ErrorResponse).error.fields?.[field]).toBeTruthy();
      }

      const created = await createConcern(
        client,
        "  晚饭后总想吃零食  ",
        "  晚饭后坐在沙发上看剧时，经常想吃甜食或薯片。  ",
      );
      expect(created.title).toBe("晚饭后总想吃零食");
      expect(created.description).toBe(
        "晚饭后坐在沙发上看剧时，经常想吃甜食或薯片。",
      );
      expect(created.latestAnalysis).toBeNull();
      expect(created.latestPlan).toBeNull();
      expect(Date.parse(created.createdAt)).not.toBeNaN();

      const listAfterCreate = (await client.get("/api/concerns").expect(200))
        .body as ConcernSummary[];
      expect(listAfterCreate).toHaveLength(1);
      expect(listAfterCreate[0]).toMatchObject({
        id: created.id,
        title: created.title,
        description: created.description,
        latestAnalysisAt: null,
        latestPlan: null,
      });

      const detail = (await client
        .get(`/api/concerns/${created.id}`)
        .expect(200)).body as ConcernDetail;
      expect(detail).toEqual(created);

      // Only the supplied field changes; the other field keeps its old value.
      const patched = (await client
        .patch(`/api/concerns/${created.id}`)
        .send({ title: "  晚饭后想换一种放松方式  " })
        .expect(200)).body as ConcernDetail;
      expect(patched.title).toBe("晚饭后想换一种放松方式");
      expect(patched.description).toBe(created.description);
      expect(Date.parse(patched.updatedAt)).toBeGreaterThanOrEqual(
        Date.parse(created.updatedAt),
      );

      const emptyPatch = await client
        .patch(`/api/concerns/${created.id}`)
        .send({})
        .expect(422);
      expect((emptyPatch.body as ErrorResponse).error.fields?._).toBeTruthy();

      const unknownPatch = await client
        .patch(`/api/concerns/${created.id}`)
        .send({ title: "新标题", owner: "someone" })
        .expect(422);
      expect(
        (unknownPatch.body as ErrorResponse).error.fields?.owner,
      ).toBe("不支持的字段");

      await client.get(`/api/concerns/${randomUUID()}`).expect(404);
      const missingDelete = await client
        .delete(`/api/concerns/${randomUUID()}`)
        .expect(404);
      expect((missingDelete.body as ErrorResponse).error.code).toBe(
        "CONCERN_NOT_FOUND",
      );

      await client.delete(`/api/concerns/${created.id}`).expect(204);
      const gone = await client
        .get(`/api/concerns/${created.id}`)
        .expect(404);
      expect((gone.body as ErrorResponse).error.code).toBe(
        "CONCERN_NOT_FOUND",
      );
      await client.delete(`/api/concerns/${created.id}`).expect(404);
      expect(await (await client.get("/api/concerns").expect(200)).body).toEqual(
        [],
      );
    });

    it("删除困扰会级联清理分析结果、一周计划和计划项", async () => {
      const client = await newSession();
      const concern = await createConcern(client);
      const analysis = await analyzeConcern(client, concern.id);
      const plan = await createDraftPlan(client, concern.id);

      const before = await withDb(async (db) => {
        const result = await db.query(
          `SELECT
             (SELECT count(*)::int FROM diet.concern_analyses WHERE concern_id = $1) AS analyses,
             (SELECT count(*)::int FROM diet.weekly_plans WHERE concern_id = $1) AS plans,
             (SELECT count(*)::int FROM diet.weekly_plan_items WHERE plan_id = $2) AS items`,
          [concern.id, plan.id],
        );
        return result.rows[0] as {
          analyses: number;
          plans: number;
          items: number;
        };
      });
      expect(before).toEqual({ analyses: 1, plans: 1, items: 3 });

      await client.delete(`/api/concerns/${concern.id}`).expect(204);

      await client.get(`/api/concerns/${concern.id}`).expect(404);
      const planGone = await client
        .get(`/api/weekly-plans/${plan.id}`)
        .expect(404);
      expect((planGone.body as ErrorResponse).error.code).toBe(
        "PLAN_NOT_FOUND",
      );

      const after = await withDb(async (db) => {
        const result = await db.query(
          `SELECT
             (SELECT count(*)::int FROM diet.concern_analyses WHERE id = $1) AS analyses,
             (SELECT count(*)::int FROM diet.weekly_plans WHERE id = $2) AS plans,
             (SELECT count(*)::int FROM diet.weekly_plan_items WHERE plan_id = $2) AS items`,
          [analysis.id, plan.id],
        );
        return result.rows[0] as {
          analyses: number;
          plans: number;
          items: number;
        };
      });
      expect(after).toEqual({ analyses: 0, plans: 0, items: 0 });
    });

    it("两个匿名会话隔离：列表互不可见，跨会话读写分析、计划和计划项一律 404", async () => {
      const alice = await newSession();
      const bob = await newSession();

      const aliceConcern = await createConcern(alice, "Alice 的困扰");
      const aliceAnalysis = await analyzeConcern(alice, aliceConcern.id);
      const alicePlan = await createDraftPlan(alice, aliceConcern.id);
      const bobConcern = await createConcern(bob, "Bob 的困扰");

      const bobList = (await bob.get("/api/concerns").expect(200))
        .body as ConcernSummary[];
      expect(bobList.map((item) => item.id)).toEqual([bobConcern.id]);
      const aliceList = (await alice.get("/api/concerns").expect(200))
        .body as ConcernSummary[];
      expect(aliceList.map((item) => item.id)).toEqual([aliceConcern.id]);

      const bobGet = await bob
        .get(`/api/concerns/${aliceConcern.id}`)
        .expect(404);
      expect((bobGet.body as ErrorResponse).error.code).toBe(
        "CONCERN_NOT_FOUND",
      );
      const bobPatch = await bob
        .patch(`/api/concerns/${aliceConcern.id}`)
        .send({ title: "被篡改的标题" })
        .expect(404);
      expect((bobPatch.body as ErrorResponse).error.code).toBe(
        "CONCERN_NOT_FOUND",
      );
      const bobAnalyze = await analyzeRequest(
        bob,
        aliceConcern.id,
      ).expect(404);
      expect((bobAnalyze.body as ErrorResponse).error.code).toBe(
        "CONCERN_NOT_FOUND",
      );
      const bobPlan = await planRequest(bob, aliceConcern.id, {}).expect(404);
      expect((bobPlan.body as ErrorResponse).error.code).toBe(
        "CONCERN_NOT_FOUND",
      );
      const bobDeleteConcern = await bob
        .delete(`/api/concerns/${aliceConcern.id}`)
        .expect(404);
      expect((bobDeleteConcern.body as ErrorResponse).error.code).toBe(
        "CONCERN_NOT_FOUND",
      );

      const bobGetPlan = await bob
        .get(`/api/weekly-plans/${alicePlan.id}`)
        .expect(404);
      expect((bobGetPlan.body as ErrorResponse).error.code).toBe(
        "PLAN_NOT_FOUND",
      );
      const bobAdopt = await bob
        .post(`/api/weekly-plans/${alicePlan.id}/adopt`)
        .expect(404);
      expect((bobAdopt.body as ErrorResponse).error.code).toBe(
        "PLAN_NOT_FOUND",
      );
      const bobPatchItem = await bob
        .patch(
          `/api/weekly-plans/${alicePlan.id}/items/${alicePlan.items[0]!.id}`,
        )
        .send({ title: "被篡改的安排" })
        .expect(404);
      expect((bobPatchItem.body as ErrorResponse).error.code).toBe(
        "PLAN_NOT_FOUND",
      );
      const bobDeleteItem = await bob
        .delete(
          `/api/weekly-plans/${alicePlan.id}/items/${alicePlan.items[0]!.id}`,
        )
        .expect(404);
      expect((bobDeleteItem.body as ErrorResponse).error.code).toBe(
        "PLAN_NOT_FOUND",
      );

      // Alice's data is untouched by all the cross-session attempts.
      const detail = (await alice
        .get(`/api/concerns/${aliceConcern.id}`)
        .expect(200)).body as ConcernDetail;
      expect(detail.title).toBe("Alice 的困扰");
      expect(detail.latestAnalysis?.id).toBe(aliceAnalysis.id);
      expect(detail.latestPlan).toEqual(alicePlan);
      const storedCount = await withDb(async (db) => {
        const result = await db.query(
          `SELECT
             (SELECT count(*)::int FROM diet.concern_analyses WHERE concern_id = $1) AS analyses,
             (SELECT count(*)::int FROM diet.weekly_plans WHERE concern_id = $1) AS plans`,
          [aliceConcern.id],
        );
        return result.rows[0] as { analyses: number; plans: number };
      });
      expect(storedCount).toEqual({ analyses: 1, plans: 1 });

      // Bob can only analyze/plan his own concern.
      const bobAnalysis = await analyzeConcern(bob, bobConcern.id);
      const bobOwnPlan = await createDraftPlan(bob, bobConcern.id);
      expect(bobAnalysis.concernId).toBe(bobConcern.id);
      expect(bobOwnPlan.concernId).toBe(bobConcern.id);
      const aliceAfter = (await alice
        .get(`/api/concerns/${aliceConcern.id}`)
        .expect(200)).body as ConcernDetail;
      expect(aliceAfter.latestAnalysis?.id).toBe(aliceAnalysis.id);
      expect(aliceAfter.latestPlan?.id).toBe(alicePlan.id);
    });
  });

  describe("文字 Agent：困扰分析与一周计划", () => {
    it("分析困扰：失败/超时返回可重试错误且不落库，重试成功并持久化，刷新后仍可查看", async () => {
      const client = await newSession();
      const concern = await createConcern(client);

      const failed = await analyzeRequest(client, concern.id, "fail").expect(
        502,
      );
      expect(failed.body as ErrorResponse).toMatchObject({
        error: {
          code: "AGENT_FAILED",
          retryable: true,
        },
      });
      expect((failed.body as ErrorResponse).error.message).toContain("重试");

      const timedOut = await analyzeRequest(
        client,
        concern.id,
        "timeout",
      ).expect(504);
      expect(timedOut.body as ErrorResponse).toMatchObject({
        error: {
          code: "AGENT_TIMEOUT",
          retryable: true,
        },
      });
      expect((timedOut.body as ErrorResponse).error.message).toContain("重试");

      const afterFailures = (await client
        .get(`/api/concerns/${concern.id}`)
        .expect(200)).body as ConcernDetail;
      expect(afterFailures.latestAnalysis).toBeNull();
      const failedRows = await withDb(async (db) => {
        const result = await db.query(
          "SELECT count(*)::int AS count FROM diet.concern_analyses WHERE concern_id = $1",
          [concern.id],
        );
        return result.rows[0].count as number;
      });
      expect(failedRows).toBe(0);

      // Retry without the failure signal succeeds and persists the analysis.
      const analysis = await analyzeConcern(client, concern.id);
      expect(analysis.concernId).toBe(concern.id);
      expect(analysis.modelName).toBe("fake-text-v1");
      expect(analysis.summary).toContain(concern.title);
      expect(analysis.factors).toHaveLength(2);
      expect(Object.keys(analysis.factors[0]!).sort()).toEqual([
        "explanation",
        "title",
      ]);
      expect(analysis.actions).toHaveLength(2);
      expect(Object.keys(analysis.actions[0]!).sort()).toEqual([
        "suggestion",
        "title",
      ]);
      expect(analysis.caveats.length).toBeGreaterThan(0);
      expect(analysis.disclaimer).toContain("不构成医疗或心理诊断建议");
      expect(
        (analysis as unknown as Record<string, unknown>).schemaVersion,
      ).toBeUndefined();

      // A fresh GET returns the saved analysis.
      const refreshed = (await client
        .get(`/api/concerns/${concern.id}`)
        .expect(200)).body as ConcernDetail;
      expect(refreshed.latestAnalysis).toEqual(analysis);
      const list = (await client.get("/api/concerns").expect(200))
        .body as ConcernSummary[];
      expect(list[0]!.latestAnalysisAt).toBe(analysis.createdAt);

      const stored = await withDb(async (db) => {
        const result = await db.query(
          `SELECT prompt_version, model_name, summary
             FROM diet.concern_analyses
            WHERE id = $1 AND concern_id = $2`,
          [analysis.id, concern.id],
        );
        return result.rows[0] as {
          prompt_version: string;
          model_name: string;
          summary: string;
        };
      });
      expect(stored).toEqual({
        prompt_version: "concern-analysis/v1",
        model_name: "fake-text-v1",
        summary: analysis.summary,
      });

      // A later failed analysis does not overwrite or add a second row.
      await analyzeRequest(client, concern.id, "fail").expect(502);
      const afterSecondFailure = (await client
        .get(`/api/concerns/${concern.id}`)
        .expect(200)).body as ConcernDetail;
      expect(afterSecondFailure.latestAnalysis).toEqual(analysis);
      expect(
        await withDb(async (db) => {
          const result = await db.query(
            "SELECT count(*)::int AS count FROM diet.concern_analyses WHERE concern_id = $1",
            [concern.id],
          );
          return result.rows[0].count as number;
        }),
      ).toBe(1);
    });

    it("计划生成：未分析 409；模型失败/超时 502/504 可重试且不落库；重试保存草稿并回显输入", async () => {
      const client = await newSession();
      const concern = await createConcern(client);

      const notAnalyzed = await planRequest(client, concern.id, {}).expect(409);
      expect(notAnalyzed.body as ErrorResponse).toMatchObject({
        error: { code: "CONCERN_NOT_ANALYZED" },
      });
      const planCount = () =>
        withDb(async (db) => {
          const result = await db.query(
            "SELECT count(*)::int AS count FROM diet.weekly_plans WHERE concern_id = $1",
            [concern.id],
          );
          return result.rows[0].count as number;
        });
      expect(await planCount()).toBe(0);

      const analysis = await analyzeConcern(client, concern.id);

      const failed = await planRequest(client, concern.id, {}, "fail").expect(
        502,
      );
      expect(failed.body as ErrorResponse).toMatchObject({
        error: { code: "AGENT_FAILED", retryable: true },
      });
      expect((failed.body as ErrorResponse).error.message).toContain("重试");
      const timedOut = await planRequest(
        client,
        concern.id,
        {},
        "timeout",
      ).expect(504);
      expect(timedOut.body as ErrorResponse).toMatchObject({
        error: { code: "AGENT_TIMEOUT", retryable: true },
      });
      expect(await planCount()).toBe(0);

      const detailAfterFailures = (await client
        .get(`/api/concerns/${concern.id}`)
        .expect(200)).body as ConcernDetail;
      expect(detailAfterFailures.latestPlan).toBeNull();

      // Clients cannot smuggle arbitrary fields or a pre-built summary.
      const injected = await planRequest(client, concern.id, {
        includeRecentSummary: true,
        recentSummary: { diet: { mealCount: 999 } },
      }).expect(422);
      expect((injected.body as ErrorResponse).error.fields?.recentSummary).toBe(
        "不支持的字段",
      );
      const badFlag = await planRequest(client, concern.id, {
        includeRecentSummary: "true",
      }).expect(422);
      expect(
        (badFlag.body as ErrorResponse).error.fields?.includeRecentSummary,
      ).toBeTruthy();
      expect(await planCount()).toBe(0);

      const plan = await createDraftPlan(client, concern.id, {
        availableTime: "  工作日晚上 20 分钟  ",
        dietaryPreferences: "  少辣，多蔬菜  ",
        activityLimitations: "  膝盖不适，避免跳跃  ",
      });

      expect(plan.concernId).toBe(concern.id);
      expect(plan.analysisId).toBe(analysis.id);
      expect(plan.status).toBe("draft");
      expect(plan.adoptedAt).toBeNull();
      expect(plan.modelName).toBe("fake-text-v1");
      expect(plan.title).toContain("的一周计划");
      expect(plan.summary).toContain("未参考近 7 天饮食与运动记录");
      expect(plan.disclaimer).toContain("计划中的运动只是安排");
      expect(plan.caveats).toContain("本次未参考你的近期饮食与运动记录。");
      expect(plan.inputs).toEqual({
        availableTime: "工作日晚上 20 分钟",
        dietaryPreferences: "少辣，多蔬菜",
        activityLimitations: "膝盖不适，避免跳跃",
        includeRecentSummary: false,
      });
      expect(plan.recentSummary).toEqual({
        included: false,
        range: null,
        empty: null,
        diet: null,
        activity: null,
      });
      expect(
        (plan as unknown as Record<string, unknown>).schemaVersion,
      ).toBeUndefined();

      expect(plan.items).toHaveLength(3);
      expect(plan.items.map((item) => item.category)).toEqual([
        "diet",
        "activity",
        "other",
      ]);
      expect(plan.items.map((item) => item.position)).toEqual([0, 1, 2]);
      for (const item of plan.items) {
        expect(item.planId).toBe(plan.id);
        expect(item.title.trim().length).toBeGreaterThan(0);
        expect(item.details.trim().length).toBeGreaterThan(0);
      }
      expect(plan.items[0]!.details).toContain("工作日晚上 20 分钟");
      expect(plan.items[0]!.details).toContain("少辣，多蔬菜");
      expect(plan.items[1]!.details).toContain("膝盖不适，避免跳跃");
      expect(plan.items[1]!.details).toContain("不代表已完成");
      expect(plan.items[1]!.details).toContain("不会计入实际运动记录");

      const stored = await withDb(async (db) => {
        const result = await db.query(
          `SELECT include_recent_summary,
                  recent_summary IS NULL AS recent_summary_is_sql_null,
                  prompt_version,
                  status,
                  analysis_id
             FROM diet.weekly_plans
            WHERE id = $1`,
          [plan.id],
        );
        return result.rows[0] as {
          include_recent_summary: boolean;
          recent_summary_is_sql_null: boolean;
          prompt_version: string;
          status: string;
          analysis_id: string;
        };
      });
      expect(stored).toEqual({
        include_recent_summary: false,
        recent_summary_is_sql_null: true,
        prompt_version: "weekly-plan/v1",
        status: "draft",
        analysis_id: analysis.id,
      });

      const detail = (await client
        .get(`/api/concerns/${concern.id}`)
        .expect(200)).body as ConcernDetail;
      expect(detail.latestAnalysis).toEqual(analysis);
      expect(detail.latestPlan).toEqual(plan);
      const list = (await client.get("/api/concerns").expect(200))
        .body as ConcernSummary[];
      expect(list[0]!.latestPlan).toEqual({
        id: plan.id,
        title: plan.title,
        status: "draft",
        updatedAt: plan.updatedAt,
      });

      // A failed regeneration after a successful draft leaves the draft intact.
      await planRequest(client, concern.id, {}, "fail").expect(502);
      const afterRegenerateFailure = (await client
        .get(`/api/concerns/${concern.id}`)
        .expect(200)).body as ConcernDetail;
      expect(afterRegenerateFailure.latestPlan).toEqual(plan);
      expect(await planCount()).toBe(1);
    });

    it("草稿计划项可修改、删除，至少保留一项；不能跨计划修改他人计划项", async () => {
      const client = await newSession();
      const concern = await createConcern(client);
      await analyzeConcern(client, concern.id);
      const plan = await createDraftPlan(client, concern.id);
      const [first, second, third] = plan.items;

      const patchedFirst = await client
        .patch(`/api/weekly-plans/${plan.id}/items/${first!.id}`)
        .send({ title: "  早餐加一份水果  " })
        .expect(200);
      expect(patchedFirst.body).toEqual({
        ...first,
        title: "早餐加一份水果",
      });

      const patchedSecond = await client
        .patch(`/api/weekly-plans/${plan.id}/items/${second!.id}`)
        .send({
          category: "other",
          title: "午后舒展与休息",
          details: "午饭后站立或舒展 5 分钟，再休息一会儿。",
        })
        .expect(200);
      expect(patchedSecond.body).toMatchObject({
        id: second!.id,
        planId: plan.id,
        category: "other",
        title: "午后舒展与休息",
        details: "午饭后站立或舒展 5 分钟，再休息一会儿。",
        position: second!.position,
      });

      for (const [body, field] of [
        [{}, "_"],
        [{ title: "   " }, "title"],
        [{ details: "x".repeat(501) }, "details"],
        [{ category: "sleep" }, "category"],
        [{ title: "合法标题", status: "adopted" }, "status"],
      ] as Array<[Record<string, unknown>, string]>) {
        const res = await client
          .patch(`/api/weekly-plans/${plan.id}/items/${first!.id}`)
          .send(body)
          .expect(422);
        expect((res.body as ErrorResponse).error.fields?.[field]).toBeTruthy();
      }

      const missingItem = await client
        .patch(`/api/weekly-plans/${plan.id}/items/${randomUUID()}`)
        .send({ title: "不存在的安排" })
        .expect(404);
      expect((missingItem.body as ErrorResponse).error.code).toBe(
        "PLAN_ITEM_NOT_FOUND",
      );

      // An item id from another plan is not accepted through this plan's URL.
      const otherPlan = await createDraftPlan(client, concern.id);
      const wrongPlan = await client
        .patch(
          `/api/weekly-plans/${otherPlan.id}/items/${first!.id}`,
        )
        .send({ title: "跨计划修改" })
        .expect(404);
      expect((wrongPlan.body as ErrorResponse).error.code).toBe(
        "PLAN_ITEM_NOT_FOUND",
      );

      await client
        .delete(`/api/weekly-plans/${plan.id}/items/${third!.id}`)
        .expect(204);
      await client
        .delete(`/api/weekly-plans/${plan.id}/items/${second!.id}`)
        .expect(204);

      const oneLeft = (await client
        .get(`/api/weekly-plans/${plan.id}`)
        .expect(200)).body as WeeklyPlan;
      expect(oneLeft.items).toHaveLength(1);
      expect(oneLeft.items[0]).toEqual({
        ...first,
        title: "早餐加一份水果",
      });
      expect(oneLeft.status).toBe("draft");

      const lastItem = await client
        .delete(`/api/weekly-plans/${plan.id}/items/${first!.id}`)
        .expect(409);
      expect((lastItem.body as ErrorResponse).error.code).toBe(
        "PLAN_LAST_ITEM",
      );
      const stillOne = (await client
        .get(`/api/weekly-plans/${plan.id}`)
        .expect(200)).body as WeeklyPlan;
      expect(stillOne.items).toHaveLength(1);
      expect(stillOne.updatedAt).toBe(oneLeft.updatedAt);
    });
  });

  describe("采用计划：幂等、并发与硬边界", () => {
    it("重复与并发采用只生效一次；采用后不可改删；运动安排不计入实际运动记录和报告", async () => {
      const client = await newSession();
      const session = (await client.get("/api/session").expect(200)).body as {
        user: { id: string };
      };
      const userId = session.user.id;

      const baselineActivities = await client
        .get("/api/activities")
        .query({ date: todayDate })
        .expect(200);
      expect(baselineActivities.body).toEqual([]);
      const baselineReport = await client
        .get("/api/reports")
        .query({ period: "week", anchor: todayDate })
        .expect(200);
      expect(baselineReport.body.empty).toBe(true);
      expect(baselineReport.body.activity).toEqual({
        activitySessions: 0,
        activityMinutes: 0,
        activityDays: 0,
        activityEnergyKcalKnown: null,
      });

      const concern = await createConcern(client);
      const analysis = await analyzeConcern(client, concern.id);
      const plan = await createDraftPlan(client, concern.id);
      expect(plan.items.some((item) => item.category === "activity")).toBe(
        true,
      );

      // A pre-adopt edit must survive adoption.
      await client
        .patch(`/api/weekly-plans/${plan.id}/items/${plan.items[0]!.id}`)
        .send({ title: "采用前改好的安排" })
        .expect(200);

      const first = await client
        .post(`/api/weekly-plans/${plan.id}/adopt`)
        .expect(200);
      expect(first.body.alreadyAdopted).toBe(false);
      const adopted = first.body.plan as WeeklyPlan;
      expect(adopted.id).toBe(plan.id);
      expect(adopted.analysisId).toBe(analysis.id);
      expect(adopted.status).toBe("adopted");
      expect(adopted.adoptedAt).toBeTruthy();
      expect(adopted.items[0]!.title).toBe("采用前改好的安排");
      expect(adopted.items).toHaveLength(3);

      // Repeated click: same state, no second write.
      const second = await client
        .post(`/api/weekly-plans/${plan.id}/adopt`)
        .expect(200);
      expect(second.body.alreadyAdopted).toBe(true);
      const repeated = second.body.plan as WeeklyPlan;
      expect(repeated.status).toBe("adopted");
      expect(repeated.adoptedAt).toBe(adopted.adoptedAt);
      expect(repeated.updatedAt).toBe(adopted.updatedAt);
      expect(repeated.items).toEqual(adopted.items);

      // Once adopted, draft edits/deletes are rejected.
      const frozenPatch = await client
        .patch(`/api/weekly-plans/${plan.id}/items/${adopted.items[0]!.id}`)
        .send({ title: "采用后再改" })
        .expect(409);
      expect((frozenPatch.body as ErrorResponse).error.code).toBe(
        "PLAN_ALREADY_ADOPTED",
      );
      const frozenDelete = await client
        .delete(`/api/weekly-plans/${plan.id}/items/${adopted.items[2]!.id}`)
        .expect(409);
      expect((frozenDelete.body as ErrorResponse).error.code).toBe(
        "PLAN_ALREADY_ADOPTED",
      );
      const afterFrozenAttempt = (await client
        .get(`/api/weekly-plans/${plan.id}`)
        .expect(200)).body as WeeklyPlan;
      expect(afterFrozenAttempt).toEqual(adopted);

      // Concurrent adoption of another plan: both return 200, one performs
      // the draft -> adopted transition and the other reports alreadyAdopted.
      const concern2 = await createConcern(client, "第二个困扰");
      await analyzeConcern(client, concern2.id);
      const plan2 = await createDraftPlan(client, concern2.id);
      const [concurrentA, concurrentB] = await Promise.all([
        client.post(`/api/weekly-plans/${plan2.id}/adopt`),
        client.post(`/api/weekly-plans/${plan2.id}/adopt`),
      ]);
      expect([concurrentA.status, concurrentB.status]).toEqual([200, 200]);
      const flags = [
        concurrentA.body.alreadyAdopted as boolean,
        concurrentB.body.alreadyAdopted as boolean,
      ];
      expect(flags.filter((flag) => flag === false)).toHaveLength(1);
      expect(flags.filter((flag) => flag === true)).toHaveLength(1);
      const adoptedA = concurrentA.body.plan as WeeklyPlan;
      const adoptedB = concurrentB.body.plan as WeeklyPlan;
      expect(adoptedA.status).toBe("adopted");
      expect(adoptedB.status).toBe("adopted");
      expect(adoptedA.adoptedAt).toBeTruthy();
      expect(adoptedA.adoptedAt).toBe(adoptedB.adoptedAt);
      expect(adoptedA.updatedAt).toBe(adoptedB.updatedAt);
      expect(adoptedA.items).toEqual(adoptedB.items);

      // Both adopted plans contain activity items, but no actual activity was
      // created: the plan is an arrangement, not a log.
      const activityItems = await withDb(async (db) => {
        const result = await db.query(
          `SELECT count(*)::int AS count
             FROM diet.weekly_plan_items
            WHERE plan_id = ANY($1::uuid[]) AND category = 'activity'`,
          [[plan.id, plan2.id]],
        );
        return result.rows[0].count as number;
      });
      expect(activityItems).toBe(2);

      const actualActivityRows = await withDb(async (db) => {
        const result = await db.query(
          "SELECT count(*)::int AS count FROM diet.activity_logs WHERE user_id = $1",
          [userId],
        );
        return result.rows[0].count as number;
      });
      expect(actualActivityRows).toBe(0);

      const activitiesAfter = await client
        .get("/api/activities")
        .query({ date: todayDate })
        .expect(200);
      expect(activitiesAfter.body).toEqual([]);
      const reportAfter = await client
        .get("/api/reports")
        .query({ period: "week", anchor: todayDate })
        .expect(200);
      expect(reportAfter.body.activity).toEqual({
        activitySessions: 0,
        activityMinutes: 0,
        activityDays: 0,
        activityEnergyKcalKnown: null,
      });
      expect(reportAfter.body.activity).toEqual(
        baselineReport.body.activity,
      );
      expect(reportAfter.body.empty).toBe(true);
    });

    it("没有计划项的空草稿采用返回 409 PLAN_EMPTY，状态保持草稿", async () => {
      const client = await newSession();
      const concern = await createConcern(client);
      await analyzeConcern(client, concern.id);
      const plan = await createDraftPlan(client, concern.id);

      // The API forbids deleting the last item, so remove the rows directly
      // to exercise the PLAN_EMPTY guard in POST /adopt.
      await withDb(async (db) => {
        await db.query(
          "DELETE FROM diet.weekly_plan_items WHERE plan_id = $1",
          [plan.id],
        );
      });

      const empty = await client
        .post(`/api/weekly-plans/${plan.id}/adopt`)
        .expect(409);
      expect((empty.body as ErrorResponse).error.code).toBe("PLAN_EMPTY");

      const stillDraft = (await client
        .get(`/api/weekly-plans/${plan.id}`)
        .expect(200)).body as WeeklyPlan;
      expect(stillDraft.status).toBe("draft");
      expect(stillDraft.adoptedAt).toBeNull();
      expect(stillDraft.items).toEqual([]);

      const stored = await withDb(async (db) => {
        const result = await db.query(
          "SELECT status, adopted_at FROM diet.weekly_plans WHERE id = $1",
          [plan.id],
        );
        return result.rows[0] as {
          status: string;
          adopted_at: Date | null;
        };
      });
      expect(stored.status).toBe("draft");
      expect(stored.adopted_at).toBeNull();
    });
  });

  describe("近 7 天饮食与运动摘要：仅在主动勾选时纳入", () => {
    it("默认不纳入；显式 true 才纳入本人近 7 天摘要，排除 8 天前与另一会话，计划运动不进入报告", async () => {
      const alice = await newSession();
      const bob = await newSession();
      const aliceSession = (await alice.get("/api/session").expect(200))
        .body as { user: { id: string } };
      const aliceUserId = aliceSession.user.id;

      // Alice: 2 meals + 2 activities inside the rolling 7 local days.
      await addMeal(alice, localTimestamp(0, 8), "breakfast");
      await addMeal(alice, localTimestamp(6, 12), "lunch");
      await addActivity(alice, localTimestamp(0, 9), 25);
      await addActivity(alice, localTimestamp(6, 18), 15, "walking");

      // Outside the window: 7 days ago is before [today-6 00:00, tomorrow 00:00).
      await addMeal(alice, localTimestamp(7, 12), "dinner");
      await addActivity(alice, localTimestamp(7, 9), 40, "cycling");

      // Bob's records fall in the same calendar days but must never leak.
      await addMeal(bob, localTimestamp(0, 8), "breakfast");
      await addMeal(bob, localTimestamp(3, 12), "lunch");
      await addActivity(bob, localTimestamp(0, 10), 60);
      await addActivity(bob, localTimestamp(1, 10), 30);
      await addActivity(bob, localTimestamp(2, 10), 20);

      const startDate = isoDate(today.minus({ days: 6 }));
      const endDate = isoDate(today.plus({ days: 1 }));
      const inWindow = {
        diet: {
          mealCount: 2,
          mealCountByType: { breakfast: 1, lunch: 1, dinner: 0, snack: 0 },
          recordedDays: 2,
          completeDays: 0,
          partialDays: 2,
          itemCount: 2,
          itemsWithKnownEnergy: 2,
          itemsWithUnknownEnergy: 0,
          nutritionCoveragePct: 100,
          energyKcalKnown: 232,
          proteinGKnown: 5.2,
          carbsGKnown: 51.8,
          fatGKnown: 0.6,
          vegetableDays: 0,
          photoMealCount: 0,
          manualMealCount: 2,
        },
        activity: {
          activitySessions: 2,
          activityMinutes: 40,
          activityDays: 2,
          // 快走 25 分钟中等强度 107.5 + 步行 15 分钟中等强度 52.5 = 160 kcal
          activityEnergyKcalKnown: 160,
        },
      };

      const concern = await createConcern(alice, "饭后犯困");
      await analyzeConcern(alice, concern.id);

      // 1) Flag omitted entirely -> no reference, SQL NULL for recent_summary.
      const planDefault = await createDraftPlan(alice, concern.id, {
        availableTime: "工作日晚上 20 分钟",
        dietaryPreferences: "少辣，多蔬菜",
        activityLimitations: "膝盖不适，避免跳跃",
      });
      expect(planDefault.inputs.includeRecentSummary).toBe(false);
      expect(planDefault.recentSummary).toEqual({
        included: false,
        range: null,
        empty: null,
        diet: null,
        activity: null,
      });
      expect(planDefault.summary).toContain(
        "未参考近 7 天饮食与运动记录",
      );
      expect(planDefault.summary).not.toContain("已参考近 7 天记录");

      // 2) Explicit false with blank inputs -> normalized to null, still no
      //    reference and recent_summary stays SQL NULL.
      const planFalse = await createDraftPlan(alice, concern.id, {
        includeRecentSummary: false,
        availableTime: "  晚上 30 分钟  ",
        dietaryPreferences: "   ",
        activityLimitations: "",
      });
      expect(planFalse.inputs).toEqual({
        availableTime: "晚上 30 分钟",
        dietaryPreferences: null,
        activityLimitations: null,
        includeRecentSummary: false,
      });
      expect(planFalse.recentSummary).toEqual({
        included: false,
        range: null,
        empty: null,
        diet: null,
        activity: null,
      });
      expect(planFalse.summary).toContain(
        "未参考近 7 天饮食与运动记录",
      );
      expect(planFalse.summary).not.toContain("已参考近 7 天记录");

      const defaultAndFalseRows = await withDb(async (db) => {
        const result = await db.query(
          `SELECT id, include_recent_summary,
                  recent_summary IS NULL AS is_sql_null
             FROM diet.weekly_plans
            WHERE id = ANY($1::uuid[])
            ORDER BY id`,
          [[planDefault.id, planFalse.id]],
        );
        return result.rows as Array<{
          id: string;
          include_recent_summary: boolean;
          is_sql_null: boolean;
        }>;
      });
      expect(defaultAndFalseRows).toHaveLength(2);
      for (const row of defaultAndFalseRows) {
        expect(row.include_recent_summary).toBe(false);
        expect(row.is_sql_null).toBe(true);
      }

      // Malformed opt-in values/fields are rejected before any Agent call.
      const badFlag = await planRequest(alice, concern.id, {
        includeRecentSummary: "true",
      }).expect(422);
      expect(
        (badFlag.body as ErrorResponse).error.fields?.includeRecentSummary,
      ).toBeTruthy();
      const injectedSummary = await planRequest(alice, concern.id, {
        includeRecentSummary: true,
        recentSummary: { diet: { mealCount: 999 } },
      }).expect(422);
      expect(
        (injectedSummary.body as ErrorResponse).error.fields?.recentSummary,
      ).toBe("不支持的字段");

      // 3) Explicit true -> includes only Alice's records within 7 local days.
      const reportBefore = await alice
        .get("/api/reports")
        .query({ period: "week", anchor: todayDate })
        .expect(200);
      const planIncluded = await createDraftPlan(alice, concern.id, {
        includeRecentSummary: true,
        availableTime: "工作日晚上",
        dietaryPreferences: "少油",
        activityLimitations: "避免跑步",
      });

      expect(planIncluded.inputs).toEqual({
        availableTime: "工作日晚上",
        dietaryPreferences: "少油",
        activityLimitations: "避免跑步",
        includeRecentSummary: true,
      });
      expect(planIncluded.recentSummary.included).toBe(true);
      expect(planIncluded.recentSummary.range).toEqual({
        start: startDate,
        end: endDate,
        timeZone: zone,
      });
      expect(planIncluded.recentSummary.empty).toBe(false);
      expect(planIncluded.recentSummary.diet).toEqual(inWindow.diet);
      expect(planIncluded.recentSummary.activity).toEqual(inWindow.activity);
      expect(planIncluded.summary).toContain(
        `已参考近 7 天记录（${startDate} 至 ${endDate}）：记录 2 餐、2 天饮食记录、2 次运动、累计 40 分钟。`,
      );
      expect(planIncluded.summary).not.toContain(
        "未参考近 7 天饮食与运动记录",
      );

      // Saved summary is returned on refresh and stored as jsonb in the DB.
      const refreshed = (await alice
        .get(`/api/weekly-plans/${planIncluded.id}`)
        .expect(200)).body as WeeklyPlan;
      expect(refreshed.recentSummary).toEqual(planIncluded.recentSummary);
      expect(refreshed.summary).toBe(planIncluded.summary);
      const storedSummary = await withDb(async (db) => {
        const result = await db.query(
          `SELECT include_recent_summary, recent_summary
             FROM diet.weekly_plans
            WHERE id = $1`,
          [planIncluded.id],
        );
        return result.rows[0] as {
          include_recent_summary: boolean;
          recent_summary: Record<string, unknown>;
        };
      });
      expect(storedSummary.include_recent_summary).toBe(true);
      expect(storedSummary.recent_summary).toMatchObject({
        included: true,
        range: { start: startDate, end: endDate, timeZone: zone },
        empty: false,
        diet: { mealCount: 2, recordedDays: 2 },
        activity: {
          activitySessions: 2,
          activityMinutes: 40,
          activityDays: 2,
        },
      });

      // Adopting the plan must not turn its activity items into real logs or
      // change the report; actual logs remain exactly Alice's three records.
      await alice
        .post(`/api/weekly-plans/${planIncluded.id}/adopt`)
        .expect(200);
      const reportAfter = await alice
        .get("/api/reports")
        .query({ period: "week", anchor: todayDate })
        .expect(200);
      expect(reportAfter.body.activity).toEqual(reportBefore.body.activity);
      const actualActivityRows = await withDb(async (db) => {
        const result = await db.query(
          "SELECT count(*)::int AS count FROM diet.activity_logs WHERE user_id = $1",
          [aliceUserId],
        );
        return result.rows[0].count as number;
      });
      expect(actualActivityRows).toBe(3);

      // The unselected plans still carry no summary after all of the above.
      for (const [planId, expectedSummary] of [
        [planDefault.id, planDefault.summary],
        [planFalse.id, planFalse.summary],
      ] as Array<[string, string]>) {
        const storedPlan = (await alice
          .get(`/api/weekly-plans/${planId}`)
          .expect(200)).body as WeeklyPlan;
        expect(storedPlan.recentSummary).toEqual({
          included: false,
          range: null,
          empty: null,
          diet: null,
          activity: null,
        });
        expect(storedPlan.summary).toBe(expectedSummary);
      }
    });
  });
});
