# 第二版测试说明与最近一次执行记录

执行日期：2026-12-20。以下命令、文件与结果均为本仓库实际执行所得，所有改动保持未提交。

## 1. 测试隔离方式

第二版需要测试“拍照记餐 / 报告解读”两个 Agent 链路，但真实模型调用又慢、不稳定且需要密钥。因此采用“真实链路 + 固定 Agent 替身”的方式：

- **真实链路**：Playwright Chromium → Vite → 独立 Express 进程（`127.0.0.1:3001`）→ 真实 PostgreSQL 测试库（`diet_test`，`127.0.0.1:55432`）。会话 Cookie、multipart 上传、草稿确认事务、行锁、唯一约束、报告 SQL/聚合全部走真实实现。
- **只替换外部模型调用**：`backend/scripts/start-test-backend.ts` 在启动 Express 进程**之前**设置 `VISION_PROVIDER=fake`、`REPORT_PROVIDER=fake`、`COOKIE_SECURE=false` 等环境变量，再动态导入 `server.ts`；`createRuntimeDependencies()` 据此把 `FakeVisionAgent` / `FakeReportAgent` 注入 `createApp()`。
- **为什么不用 `vi.mock()`**：当测试通过 HTTP 访问一个已经启动的独立 Express 进程时，测试进程里的 `vi.mock()` 不会影响该进程。Agent 必须在后端进程启动时注入；`backend/scripts/check-test-backend.ts` 在 API 测试前请求 `/api/health`，确认 `vision`、`report` 都是 `fake-*` 才继续运行。
- **测试库保护**：`backend/scripts/prepare-test-db.ts` 只允许操作数据库名 `diet_test`；已有库只跑幂等迁移（`db/migrations/*.sql`），全新库先应用 `db/schema.sql` 基线再补种 4 个固定 ID 的演示食物（米饭/番茄炒蛋/苹果/鸡胸肉，米饭 UUID 保持不变以兼容既有手动 E2E 用例）。
- **真实密钥**：任何测试脚本、测试文件、前端代码和日志中都不写入真实 API Key；.env 仅保存在本机且不入库。

### 固定替身的确定性测试触发方式

| 场景 | 触发方式 | 固定行为 |
|---|---|---|
| 正常拍照识别 | `POST /api/meal-drafts` 上传 `tests/fixtures/meal.png` 或 `frontend/e2e/fixtures/meal.png` | 返回两条候选：`米饭 150g`、`番茄炒蛋 120g`，均按名称匹配食物库 |
| E2E 唯一标记 | 上传文件名包含 `e2e-<marker>` | 第二条候选变为 `小菜-e2e-<marker>` 80g（不匹配食物库），米饭仍匹配食物库 |
| 识别超时 | 请求头 `x-test-vision: timeout` | HTTP 504，`error.code=VISION_TIMEOUT`，`error.retryable=true`，message 含“重试” |
| 报告解读失败 | 请求头 `x-test-report: fail` | 报告仍 HTTP 200 并返回已算好的 `metrics`/`habits`；`narrative.status="unavailable"` |
| 空时段 | 新建会话直接查报告 | 不调用报告 Agent；`empty=true`，`narrative.status="empty"` |

## 2. 前置条件

- Node.js 22+（当前机器为 Node 20.20.2，项目脚本可运行；如遇 Vite 8 / Prisma 引擎要求建议升级）、npm。
- 本地 PostgreSQL 测试库：`npm run test:db:setup` 会检查/启动 `127.0.0.1:55432` 上的测试库并应用迁移。可通过环境变量 `TEST_DATABASE_URL` 指向已有测试库（脚本只接受库名 `diet_test`）。
- 后端依赖：`cd backend && npm install`（新增了 `multer`、`@types/multer`；安装时使用了 `--legacy-peer-deps` 规避既有 `@vitest/coverage-v8` 与 `vitest` 的 peer 冲突）。
- 前端依赖：`cd frontend && npm install`，以及 Playwright 浏览器（`npx playwright install chromium`，本机已安装）。
- 以下服务需要先启动并在测试期间保持运行：

