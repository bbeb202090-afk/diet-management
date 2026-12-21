import { Client } from "pg";
import request from "supertest";
import { describe, expect, it } from "vitest";

// This suite talks to the standalone test backend on :3001 (`npm run start:test`)
// and the real PostgreSQL test database. Every request goes through the real
// anonymous-session cookie and Prisma/PostgreSQL stack.
const base = process.env.TEST_API_BASE ?? "http://127.0.0.1:3001";
const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  "postgresql://postgres@127.0.0.1:55432/diet_test";
const date = "2026-12-20";

async function withDb<T>(work: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    return await work(db);
  } finally {
    await db.end();
  }
}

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
  it("保存快走 30 分钟后可按日期查回，运动消耗按 MET 估算并持久化", async () => {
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
      // 快走 4.3 MET × 默认体重 60kg × 0.5 小时 = 129 kcal。
      estimatedEnergyKcal: 129,
      estimationMethod: "met_estimate_v1",
    });
    expect(typeof created.body.id).toBe("string");
    expect(Number.isNaN(Date.parse(created.body.createdAt))).toBe(false);

    const listed = await listActivities(client);
    expect(listed).toEqual([created.body]);

    // A different local day has no activity for this user.
    expect(await listActivities(client, "2026-12-21")).toEqual([]);
  });

  it("强度可省略且仍保存成功；省略强度按基础 MET 估算消耗", async () => {
    const client = await newSession();
    const samples = [
      {
        activityType: "walking",
        activityName: "步行",
        minutes: 15,
        // 3.5 × 60 × 0.25 = 52.5
        energyKcal: 52.5,
      },
      {
        activityType: "brisk_walking",
        activityName: "快走",
        minutes: 25,
        // 4.3 × 60 × (25 / 60) = 107.5
        energyKcal: 107.5,
      },
      {
        activityType: "cycling",
        activityName: "骑行",
        minutes: 40,
        // 6.8 × 60 × (40 / 60) = 272
        energyKcal: 272,
      },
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
        estimatedEnergyKcal: sample.energyKcal,
        estimationMethod: "met_estimate_v1",
      });
    }

    const listed = await listActivities(client);
    expect(listed).toHaveLength(3);
    expect(listed.map((activity) => activity.activityName)).toEqual([
      "步行",
      "快走",
      "骑行",
    ]);
    expect(listed.map((activity) => activity.estimatedEnergyKcal)).toEqual([
      52.5,
      107.5,
      272,
    ]);
    expect(
      listed.every((activity) => activity.estimationMethod === "met_estimate_v1"),
    ).toBe(true);
  });

  it("同一项目相同时长下，强度越高估算消耗越大", async () => {
    const client = await newSession();
    const expected = [
      { intensity: "light", energyKcal: 84 },
      { intensity: "moderate", energyKcal: 105 },
      { intensity: "vigorous", energyKcal: 136.5 },
    ];

    const hours = ["08", "09", "10"];
    for (const [index, sample] of expected.entries()) {
      const res = await client
        .post("/api/activities")
        .send(
          activityPayload({
            activityType: "walking",
            startedAt: `2026-12-20T${hours[index]}:00:00+08:00`,
            durationMinutes: 30,
            intensity: sample.intensity,
          }),
        )
        .expect(201);
      expect(res.body).toMatchObject({
        activityType: "walking",
        activityName: "步行",
        durationMinutes: 30,
        intensity: sample.intensity,
        estimatedEnergyKcal: sample.energyKcal,
        estimationMethod: "met_estimate_v1",
      });
    }

    const listed = await listActivities(client);
    expect(listed.map((activity) => activity.estimatedEnergyKcal)).toEqual([
      84,
      105,
      136.5,
    ]);
  });

  it("历史 NULL 消耗记录读取时按同一 MET 公式解析，未知活动类型仍保持 NULL", async () => {
    const client = await newSession();
    const cycling = await client
      .post("/api/activities")
      .send(
        activityPayload({
          activityType: "cycling",
          startedAt: "2026-12-20T09:00:00+08:00",
          durationMinutes: 40,
          intensity: "moderate",
        }),
      )
      .expect(201);
    const walking = await client
      .post("/api/activities")
      .send(
        activityPayload({
          activityType: "walking",
          startedAt: "2026-12-20T10:00:00+08:00",
          durationMinutes: 30,
        }),
      )
      .expect(201);
    const legacyUnknown = await client
      .post("/api/activities")
      .send(
        activityPayload({
          activityType: "running",
          startedAt: "2026-12-20T11:00:00+08:00",
          durationMinutes: 20,
        }),
      )
      .expect(201);

    // Simulate rows written by older backends: energy columns all NULL together
    // (database CHECK), and one row with an activity code no longer supported.
    await withDb(async (db) => {
      await db.query(
        `UPDATE diet.activity_logs
            SET estimated_energy_kcal = NULL,
                estimation_method = NULL,
                met_value = NULL,
                weight_kg = NULL,
                calculation_version = NULL
          WHERE id = ANY($1::uuid[])`,
        [[cycling.body.id, walking.body.id, legacyUnknown.body.id]],
      );
      await db.query(
        `UPDATE diet.activity_logs
            SET activity_code = 'legacy_unknown', activity_name = '旧版运动'
          WHERE id = $1`,
        [legacyUnknown.body.id],
      );
    });

    const listed = await listActivities(client);
    expect(listed.map((activity) => activity.id)).toEqual([
      cycling.body.id,
      walking.body.id,
      legacyUnknown.body.id,
    ]);
    // 骑行 6.8 × 60 × (40/60) = 272；步行 3.5 × 60 × 0.5 = 105；未知类型 NULL。
    expect(listed.map((activity) => activity.estimatedEnergyKcal)).toEqual([
      272, 105, null,
    ]);
    expect(listed.map((activity) => activity.estimationMethod)).toEqual([
      "met_estimate_v1",
      "met_estimate_v1",
      null,
    ]);
    expect(listed[2]).toMatchObject({
      activityType: null,
      activityName: "旧版运动",
      estimatedEnergyKcal: null,
      estimationMethod: null,
    });

    // The report resolves the same legacy rows, leaving the unknown one out of
    // the known sum instead of counting it as 0 kcal.
    const report = await client
      .get("/api/reports")
      .query({ period: "week", anchor: date })
      .expect(200);
    expect(report.body.activity).toEqual({
      activitySessions: 3,
      activityMinutes: 90,
      activityDays: 1,
      activityEnergyKcalKnown: 377,
    });
    const day = report.body.daily.find(
      (point: { date: string }) => point.date === date,
    );
    expect(day).toMatchObject({
      activitySessions: 3,
      activityMinutes: 90,
      activityEnergyKcalKnown: 377,
    });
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
