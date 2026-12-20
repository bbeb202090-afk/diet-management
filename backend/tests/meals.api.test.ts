import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

// Start a backend using a disposable database before running this suite.
const base = 'http://127.0.0.1:3001';
const date = '2026-12-20';
const eatenAt = date + 'T12:15:00+08:00';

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
  return res.body as unknown[];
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
});
