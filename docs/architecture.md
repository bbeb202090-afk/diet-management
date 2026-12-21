# 架构与关键决定

## 目标与范围

系统以“匿名会话 → 记一餐 → 营养快照 → 按日回看”为主链路，在同一批表和会话边界上提供：照片识别草稿确认、运动记录与联合报告、困扰分析与一周计划、未知食物营养估算，以及已添加餐食的修改。模型调用统一通过 `backend/src/agents/` 下的接口进行；当前运行时只接入固定 Fake 实现，真实模型适配器尚未实现。

## 运行结构

```text
Vue 3 (Vite)
  └─ /api 相对路径
       └─ Express + TypeScript
            ├─ 会话解析（Cookie → SHA-256 → diet.sessions）
            ├─ zod 校验与字段错误
            ├─ 餐食服务（food_reference / 文本 Agent 营养估算、事务、营养快照、
            │            按日查询、整餐替换修改）
            ├─ 草稿服务（视觉 Agent 提议候选、确认事务与幂等）
            ├─ 报告/困扰/计划服务（共享 TextAgent 任务）
            └─ PrismaClient（进程级单例）
                 └─ Supabase PostgreSQL · schema diet
```

- 开发期 Vite 5173 把 `/api` 代理到 Express 3000；E2E 用 Vite 5174 代理到测试后端 3001。
- 部署期同域反向代理转发 `/api`，前端不需要知道后端地址。
- PrismaClient 在 `src/db.ts` 中复用；开发热重载时缓存到 `globalThis`，避免连接池膨胀。

## 身份边界

系统没有账号系统，使用匿名会话：

1. 服务器生成 `diet_<32 字节 base64url>` 令牌。
2. 浏览器只通过 `HttpOnly` Cookie 携带令牌。
3. 数据库只存 `SHA-256(token)` 十六进制摘要、过期时间和 `last_seen_at`。
4. 没有有效会话时，在**一个事务**内创建 `users` 行和 `sessions` 行。
5. Cookie 有效时恢复原用户；客户端不能提交或覆盖 `user_id`。
6. 会话 30 天过期；过期会话在读取时删除并按未授权处理。

这样即使数据库内容泄露，也不能直接还原可用的 Cookie 令牌。清除 Cookie 会得到新的匿名身份，这是明确的限制。

## 餐食写入与修改

### `POST /api/meals`

1. zod 解析请求（`mealInputSchema`），拒绝未知字段（包括伪造的 `userId`、`energyKcal`、`nutritionSource` 等）。
2. 一次性取回本餐引用的所有食物；缺失的 `foodId` 汇总为字段错误（422）。
3. 在**写事务之外**调用 `resolveMealItems`（`backend/src/services/meal-nutrition.ts`）生成全部明细的营养快照：
   - 先用 `buildMealItems` 计算食物库引用可得的 `food_reference` 值；
   - 对仍为 `nutritionSource === null` 的明细并行调用共享 `TextAgent`（`task: "food_nutrition"`，提示词版本 `food-nutrition/v2`，每条 8 秒超时）；Agent 只分析食物，返回每 100g 营养和（无克数时）`estimatedGrams`，校验严格输出 schema 后由后端 `calculateNutritionFromAnalysis` 按 `克数 / 100` 换算整份营养，写入 `nutritionSource: "text_agent"`；
   - 任一 Agent 调用失败、超时或输出非法时整次请求失败（502/504，可重试），不写任何数据，也不存在本地兜底猜测。
4. 开启 Prisma 事务，插入 `meal_logs`（`source: "manual"`）与全部 `meal_items`。
5. 读回完整餐食并映射为 camelCase DTO。

任一步失败都会回滚，不会留下“有餐无明细”或“部分明细”的数据；模型调用期间不持有数据库事务或行锁。

### `GET /api/meals/:id` 与 `PATCH /api/meals/:id`

- `GET /api/meals/:id` 只返回当前会话用户的一条餐食快照；不存在或属于他人返回 `404 MEAL_NOT_FOUND`，非法 UUID 返回 422。
- `PATCH /api/meals/:id` 是**整餐替换**（`mealUpdateInputSchema`：`mealType`、`eatenAt`、`items`，每条明细可带可选 `id`）：
  1. 先按 `id + user_id` 读取原餐食；不存在或不属于当前用户返回 404。
  2. 校验请求中的明细 `id` 属于该餐食且不重复（422 字段 `items.N.id`）。分配规则：显式 `id` 优先；未带 `id` 的明细按相同 `foodId` 匹配第一条尚未占用的旧明细；其余视为新增。
  3. 取回请求引用的食物（缺失 `foodId` 返回 422），并在事务之外用 `resolveMealItems` **重新解析全部明细营养**（改克数、换食物或改成自定义都会重算）。
  4. 事务内：删除未引用的旧明细；对已匹配行执行 `update`（更新名称、份量、营养快照与 `position`，保留原明细行 `id` 以及拍照确认写入的 `food_group`、`cooking_style`、`source_candidate_id`）；新明细 `create`；更新 `meal_logs.meal_type` 与 `eaten_at`，**不修改** `source` 与 `recognition_draft_id`。
  5. 返回 `200` 与更新后的餐食 DTO。
