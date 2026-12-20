# 架构与关键决定

## 目标与范围

第一版只解决一条主链路：用户在浏览器里记下一餐（可估填份量），保存后刷新仍能按日查看。照片识别、运动记录和报表使用同一批表和会话边界，但不在本版本实现。

## 运行结构

```text
Vue 3 (Vite)
  └─ /api 相对路径
       └─ Express + TypeScript
            ├─ 会话解析（Cookie → SHA-256 → diet.sessions）
            ├─ zod 校验与字段错误
            ├─ 餐食服务（事务、营养快照、按日查询）
            └─ PrismaClient（进程级单例）
                 └─ Supabase PostgreSQL · schema diet
```

- 开发期 Vite 5173 把 `/api` 代理到 Express 3000。
- 部署期同域反向代理转发 `/api`，前端不需要知道后端地址。
- PrismaClient 在 `src/db.ts` 中复用；开发热重载时缓存到 `globalThis`，避免连接池膨胀。

## 身份边界

第一版没有账号系统，使用匿名会话：

1. 服务器生成 `diet_<32 字节 base64url>` 令牌。
2. 浏览器只通过 `HttpOnly` Cookie 携带令牌。
3. 数据库只存 `SHA-256(token)` 十六进制摘要、过期时间和 `last_seen_at`。
4. 没有有效会话时，在**一个事务**内创建 `users` 行和 `sessions` 行。
5. Cookie 有效时恢复原用户；客户端不能提交或覆盖 `user_id`。
6. 会话 30 天过期；过期会话在读取时删除并按未授权处理。

这样即使数据库内容泄露，也不能直接还原可用的 Cookie 令牌。清除 Cookie 会得到新的匿名身份，这是第一版的明确限制。

## 餐食写入

`POST /api/meals` 的流程：

1. zod 解析请求，拒绝未知字段（包括伪造的 `userId`）。
2. 开启 Prisma 事务。
3. 一次性取回本餐引用的所有食物；缺失的 `foodId` 汇总为字段错误。
4. 生成每条明细的快照：食物名、克数/说明、营养来源和四项营养值。
5. 插入 `meal_logs`，再插入全部 `meal_items`。
6. 读回完整餐食并映射为 camelCase DTO。

任一步失败都会回滚，不会留下“有餐无明细”或“部分明细”的数据。

营养规则：

- 只有“存在食物引用”且“存在克数”时才计算：`每 100g 值 × 克数 / 100`，四舍五入到两位小数。
- 食物本身缺少某项营养时，该项保持 `NULL`。
- 自定义食物不猜营养，四项营养和 `nutrition_source` 都为 `NULL`。
- 只有份量说明、没有克数时同样不计算。
- 数据库 CHECK 约束保证 `portion_grams > 0`、非 NaN、以及“营养来源为空时营养值必须全空”。

## 按日查询

`GET /api/meals?date=YYYY-MM-DD`：

1. 从会话用户读取 `time_zone`。
2. 用 Luxon 把本地日期转成半开 UTC 区间 `[本地午夜, 次日本地午夜)`。
3. 查询条件同时限定 `user_id` 和 `eaten_at >= start AND eaten_at < end`。
4. 按 `eaten_at, created_at` 升序返回。

使用半开区间而不是 `BETWEEN`，避免午夜整点被重复计入相邻两天。Luxon 会正确处理夏令时，例如 23 小时或 25 小时的本地日；单元测试覆盖了 `America/New_York` 的春季和秋季切换。

## 数据模型与迁移

线上库以实际 Supabase `diet` schema 为基线，本仓库不重建已有业务表：

- `db/schema.sql`：完整结构镜像，用于测试库和全新环境。
- `db/migrations/001_create_sessions.sql`：本版本新增的会话表。
- `diet._migrations`：迁移执行记录，只增不改。

`npm run db:migrate` 按文件名排序执行尚未记录的迁移，每个文件在独立事务中提交。测试库不走迁移历史，而是在每次测试开始时删除并重建 schema，再应用 `db/schema.sql`，保证测试结构等于基线。

所有表已启用 RLS。服务端使用数据库所有者/服务角色连接；由于没有 policy，匿名 key 无法直接读写，业务访问必须经过 Express。多用户隔离在应用层由 `user_id` 条件保证，并有集成测试覆盖。

## 错误模型

- `ApiError` 携带 HTTP 状态、稳定 `code`、可选 `fields`。
- zod 校验错误转换成 `{ "items.0.portionGrams": "..." }` 形式的字段定位。
- 每个请求生成 `requestId`，写入响应头和错误体；未知错误只向客户端返回通用消息，详细堆栈留在服务端日志。
- 401 与 422 明确区分“没有身份”和“输入不合法”。

## 测试策略

- 单元测试：zod 规则、营养计算与舍入、空营养、自定义食物、时区边界、夏令时、日期合法性、令牌摘要。
- 集成测试：真实 PostgreSQL 16 测试库，覆盖会话生命周期、Cookie 属性、事务回滚、字段错误、跨用户隔离、本地日边界、刷新后一致性。
- 不使用 SQLite 或 mock 数据库，因为目标行为依赖 PostgreSQL 的 `timestamptz`、numeric、CHECK 约束和事务语义。
- 浏览器验收：保存午餐 → 刷新 → 仍能看到明细。前端已手动走通，并在 README 中保留可重复步骤。

## 部署注意

- 生产必须使用 HTTPS，并设置 `COOKIE_SECURE=true`（或 `NODE_ENV=production`）。
- `DATABASE_URL`、`DB_SCHEMA` 只放在后端环境变量；前端不接触数据库凭证。
- 反向代理需保留 `X-Forwarded-*`，Express 已设置 `trust proxy`。
- 健康检查使用 `GET /api/health`，数据库断开时返回 503。
- 数据库连接使用 Supabase Session pooler；常驻进程只创建一个 PrismaClient。

## 后续扩展点

- 照片识别：`food_recognition_drafts` 已存在，`meal_logs.recognition_draft_id` 预留关联；识别结果仍需用户确认份量后走同一个保存入口。
- 运动记录：`activity_logs` 已存在，独立于餐食事务。
- 报表：基于 `meal_items` 营养快照聚合，不回算历史数据。
- 账号体系：可在匿名用户上增加登录绑定，并把 `sessions.user_id` 迁移到正式账号。
