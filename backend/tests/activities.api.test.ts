import request from "supertest";
import { describe, expect, it } from "vitest";

// This suite talks to the standalone test backend on :3001 (`npm run start:test`)
// and the real PostgreSQL test database. Every request goes through the real
// anonymous-session cookie and Prisma/PostgreSQL stack.
const base = process.env.TEST_API_BASE ?? "http://127.0.0.1:3001";
const date = "2026-12-20";

type ApiClient = ReturnType<typeof request.agent>;

type ActivityBody = {
  id: string;
  activityType: string | null;
  activityName: string;
  startedAt: string;
  durationMinutes: number;
  intensity: string | null;
  estimatedEnergyKcal: number | null;
  estimationMethod: string | null;
  createdAt: string;
};

async function newSession(body: Record<string, unknown> = {}): Promise<ApiClient> {
  const client = request.agent(base);
  const res = await client.post("/api/session").send(body);
  expect([200, 201, 204]).toContain(res.status);
  expect(res.headers["set-cookie"]).toBeTruthy();
  return client;
}

function activityPayload(overrides: Record<string, unknown> = {}) {
  return {
    activityType: "brisk_walking",
    startedAt: "2026-12-20T08:00:00+08:00",
    durationMinutes: 30,
    intensity: "moderate",
    ...overrides,
  };
}

async function listActivities(
  client: ApiClient,
  day = date,
): Promise<ActivityBody[]> {
  const res = await client.get("/api/activities").query({ date: day }).expect(200);
  expect(Array.isArray(res.body)).toBe(true);
  return res.body as ActivityBody[];
}