- Agent 失败/超时返回可重试的 `502 AGENT_FAILED` / `504 AGENT_TIMEOUT`，原餐食保持不变。

### 草稿确认 `POST /api/meal-drafts/:id/confirm`

- 请求只接受候选引用与份量等字段，夹带营养字段被 strict zod 以 422 拒绝。
- 在事务外先对 owned + `ready` + 未过期草稿预检候选/食物，并调用 `resolveMealItems` 预解析营养；随后事务内对草稿行 `SELECT ... FOR UPDATE` 复核归属、状态与过期，若预检未解析（例如预检后才变为 ready）再在锁内解析。
- 复制已有匹配与幂等逻辑：一个草稿最多生成一餐，重复确认返回同一餐食；营养估算失败不改变草稿状态，可重试确认。
- 确认写入的餐食 `source = "photo"` 并关联 `recognition_draft_id`；确认后的餐食仍可通过 `PATCH /api/meals/:id` 修改，修改不改变这两个字段。

### 营养规则

- 食物库引用（`foodId` + `portionGrams`，且食物至少一项营养非 `null`）：`nutritionSource = "food_reference"`，按 `每 100g 值 × 克数 / 100` 计算并四舍五入到两位小数；食物库缺少的某一项营养保持 `NULL`。
- 自定义食物（`name`）、只有 `portionNote` 没有克数的食物库明细、或食物库营养四项全为 `null` 的明细：`nutritionSource = "text_agent"`。文本 Agent 只负责分析：输出每 100 克的 `kcalPer100g`（必填 0–1000）、`proteinGPer100g/carbsGPer100g/fatGPer100g`（可空 0–100）与 `estimatedGrams`（无克数时必填 0–10000）。后端 `calculateNutritionFromAnalysis` 负责计算：有 `portionGrams` 时用输入克数，否则用 `estimatedGrams`，按 `每 100 克值 × 克数 / 100` 换算并四舍五入到两位小数；Agent 实现内不做份量缩放。
- 后端不在本地猜测未知食物营养。Agent 失败（`AgentFailureError` 或输出非法，含无克数但 `estimatedGrams` 为 `null`）映射为 502 `AGENT_FAILED`，超时（`AgentTimeoutError`，8 秒）映射为 504 `AGENT_TIMEOUT`，均 `retryable: true`。
- 历史遗留的明细（旧版写入）可能仍是 `nutrition_source = NULL` 且四项营养全 `NULL`；读取与报告聚合保持 `NULL`，不按 0 计。数据库 CHECK 约束保证 `portion_grams > 0`、非 NaN、以及“营养来源为空时营养值必须全空”。

### 文本 Agent 与模型接入边界

- `TextAgentRequest` 是共享 `TextAgent` 的任务联合：`concern_analysis`（`concern-analysis/v1`）、`weekly_plan`（`weekly-plan/v1`）与 `food_nutrition`（`food-nutrition/v2`），各自有独立系统提示词、结构化输入和 strict zod 输出 schema。
- 当前 `createRuntimeDependencies()` 只接受并接入 `fake` provider（`VISION_PROVIDER=fake`、`REPORT_PROVIDER=fake`、`TEXT_PROVIDER=fake`）；`NODE_ENV=production` 下使用 fake 默认直接报错，仅在显式设置 `ALLOW_FAKE_AGENTS_IN_PRODUCTION=true` 的知情演示部署中允许并打印警告。真实视觉/报告/文字模型适配器尚未实现。
- `FakeTextAgent`（模型名 `fake-text-v1`）对营养任务只返回确定性每 100g 表和估算克数（按关键字匹配，未命中用默认 150 kcal/8g 蛋白/15g 碳水/6g 脂肪；输入没有克数时 `estimatedGrams` 返回 100，有克数时返回 `null`），不做份量缩放；并通过仅 Fake 读取的 `x-test-text: fail | timeout` 请求头模拟失败/超时。
- 日志只记录任务名与通用错误，不记录用户输入或食物名称。

## 按日查询

`GET /api/meals?date=YYYY-MM-DD`：

1. 从会话用户读取 `time_zone`。
2. 用 Luxon 把本地日期转成半开 UTC 区间 `[本地午夜, 次日本地午夜)`。
3. 查询条件同时限定 `user_id` 和 `eaten_at >= start AND eaten_at < end`。
4. 按 `eaten_at, created_at` 升序返回。

使用半开区间而不是 `BETWEEN`，避免午夜整点被重复计入相邻两天。Luxon 会正确处理夏令时，例如 23 小时或 25 小时的本地日。

## 数据模型与迁移

线上库以实际 Supabase `diet` schema 为基线，本仓库不重建已有业务表：

