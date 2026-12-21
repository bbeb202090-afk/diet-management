import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

// Start a backend using a disposable database before running this suite.
const base = process.env.TEST_API_BASE ?? 'http://127.0.0.1:3001';
const databaseUrl =
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:55432/diet_test';
const date = '2026-12-20';
const eatenAt = date + 'T12:15:00+08:00';

type MealItemBody = {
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
};

type MealBody = {
  id: string;
  mealType: string;
  eatenAt: string;
  createdAt: string;
  items: MealItemBody[];
};

async function newSession() {
  const client = request.agent(base);
  const res = await client.post('/api/session').send({});
  expect([200, 201, 204]).toContain(res.status);
  expect(res.headers['set-cookie']).toBeTruthy();
  return client;
}

function lunch(name: string) {
  return {
    mealType: 'lunch',
    eatenAt,
    items: [
      { name, portionGrams: 120 },
      { name: name + '-小菜', portionNote: '半份' }
    ]
  };
}

async function meals(client: Awaited<ReturnType<typeof newSession>>) {
  const res = await client.get('/api/meals').query({ date }).expect(200);
  expect(Array.isArray(res.body)).toBe(true);
  return res.body as MealBody[];
}

async function foodsByName() {
  const res = await request(base).get('/api/foods').expect(200);
  const list = res.body as Array<{ id: string; name: string }>;
  return new Map(list.map((food) => [food.name, food]));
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

describe('饮食记录 HTTP 接口', () => {
  it('食物列表返回 JSON 数组，允许空库', async () => {
    const res = await request(base).get('/api/foods').expect(200).expect('Content-Type', /json/);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('保存一餐两条明细，可再次读取；另一个会话看不到', async () => {
    const alice = await newSession();
    const bob = await newSession();
    const name = '测试米饭-' + randomUUID();
    await alice.post('/api/meals').send(lunch(name)).expect(201);
    const saved = await meals(alice);
    expect(saved).toHaveLength(1);
    // Use exact JSON string values, independent of the DTO field naming convention.
    expect(JSON.stringify(saved[0])).toContain(JSON.stringify(name));
    expect(JSON.stringify(saved[0])).toContain(JSON.stringify(name + '-小菜'));
    expect(await meals(bob)).toEqual([]);
  });

  it('第二条明细为负克数时整餐被拒绝，当天记录仍为空', async () => {
    const client = await newSession();
    const payload = {
      ...lunch('边界米饭'),
      items: [{ name: '米饭', portionGrams: 120 }, { name: '小菜', portionGrams: -1 }]
    };
    await client.post('/api/meals').send(payload).expect(422);
    expect(await meals(client)).toEqual([]);
  });

  it('空明细不能创建一餐', async () => {
    const client = await newSession();
    await client.post('/api/meals').send({ ...lunch('空餐'), items: [] }).expect(422);
    expect(await meals(client)).toEqual([]);
  });

  it('没有会话不能读取私人记录', async () => {
    await request(base).get('/api/meals').query({ date }).expect(401);
  });

  it('自定义食物由 Fake 文本 Agent 估算营养，标记 text_agent 且按克数缩放', async () => {
    const client = await newSession();
    const res = await client
      .post('/api/meals')
      .send({
        mealType: 'lunch',
        eatenAt,
        items: [
          // FakeTextAgent 表：米线 110 kcal / 2.2P / 24.5C / 0.4F per 100g
          { name: '米线', portionGrams: 120 },
          // 只有份量说明、无克数：Fake 默认按 100g 估算（150/8/15/6）
          { name: '神秘小菜', portionNote: '半份' }
        ]
      })
      .expect(201);

    const [noodles, side] = (res.body as MealBody).items;
    expect(noodles).toMatchObject({
      foodId: null,
      foodName: '米线',
      portionGrams: 120,
      portionNote: null,
      nutritionSource: 'text_agent',
      energyKcal: 132,
      proteinG: 2.64,
      carbsG: 29.4,
      fatG: 0.48
    });
    expect(side).toMatchObject({
      foodId: null,
      foodName: '神秘小菜',
      portionGrams: null,
      portionNote: '半份',
      nutritionSource: 'text_agent',
      energyKcal: 150,
      proteinG: 8,
      carbsG: 15,
      fatG: 6
    });

    // 重新读取时同样的估值已落库。
    const saved = (await meals(client)).find((meal) => meal.id === res.body.id);
    expect(saved?.items).toEqual(res.body.items);
  });

  it('食物库引用按每 100g 计算；食物库营养为空的条目交给文本 Agent 估算', async () => {
    const client = await newSession();
    const foods = await foodsByName();
    const rice = foods.get('米饭');
    expect(rice).toBeTruthy();

    // 插入一条营养四项全空的食物（与线上“测试食物”一致）。
    const unknownFoodId = randomUUID();
    const unknownName = '无营养资料-' + randomUUID().slice(0, 8);
    await withDb(async (db) => {
      await db.query(
        `INSERT INTO diet.foods (id, name, source_name)
         VALUES ($1, $2, '测试')`,
        [unknownFoodId, unknownName]
      );
    });

    try {
      const res = await client
        .post('/api/meals')
        .send({
          mealType: 'lunch',
          eatenAt,
          items: [
            { foodId: rice!.id, name: '米饭', portionGrams: 120 },
            { foodId: unknownFoodId, portionGrams: 120 }
          ]
        })
        .expect(201);

      const [riceItem, unknownItem] = (res.body as MealBody).items;
      expect(riceItem).toMatchObject({
        foodId: rice!.id,
        foodName: '米饭',
        nutritionSource: 'food_reference',
        energyKcal: 139.2,
        proteinG: 3.12,
        carbsG: 31.08,
        fatG: 0.36
      });
      // 食物库没有营养时不本地猜：调用 Fake Agent，名称不在表里时用默认 150 kcal/100g。
      expect(unknownItem).toMatchObject({
        foodId: unknownFoodId,
        foodName: unknownName,
        portionGrams: 120,
        nutritionSource: 'text_agent',
        energyKcal: 180,
        proteinG: 9.6,
        carbsG: 18,
        fatG: 7.2
      });
    } finally {
      // 清理临时食物，避免污染共享测试库的食物列表（meal.spec.ts 依赖选项顺序）。
      await withDb(async (db) => {
        await db.query('DELETE FROM diet.foods WHERE id = $1', [unknownFoodId]);
      });
    }
  });

  it('文本 Agent 失败或超时：手动记餐返回可重试的 502/504 且不写入半成品', async () => {
    const client = await newSession();
    const before = await meals(client);
    const payload = {
      mealType: 'lunch' as const,
      eatenAt,
      items: [{ name: '米线', portionGrams: 120 }]
    };

    const failed = await client
      .post('/api/meals')
      .set('x-test-text', 'fail')
      .send(payload)
      .expect(502);
    expect(failed.body.error.code).toBe('AGENT_FAILED');
    expect(failed.body.error.retryable).toBe(true);
    expect(failed.body.error.message).toMatch(/重试/);
    expect(await meals(client)).toHaveLength(before.length);

    const timedOut = await client
      .post('/api/meals')
      .set('x-test-text', 'timeout')
      .send(payload)
      .expect(504);
    expect(timedOut.body.error.code).toBe('AGENT_TIMEOUT');
    expect(timedOut.body.error.retryable).toBe(true);
    expect(await meals(client)).toHaveLength(before.length);

    // 失败后可直接重试成功。
    const retried = await client.post('/api/meals').send(payload).expect(201);
    expect((retried.body as MealBody).items[0]).toMatchObject({
      nutritionSource: 'text_agent',
      energyKcal: 132
    });
    expect(await meals(client)).toHaveLength(before.length + 1);
  });

  it('食物库引用不调用文本 Agent：带 fail 信号仍能保存成功', async () => {
    const client = await newSession();
    const foods = await foodsByName();
    const rice = foods.get('米饭');
    expect(rice).toBeTruthy();
    const res = await client
      .post('/api/meals')
      .set('x-test-text', 'fail')
      .send({
        mealType: 'lunch',
        eatenAt,
        items: [{ foodId: rice!.id, portionGrams: 100 }]
      })
      .expect(201);
    expect((res.body as MealBody).items[0]).toMatchObject({
      nutritionSource: 'food_reference',
      energyKcal: 116
    });
  });
});

describe('餐食读取与修改 HTTP 接口', () => {
  it('GET /api/meals/:id 只返回本人餐食；他人或不存在返回 404，非法 UUID 返回 422', async () => {
    const alice = await newSession();
    const bob = await newSession();
    const name = '读取测试-' + randomUUID().slice(0, 8);
    const created = await alice.post('/api/meals').send(lunch(name)).expect(201);
    const id = created.body.id as string;

    const fetched = await alice.get(`/api/meals/${id}`).expect(200);
    expect(fetched.body).toEqual(created.body);

    const stolen = await bob.get(`/api/meals/${id}`).expect(404);
    expect(stolen.body.error).toMatchObject({
      code: 'MEAL_NOT_FOUND',
      message: '餐食不存在'
    });

    const missing = await alice.get(`/api/meals/${randomUUID()}`).expect(404);
    expect(missing.body.error.code).toBe('MEAL_NOT_FOUND');

    const invalid = await alice.get('/api/meals/not-a-uuid').expect(422);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
    expect(invalid.body.error.fields).toHaveProperty('id');

    await request(base).get(`/api/meals/${id}`).expect(401);
    await request(base).patch(`/api/meals/${id}`).send({}).expect(401);
  });

  it('PATCH /api/meals/:id 整餐替换：已有明细按 id 原地更新，新明细新增，缺失明细删除', async () => {
    const client = await newSession();
    const foods = await foodsByName();
    const rice = foods.get('米饭');
    expect(rice).toBeTruthy();

    const created = await client
      .post('/api/meals')
      .send({
        mealType: 'lunch',
        eatenAt,
        items: [
          { name: '米线', portionGrams: 120 },
          { name: '另外小菜', portionNote: '一小份' }
        ]
      })
      .expect(201);
    const original = created.body as MealBody;
    const noodles = original.items[0]!;
    expect(noodles.energyKcal).toBe(132);

    const newEatenAt = date + 'T18:40:00+08:00';
    const updated = await client
      .patch(`/api/meals/${original.id}`)
      .send({
        mealType: 'dinner',
        eatenAt: newEatenAt,
        items: [
          // 保留原明细 id：把自定义米线改成 200 克，并按 Agent 重新估值
          { id: noodles.id, name: '米线', portionGrams: 200 },
          // 新增一条食物库明细
          { foodId: rice!.id, portionGrams: 100 }
        ]
      })
      .expect(200);

    const meal = updated.body as MealBody;
    expect(meal.id).toBe(original.id);
    expect(meal.mealType).toBe('dinner');
    expect(meal.eatenAt).toBe(new Date(newEatenAt).toISOString());
    expect(meal.items).toHaveLength(2);

    const [updatedNoodles, addedRice] = meal.items;
    expect(updatedNoodles).toMatchObject({
      id: noodles.id,
      foodName: '米线',
      portionGrams: 200,
      nutritionSource: 'text_agent',
      energyKcal: 220,
      proteinG: 4.4,
      carbsG: 49,
      fatG: 0.8
    });
    expect(addedRice).toMatchObject({
      foodId: rice!.id,
      foodName: '米饭',
      portionGrams: 100,
      nutritionSource: 'food_reference',
      energyKcal: 116,
      proteinG: 2.6
    });
    expect(addedRice!.id).not.toBe(noodles.id);
    // 原来那条“另外小菜”未出现在请求里，已被删除。
    expect(meal.items.some((item) => item.foodName === '另外小菜')).toBe(false);

    // GET 与按日期列表都能读回修改后的快照，且只出现一次。
    const fetched = await client.get(`/api/meals/${original.id}`).expect(200);
    expect(fetched.body).toEqual(updated.body);
    const dayMeals = (await meals(client)).filter((item) => item.id === original.id);
    expect(dayMeals).toHaveLength(1);
    expect(dayMeals[0]!.mealType).toBe('dinner');
  });

  it('PATCH 省略明细 id 时：同 foodId 的既有明细原地更新，改为新食物/自定义则重算营养', async () => {
    const client = await newSession();
    const foods = await foodsByName();
    const rice = foods.get('米饭');
    expect(rice).toBeTruthy();

    const created = await client
      .post('/api/meals')
      .send({
        mealType: 'lunch',
        eatenAt,
        items: [{ foodId: rice!.id, portionGrams: 100 }]
      })
      .expect(201);
    const original = created.body as MealBody;
    const riceItem = original.items[0]!;
    expect(riceItem.nutritionSource).toBe('food_reference');

    // 不改 id，只把同 foodId 的克数改成 150：应更新原明细行（id 不变）。
    const resized = await client
      .patch(`/api/meals/${original.id}`)
      .send({
        mealType: 'lunch',
        eatenAt,
        items: [{ foodId: rice!.id, portionGrams: 150 }]
      })
      .expect(200);
    const resizedRice = (resized.body as MealBody).items[0]!;
    expect(resizedRice.id).toBe(riceItem.id);
    expect(resizedRice.energyKcal).toBe(174);

    // 改成自定义食物并带上原 id：保留行 id，但营养来源变为 text_agent。
    const swapped = await client
      .patch(`/api/meals/${original.id}`)
      .send({
        mealType: 'lunch',
        eatenAt,
        items: [{ id: resizedRice.id, name: '米线', portionGrams: 120 }]
      })
      .expect(200);
    expect((swapped.body as MealBody).items[0]).toMatchObject({
      id: riceItem.id,
      foodId: null,
      foodName: '米线',
      nutritionSource: 'text_agent',
      energyKcal: 132
    });
  });

  it('PATCH 校验：不存在的明细 id、重复 id、缺食物/缺份量、多余字段与空明细均 422 且不修改', async () => {
    const client = await newSession();
    const foods = await foodsByName();
    const rice = foods.get('米饭');
    expect(rice).toBeTruthy();
    const created = await client
      .post('/api/meals')
      .send({
        mealType: 'lunch',
        eatenAt,
        items: [{ name: '米线', portionGrams: 120 }]
      })
      .expect(201);
    const original = created.body as MealBody;

    const foreignId = randomUUID();
    const cases: Array<{ body: Record<string, unknown>; field: string }> = [
      {
        body: {
          mealType: 'lunch',
          eatenAt,
          items: [{ id: foreignId, name: '米线', portionGrams: 100 }]
        },
        field: 'items.0.id'
      },
      {
        body: {
          mealType: 'lunch',
          eatenAt,
          items: [
            { id: original.items[0]!.id, name: '米线', portionGrams: 100 },
            { id: original.items[0]!.id, name: '米线', portionGrams: 150 }
          ]
        },
        field: 'items.1.id'
      },
      {
        body: {
          mealType: 'lunch',
          eatenAt,
          items: [{ portionGrams: 100 }]
        },
        field: 'items.0.name'
      },
      {
        body: {
          mealType: 'lunch',
          eatenAt,
          items: [{ name: '米线' }]
        },
        field: 'items.0.portionGrams'
      },
      {
        body: {
          mealType: 'lunch',
          eatenAt,
          items: [{ name: '米线', portionGrams: 100, energyKcal: 1 }]
        },
        field: 'energyKcal'
      },
      {
        body: { mealType: 'lunch', eatenAt, items: [] },
        field: 'items'
      }
    ];

    for (const { body, field } of cases) {
      const res = await client.patch(`/api/meals/${original.id}`).send(body).expect(422);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.fields).toHaveProperty(field);
    }

    // 不存在的 foodId 同样 422 且整餐保持原样。
    const missingFood = await client
      .patch(`/api/meals/${original.id}`)
      .send({
        mealType: 'lunch',
        eatenAt,
        items: [{ foodId: randomUUID(), portionGrams: 100 }]
      })
      .expect(422);
    expect(missingFood.body.error.fields).toHaveProperty('items.0.foodId');

    const unchanged = await client.get(`/api/meals/${original.id}`).expect(200);
    expect(unchanged.body).toEqual(original);
  });

  it('他人不能读取或修改我的餐食（404），PATCH 非法 UUID 返回 422', async () => {
    const alice = await newSession();
    const bob = await newSession();
    const created = await alice
      .post('/api/meals')
      .send({
        mealType: 'lunch',
        eatenAt,
        items: [{ name: '米线', portionGrams: 120 }]
      })
      .expect(201);
    const id = created.body.id as string;

    const updateBody = {
      mealType: 'dinner',
      eatenAt,
      items: [{ name: '米饭', portionGrams: 100 }]
    };
    const stolen = await bob.patch(`/api/meals/${id}`).send(updateBody).expect(404);
    expect(stolen.body.error).toMatchObject({
      code: 'MEAL_NOT_FOUND',
      message: '餐食不存在'
    });

    const invalid = await alice
      .patch('/api/meals/not-a-uuid')
      .send(updateBody)
      .expect(422);
    expect(invalid.body.error.fields).toHaveProperty('id');

    const unchanged = await alice.get(`/api/meals/${id}`).expect(200);
    expect(unchanged.body).toEqual(created.body);
  });

  it('修改时文本 Agent 失败/超时返回可重试的 502/504，原餐食保持不变', async () => {
    const client = await newSession();
    const created = await client
      .post('/api/meals')
      .send({
        mealType: 'lunch',
        eatenAt,
        items: [{ name: '米线', portionGrams: 120 }]
      })
      .expect(201);
    const original = created.body as MealBody;
    const updateBody = {
      mealType: 'dinner',
      eatenAt,
      items: [{ id: original.items[0]!.id, name: '另一份米线', portionGrams: 200 }]
    };

    const failed = await client
      .patch(`/api/meals/${original.id}`)
      .set('x-test-text', 'fail')
      .send(updateBody)
      .expect(502);
    expect(failed.body.error.code).toBe('AGENT_FAILED');
    expect(failed.body.error.retryable).toBe(true);

    const timedOut = await client
      .patch(`/api/meals/${original.id}`)
      .set('x-test-text', 'timeout')
      .send(updateBody)
      .expect(504);
    expect(timedOut.body.error.code).toBe('AGENT_TIMEOUT');
    expect(timedOut.body.error.retryable).toBe(true);

    const unchanged = await client.get(`/api/meals/${original.id}`).expect(200);
    expect(unchanged.body).toEqual(original);

    // 去掉失败信号后同一修改可以成功。
    const updated = await client
      .patch(`/api/meals/${original.id}`)
      .send(updateBody)
      .expect(200);
    expect(updated.body as MealBody).toMatchObject({
      mealType: 'dinner',
      items: [
        {
          id: original.items[0]!.id,
          foodName: '另一份米线',
          portionGrams: 200,
          nutritionSource: 'text_agent',
          energyKcal: 220
        }
      ]
    });
  });
});