| 服务 | 命令（各自独立终端/后台） | 地址 | 说明 |
|---|---|---|---|
| PostgreSQL 测试库 | `cd backend && npm run test:db:setup` | `127.0.0.1:55432` | 已有库只跑迁移；可重复执行 |
| 测试后端（固定 Agent） | `cd backend && npm run start:test` | `http://127.0.0.1:3001` | 不要用普通 `npm start` 跑 API/E2E，否则健康检查会失败 |
| 前端开发服务器 | `cd frontend && npm run dev:test` | `http://localhost:5174` | `frontend/scripts/dev-e2e.mjs`，把 `/api` 代理到 `http://127.0.0.1:3001`，`strictPort` |

`backend/package.json` 与 `frontend/package.json` 已提供以下命令：

| 位置 | 命令 | 作用 |
|---|---|---|
| backend | `npm run test:db:setup` | 确保测试库存在并应用 `db/schema.sql`/迁移、补种演示食物 |
| backend | `npm run start:test` | 以假 Agent 启动独立测试后端（`:3001`） |
| backend | `npm run check:test-backend` | 校验 `:3001` 健康且 Agent 为 `fake-*` |
| backend | `npm run test:api` | 先校验后端，再执行 `tests/**/*.api.test.ts`（verbose） |
| frontend | `npm run dev:test` | 启动 E2E 用前端（`:5174`，代理到 `:3001`） |
| frontend | `npm run test:e2e` | 执行 `e2e/` 下全部 Playwright 用例 |
| frontend | `npm run test:e2e:photo` | 只执行拍照记餐 E2E 用例 |
| frontend | `npm run build` | `vue-tsc -b && vite build` 类型检查与生产构建 |

可选环境变量：`TEST_DATABASE_URL`、`TEST_API_BASE`（默认 `http://127.0.0.1:3001`）、`E2E_BASE_URL`（默认 `http://localhost:5174/`）、`E2E_FRONTEND_PORT`。

## 3. 执行步骤（推荐顺序）

```powershell
# 1) 准备测试库（PostgreSQL 需已运行；脚本会检查/启动 55432）
cd D:\diet-management\backend
npm run test:db:setup

# 2) 启动独立测试后端（保持运行；看到“后端已启动：http://127.0.0.1:3001”）
npm run start:test

# 3) 另开终端启动前端（保持运行）
cd D:\diet-management\frontend
npm run dev:test

# 4) 另开终端运行 API 测试
cd D:\diet-management\backend
npm run test:api

# 5) 运行 Playwright E2E（会同时执行 3 个 spec）
cd D:\diet-management\frontend
npm run test:e2e
```

## 4. 最近一次实际执行结果

### 4.1 前端构建与类型检查

`cd frontend && npm run build`：通过，`vue-tsc -b` 无类型错误，`vite build` 成功输出 `dist/`。

`cd backend && npx tsc --noEmit`：退出码 0，无类型错误。

### 4.2 后端 HTTP/API 测试（`npm run test:api`）

`vitest.http.config.mts` 的 `include` 为 `['tests/**/*.api.test.ts']`，实际执行并发现 3 个测试文件、19 条测试，**全部通过**：

| 测试文件 | 通过数 | 覆盖要点 |
|---|---:|---|
| `backend/tests/nutrition-reports.api.test.ts` | 8 / 8 | 界定时区半开区间；week/month/year 具体指标数值（餐次、记录天数、完整天数、未知条数、覆盖率、已知热量/蛋白/碳水/脂肪合计）；拍照确认的文字份量记录保持 `NULL`；区间外餐食与其他用户餐食不计入；空时段 `empty=true` + `narrative.status="empty"`；报告 Agent 失败时仍 200 且统计不变、仅 `narrative.status="unavailable"`；自然语言只校验约定字段与 `metricKeys` 引用，不依赖措辞；未登录 401、非法 period 422 |
| `backend/tests/recognition-drafts.api.test.ts` | 6 / 6 | 固定图片 + 固定 Agent 创建草稿返回两条候选且未新增正式餐食；米饭 150→120g 确认后由第一版 `GET /api/meals?date=` 读回 120g 且按食物库重算营养（139.2 kcal / 3.12g 蛋白等）；同一草稿并发两次确认返回同一餐食 ID（200/201 各一），数据库只新增 1 餐 2 明细；A/B 会话隔离（B 读/确认 A 草稿均 404，A 仍可确认）；模拟识别超时 504 可重试且餐食数不变；确认请求夹带营养字段 422 拒绝 |
| `backend/tests/meals.api.test.ts` | 5 / 5 | 第一版手动记餐、按日查询、用户隔离、校验与未登录 401 回归 |