- `db/schema.sql`：完整结构镜像，用于全新测试库。
- `db/migrations/001_create_sessions.sql`：会话表。
- `db/migrations/002_photo_agent.sql`：拍照识别草稿、餐食明细照片字段与相关约束/索引。
- `db/migrations/003_concerns_and_plans.sql`：困扰、困扰分析、一周计划、计划项四张表及约束/索引/RLS。
- `db/migrations/004_demo_foods.sql`：幂等补齐 4 条演示食物（米饭、番茄炒蛋、苹果、鸡胸肉，固定 UUID 与 `backend/scripts/prepare-test-db.ts` 一致，`source_name = '演示食物库'`，按 `id` 或 `name` 去重）。
- `diet._migrations`：迁移执行记录，只增不改。

`npm run db:migrate` 按文件名排序执行尚未记录的迁移，每个文件在独立事务中提交。测试库由 `backend/scripts/prepare-test-db.ts` 准备：库不存在时先应用 `db/schema.sql`，随后对 `db/migrations` 中每个文件执行幂等 SQL（不使用迁移历史表），并按名称补种演示食物；脚本拒绝操作非 `diet_test` 的数据库。

所有表已启用 RLS。服务端使用数据库所有者/服务角色连接；由于没有 policy，匿名 key 无法直接读写，业务访问必须经过 Express。多用户隔离在应用层由 `user_id` 条件保证，并有 API/集成测试覆盖。

## 错误模型

- `ApiError` 携带 HTTP 状态、稳定 `code`、可选 `fields` 与 `retryable`。
- zod 校验错误转换成 `{ "items.0.portionGrams": "..." }` 形式的字段定位。
- 每个请求生成 `requestId`，写入响应头和错误体；未知错误只向客户端返回通用消息，详细堆栈留在服务端日志。
- 401 与 422 明确区分“没有身份”和“输入不合法”；餐食读取/修改不存在或跨会话返回 404 `MEAL_NOT_FOUND`；文本 Agent 失败/超时返回 502 `AGENT_FAILED` / 504 `AGENT_TIMEOUT`。

## 测试策略

- 真实链路 + 固定 Agent 替身：浏览器/Vite/独立 Express 进程/真实 PostgreSQL 全部走真实实现，只在启动测试后端时通过 `VISION_PROVIDER=fake`、`REPORT_PROVIDER=fake`、`TEXT_PROVIDER=fake` 注入 `FakeVisionAgent` / `FakeReportAgent` / `FakeTextAgent`，不调用外部模型、不写真实 API Key。
- API 测试（`npm run test:api`，`backend/tests/*.api.test.ts`）：真实 HTTP 与 `diet_test`，覆盖会话、手动记餐、食物库引用与文本 Agent 估值、Agent 失败/超时不写库且可重试、餐食读取与整餐替换修改（原位保留行 id 与拍照元数据）、草稿确认/幂等、运动记录、联合报告（含手动构造历史 NULL 明细验证未知缺口）、困扰与一周计划。
- 浏览器 E2E（`npm run test:e2e`，`frontend/e2e/`）：手动记餐回归、首页 → 记一餐 → 保存 → 返回列表 → 刷新持久化与首页统计、拍照记餐、修改餐食、修改不存在餐食、旧版后端 404 误报防护（mock `404 NOT_FOUND` 显示“餐食加载失败”并可重试）、记运动抽屉与联合报告、困扰 → 详情 → 计划全流程、日期与报告周期 URL 上下文、手机底部五项导航。
- 最近一次实测（测试库 `diet_test` + Fake Agents）：后端 `npm run typecheck` 通过；`npm run test:api` 5 个文件 52 条全部通过（8.09s）；前端 `npm run build` 通过；`npx playwright test e2e` 7 个文件 11 条全部通过（8.7s）。
- 不使用 SQLite 或 mock 数据库，因为目标行为依赖 PostgreSQL 的 `timestamptz`、numeric、CHECK 约束和事务语义。

## 部署注意

- 生产必须使用 HTTPS，并设置 `COOKIE_SECURE=true`（或 `NODE_ENV=production`）。
- `DATABASE_URL`、`DB_SCHEMA` 只放在后端环境变量；前端不接触数据库凭证。
- 反向代理需保留 `X-Forwarded-*`，Express 已设置 `trust proxy`。
- 健康检查使用 `GET /api/health`，数据库断开时返回 503。
- 数据库连接使用 Supabase Session pooler；常驻进程只创建一个 PrismaClient。
- 新增的 `004_demo_foods.sql` 需在线上库执行一次 `npm run db:migrate`；模型 provider 仍为 Fake（演示部署显式设置 `ALLOW_FAKE_AGENTS_IN_PRODUCTION=true`），真实模型联调未执行。

## 后续扩展点

- 真实模型适配器：在 `backend/src/agents/` 的 `VisionAgent` / `ReportAgent` / `TextAgent` 接口下接入真实提供方，继续复用各任务独立的提示词版本、strict zod 输出校验与 502/504 错误映射。
- 账号体系：可在匿名用户上增加登录绑定，并把 `sessions.user_id` 迁移到正式账号。
- 文本 Agent 目前只分析每 100g 营养（及无克数时的估算克数），整份换算统一在后端 `calculateNutritionFromAnalysis` 完成；估值作为快照保存，修改份量或食物时会重新调用 Agent，不保留历史估值版本（仅保存 `nutrition_source`）。