describe("运动记录 HTTP 接口", () => {
  it("保存快走 30 分钟后可按日期查回，运动消耗保持未知 NULL", async () => {
    const client = await newSession();

    const created = await client
      .post("/api/activities")
      .send(activityPayload())
      .expect(201);

    expect(created.body).toMatchObject({
      activityType: "brisk_walking",
      activityName: "快走",
      // 2026-12-20T08:00:00+08:00 == 2026-12-20T00:00:00.000Z
      startedAt: "2026-12-20T00:00:00.000Z",
      durationMinutes: 30,
      intensity: "moderate",
      estimatedEnergyKcal: null,
      estimationMethod: null,
    });
    expect(typeof created.body.id).toBe("string");
    expect(Number.isNaN(Date.parse(created.body.createdAt))).toBe(false);

    const listed = await listActivities(client);
    expect(listed).toEqual([created.body]);

    // A different local day has no activity for this user.
    expect(await listActivities(client, "2026-12-21")).toEqual([]);
  });

  it("强度可省略且仍保存成功；活动类型包含步行、快走、骑行等日常选项", async () => {
    const client = await newSession();
    const samples = [
      { activityType: "walking", activityName: "步行", minutes: 15 },
      { activityType: "brisk_walking", activityName: "快走", minutes: 25 },
      { activityType: "cycling", activityName: "骑行", minutes: 40 },
    ];

    for (const [index, sample] of samples.entries()) {
      const res = await client
        .post("/api/activities")
        .send({
          activityType: sample.activityType,
          startedAt: `2026-12-20T0${7 + index}:00:00+08:00`,
          durationMinutes: sample.minutes,
        })
        .expect(201);
      expect(res.body).toMatchObject({
        activityType: sample.activityType,
        activityName: sample.activityName,
        durationMinutes: sample.minutes,
        intensity: null,
        estimatedEnergyKcal: null,
        estimationMethod: null,
      });
    }

    const listed = await listActivities(client);
    expect(listed).toHaveLength(3);
    expect(listed.map((activity) => activity.activityName)).toEqual([
      "步行",
      "快走",
      "骑行",
    ]);
    expect(listed.every((activity) => activity.estimatedEnergyKcal === null)).toBe(
      true,
    );
  });

  it("时长非法时返回 durationMinutes 字段错误，且不会写入记录", async () => {
    const client = await newSession();
    const invalidDurations: unknown[] = [0, -5, 1441, 1.5, "30", null, undefined];

    for (const durationMinutes of invalidDurations) {
      const res = await client
        .post("/api/activities")
        .send(activityPayload({ durationMinutes }))
        .expect(422);
      expect(res.body.error?.code).toBe("VALIDATION_ERROR");
      expect(typeof res.body.error?.fields?.durationMinutes).toBe("string");
      expect(res.body.error.fields.durationMinutes.length).toBeGreaterThan(0);
    }

    expect(await listActivities(client)).toEqual([]);
  });

  it("拒绝不合法的活动类型、强度以及客户端夹带的热量字段", async () => {
    const client = await newSession();

    const badType = await client
      .post("/api/activities")
      .send(activityPayload({ activityType: "teleporting" }))
      .expect(422);
    expect(typeof badType.body.error?.fields?.activityType).toBe("string");

    const badIntensity = await client
      .post("/api/activities")
      .send(activityPayload({ intensity: "extreme" }))
      .expect(422);
    expect(typeof badIntensity.body.error?.fields?.intensity).toBe("string");

    const injectedEnergy = await client
      .post("/api/activities")
      .send(activityPayload({ estimatedEnergyKcal: 220 }))
      .expect(422);
    expect(typeof injectedEnergy.body.error?.fields?.estimatedEnergyKcal).toBe(
      "string",
    );

    expect(await listActivities(client)).toEqual([]);
  });

  it("跨日归属按开始时间与用户时区的本地日计算，与饮食记录一致", async () => {
    const client = await newSession();

    // 23:40 on the 20th, lasts 20 minutes and crosses midnight; it belongs to
    // the start day (20th), not the 21st.
    const late = await client
      .post("/api/activities")
      .send(
        activityPayload({
          activityType: "walking",
          startedAt: "2026-12-20T23:40:00+08:00",
          durationMinutes: 20,
          intensity: "light",
        }),
      )
      .expect(201);

    // 2026-12-20T16:30:00Z == 2026-12-21T00:30:00+08:00 -> belongs to the 21st.
    const afterMidnight = await client
      .post("/api/activities")
      .send(
        activityPayload({
          activityType: "cycling",
          startedAt: "2026-12-20T16:30:00Z",
          durationMinutes: 10,
        }),
      )
      .expect(201);

    // The meal query uses the same local-day window.
    await client
      .post("/api/meals")
      .send({
        mealType: "snack",
        eatenAt: "2026-12-20T23:50:00+08:00",
        items: [{ name: "跨日小食", portionNote: "一份" }],
      })
      .expect(201);

    const day20 = await listActivities(client, "2026-12-20");
    expect(day20.map((activity) => activity.id)).toEqual([late.body.id]);
    const day21 = await listActivities(client, "2026-12-21");
    expect(day21.map((activity) => activity.id)).toEqual([
      afterMidnight.body.id,
    ]);

    const meals20 = await client
      .get("/api/meals")
      .query({ date: "2026-12-20" })
      .expect(200);
    const meals21 = await client
      .get("/api/meals")
      .query({ date: "2026-12-21" })
      .expect(200);
    expect(meals20.body).toHaveLength(1);
    expect(meals21.body).toEqual([]);
  });

  it("跨日归属使用会话用户时区，而不是服务器固定时区", async () => {
    const losAngeles = await newSession({ timeZone: "America/Los_Angeles" });
    const session = await losAngeles.get("/api/session").expect(200);
    expect(session.body.user.timeZone).toBe("America/Los_Angeles");

    // 2026-12-21T07:30:00Z == 2026-12-20 23:30 PST -> Dec 20 local day.
    await losAngeles
      .post("/api/activities")
      .send(
        activityPayload({
          startedAt: "2026-12-21T07:30:00Z",
          durationMinutes: 25,
        }),
      )
      .expect(201);

    expect(await listActivities(losAngeles, "2026-12-20")).toHaveLength(1);
    expect(await listActivities(losAngeles, "2026-12-21")).toHaveLength(0);
  });

  it("不同匿名会话的运动记录互相隔离，未登录返回 401", async () => {
    const alice = await newSession();
    const bob = await newSession();

    const aliceActivity = await alice
      .post("/api/activities")
      .send(activityPayload({ activityType: "walking", durationMinutes: 15 }))
      .expect(201);

    expect(await listActivities(bob)).toEqual([]);

    const bobActivity = await bob
      .post("/api/activities")
      .send(
        activityPayload({
          activityType: "cycling",
          startedAt: "2026-12-20T09:00:00+08:00",
          durationMinutes: 45,
        }),
      )
      .expect(201);

    const aliceList = await listActivities(alice);
    expect(aliceList.map((activity) => activity.id)).toEqual([
      aliceActivity.body.id,
    ]);
    const bobList = await listActivities(bob);
    expect(bobList.map((activity) => activity.id)).toEqual([bobActivity.body.id]);

    await request(base)
      .get("/api/activities")
      .query({ date })
      .expect(401);
    await request(base)
      .post("/api/activities")
      .send(activityPayload())
      .expect(401);
  });

  it("查询日期格式不合法时返回 422", async () => {
    const client = await newSession();
    await client
      .get("/api/activities")
      .query({ date: "2026/12/20" })
      .expect(422);
  });
});