输出摘要：`Test Files 3 passed (3)`、`Tests 19 passed (19)`，耗时约 2.7s；开头输出 `[test-backend] ok: http://127.0.0.1:3001 (vision=fake-vision-v1, report=fake-report-v1)`。

### 4.3 前端 E2E（`npm run test:e2e`）

Playwright 实际执行 3 个测试文件 / 3 条测试，**全部通过**（约 2.4s）：

| 测试文件 | 结果 | 覆盖要点 |
|---|---|---|
| `frontend/e2e/meal.spec.ts` | 通过 | 既有手动记餐用例（保留未改） |
| `frontend/e2e/meal-persistence.spec.ts` | 通过 | 既有记录 120 克食物、刷新后仍可见用例（保留未改） |
| `frontend/e2e/photo-meal.spec.ts` | 通过 | 读取 `frontend/e2e/fixtures/meal.png`，以带唯一标记 `meal-e2e-<8位hex>.png` 上传 → 等待 `/api/meal-drafts` 201 与候选出现（草稿阶段列表无该餐）→ 将“候选 1 重量（克）”从 150 改为 120 → 点击“保存识别结果”等待 `/api/meal-drafts/:id/confirm` 201 → 当天 `article.meal-card` 中确认 `米饭 / 120 克 / 139 千卡` 与 `小菜-e2e-<marker> / 80 克 / 热量未知`（未匹配食物库保持未知）→ 刷新后仍可见 |

拍照 E2E 的定位全部基于角色、标签或可见文字，数据用随机 marker 保证不冲突：区域 `region "拍照记餐"`，标签 `照片餐别`、`拍照时间`、`餐食照片`、`候选 1 重量（克）`，按钮 `识别照片`、`保存识别结果`。

## 5. 失败与修复记录（本次实现过程中实际发生）

1. **报告测试初始 `year` 断言失败（测试数据错误，非实现缺陷）**：最初把“年份之外”的餐食写成 `2026-11-29T12:00:00+08:00`，该时间仍在 2026 年内，导致 year 比预期多 1 餐（7 餐 / 875 kcal）。改为真正的年边界外数据 `2025-12-31T23:59:59+08:00` 与 `2027-01-01T00:00:00+08:00` 后通过。
2. **新增拍照 UI 后既有 `meal.spec.ts` 报 strict mode violation**：`getByLabel('餐次早餐午餐晚餐加餐')` 同时匹配了手动表单的 `餐次` 下拉和拍照表单原标签“拍照餐次 + 选项”的可访问名称。将拍照表单标签改为 `照片餐别`（不含子串“餐次”）后解决；拍照表单其余标签/按钮也刻意避开既有用例使用的 `用餐时间`、`克数`（候选输入命名为“候选 N 重量（克）”）、`保存这一餐`（确认按钮为“保存识别结果”）。
3. **后端 `npx tsc --noEmit` 报 `Duplicate function implementation`**：`scripts/check-test-backend.ts` 与 `scripts/start-test-backend.ts` 都是无 import/export 的脚本，各自的顶层 `main()` 在同一个全局脚本作用域中冲突。两个文件末尾补 `export {};` 转为模块后类型检查通过。
4. **安装 `multer` 时 npm 报 `ERESOLVE`**：既有 `@vitest/coverage-v8@4.12` 与 `vitest@3.2.7` 的 peer 依赖不一致；使用 `npm install --legacy-peer-deps` 安装 `multer@2.5.0` 与 `@types/multer` 成功，未改动既有测试框架版本。
5. **测试库迁移首次执行报 `column "status" does not exist`**：`prepare-test-db.ts` 最初对已有库也整份执行了最新 `db/schema.sql`，其中新索引引用了尚未由迁移添加的列。改为检测 `diet.food_recognition_drafts` 是否存在：不存在（全新库）才执行基线；存在则只依次执行幂等迁移。之后 `npm run test:db:setup` 通过。

## 6. 硬边界对应的测试证据

| 边界 | 测试证据 |
|---|---|
| Agent 只提议、后端决定；模型不产出营养值 | 视觉/报告输出均用 strict zod；`recognition-drafts.api.test.ts` 断言候选对象不含 `energyKcal`/`foodId` 等字段；FakeVisionAgent 只回传菜名/估算克数/置信度 |
| 营养只来自食物库，不信任客户端数值 | 确认请求 `items[].energyKcal` 被 strict schema 以 422 拒绝；米饭 120g 的营养由后端按食物库重算为 139.2 kcal / 3.12g 蛋白 |
| 未知营养保持 `NULL`，不当 0 | `nutrition-reports.api.test.ts` 中拍照确认的“神秘汤”仅 `portionNote:"一碗"`，API 读回 `portionGrams/energyKcal/proteinG/carbsG/fatG/nutritionSource` 全为 `null`；周报 `itemsWithUnknownEnergy=1`、覆盖率 80%，已知热量合计只汇总已知项；全未知时合计为 `null` |
| 草稿不计入报告 | 报告中 Alice 有一个 `ready` 未确认草稿，week/month/year 的 `mealCount` 与营养合计均未包含它；拍照 E2E 也断言确认前当天餐卡不存在 |
| 一个草稿最多生成一餐 | 串行重复确认返回 200 同 ID；并发两次确认 200/201 同 ID，直连测试库断言 `meal_logs` 仅 1 行、`meal_items` 2 行；数据库对 `recognition_draft_id` 有唯一约束，确认事务 `SELECT ... FOR UPDATE` 锁草稿行 |
| 会话隔离 | 草稿：B 读/确认 A 的草稿均 404，A 仍能确认；报告：Bob 同周餐食不计入 Alice 报告；第一版手动测试保留匿名会话隔离回归 |
| 缺体重/未知活动消耗保持 `NULL` | 报告聚合中无活动记录时 `activitySessions=0`、`activityMinutes=0`、`activityEnergyKcalKnown=null`；当前测试数据未包含已写入的活动记录 |
| 周/月/年报共用同一查询和报告逻辑 | `reports.ts` 只通过 `getReportRange(period, anchor, timeZone)` 改变半开区间，之后统一调用 `computeReportAggregation`；测试对三个 period 使用同一份数据并断言具体数值（week: 527 kcal / 31.7g 蛋白 / 92.35g 碳水 / 3.65g 脂肪；month: 643 / 34.3 / 118.25 / 3.95；year: 759 / 36.9 / 144.15 / 4.25） |

## 7. 真实模型联调状态

**未执行。** 当前 `backend/src/agents/index.ts` 的 `createRuntimeDependencies()` 只接受 `VISION_PROVIDER=fake` 与 `REPORT_PROVIDER=fake`（生产环境使用 fake 会直接报错），真实的视觉模型适配器和报告模型适配器尚未实现，也没有在测试中调用任何外部模型。

- API 测试与 Playwright E2E 使用的全部是固定 Fake Agent；真实模型调用没有任何记录、日志或密钥写入仓库/前端。
- 真实联调必须作为单独的、显式开启的流程执行：使用独立的 provider 配置与本地环境变量（不入库、不打印），不复用 `scripts/start-test-backend.ts`，也不包含在 `npm run test:api` / `npm run test:e2e` 的默认路径中。
- 已提供的模型 API Key 未用于本次执行，且视为已暴露，建议轮换后再接入。

## 8. 尚未覆盖 / 后续事项

- 真实拍照识别与报告模型适配器、图片重编码/去 EXIF/最长边压缩、Supabase 私有存储、限流尚未落地；目前使用本地 `LocalImageStore`（写入 `backend/.local-storage/meal-images`）与 Fake Agent 完成测试链路。
- 运动消耗计算与饮食/活动习惯评估的完整接口、前端页面尚未实现；报告已包含活动聚合字段，但测试数据中没有活动记录。
- 测试库按设计不会在每次 API 测试前清空；每个用例通过新建匿名会话实现用户隔离。如需彻底重置，可删除 `.pg-test` 后重新运行 `npm run test:db:setup`（注意先停止本地 PostgreSQL）。
