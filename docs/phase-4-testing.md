# 第四版测试说明与最近一次执行记录（我的困扰与行动计划）

执行日期：2026-12-20。以下命令、文件与结果均为本仓库实际执行所得，所有改动（含第一至三版）保持未提交。

> **第五版说明（后续更新）**：本文件第 1–7 节是**第四版当时**的测试范围、执行结果与失败记录，保留为历史记录（当时前端为单页仪表盘 + 极简 hash 路由，E2E 为 5 个文件 5 条、API 为 5 个文件 40 条）。第五版已完成前端 Vue Router history 多页面重构、界面统一打磨，并更新 E2E 为 6 个文件 8 条（API 5 个文件 40 条不变）：困扰与计划现位于 `/concerns`、`/concerns/:id`、`/concerns/:id/plan`（不再使用 `#/concerns` 等 hash 路径），新增 `navigation.spec.ts` 覆盖日期/报告周期 URL 上下文与手机底部五项导航；最新路由、界面与实测结果见 [`docs/phase-5-navigation.md`](phase-5-navigation.md)，README 的“最近一次实际执行结果”也已同步。下文涉及旧 hash 路由的表述均为第四版当时情况，已就地标注。

## 1. 范围与环境

第四版沿用“真实链路 + 固定 Agent 替身”的测试方式：

- **真实链路**：Playwright Chromium → Vite（`:5174`）→ 独立 Express 测试进程（`127.0.0.1:3001`）→ 真实 PostgreSQL 测试库 `diet_test`（`127.0.0.1:55432`）。
- **固定 Agent**：`backend/scripts/start-test-backend.ts` 启动时设置 `VISION_PROVIDER=fake`、`REPORT_PROVIDER=fake`、`TEXT_PROVIDER=fake`、`COOKIE_SECURE=false`，再导入 `server.ts`。`check-test-backend.ts` 在 API 测试前确认 `/api/health` 的 `vision=fake-vision-v1`、`report=fake-report-v1`、`text=fake-text-v1`。
- **共享文字模型客户端**：`backend/src/agents/types.ts` 定义 `TextAgent`，`FakeTextAgent`（模型名 `fake-text-v1`）按 `task` 返回确定性的结构化结果：
  - `concern_analysis`：提示词版本 `concern-analysis/v1`，调用 `CONCERN_ANALYSIS_SYSTEM_PROMPT`，输出经 `concernAnalysisAgentOutputSchema`（strict zod）校验后写入 `concern_analyses`；
  - `weekly_plan`：提示词版本 `weekly-plan/v1`，调用 `WEEKLY_PLAN_SYSTEM_PROMPT`，输出经 `weeklyPlanAgentOutputSchema`（strict zod）校验后在同一事务写入 `weekly_plans` 与 `weekly_plan_items`。
- **失败注入仅用于测试**：`FakeTextAgent` 读取 `x-test-text: fail | timeout` 请求头（对应 502 `AGENT_FAILED` / 504 `AGENT_TIMEOUT`，`retryable: true`）；这只是一个测试信号，不是真实模型的行为。
- **数据库迁移**：第四版新增幂等前向迁移 `db/migrations/003_concerns_and_plans.sql`，创建 `diet.concerns`、`diet.concern_analyses`、`diet.weekly_plans`、`diet.weekly_plan_items` 四张表，含复合归属外键、CHECK、索引、RLS 与注释；`db/schema.sql` 已同步，`backend/prisma/schema.prisma` 已补齐四个模型并重新生成客户端。测试前用 `npm run test:db:setup` 应用到 `diet_test`。
- **真实密钥**：测试文件、前端、测试脚本和输出中均不包含真实 API Key；本次未执行任何真实模型调用。

前置服务：

| 服务 | 命令（独立终端/后台） | 地址 |
|---|---|---|
| PostgreSQL 测试库 | `cd backend && npm run test:db:setup` | `127.0.0.1:55432` |
| 测试后端（注入 Fake Agent） | `cd backend && npm run start:test` | `http://127.0.0.1:3001` |
| E2E 前端（代理到 `:3001`） | `cd frontend && npm run dev:test` | `http://localhost:5174` |

本轮更新第四版代码后，已停止旧的 `:3001` 进程并用 `npm run start:test` 重新启动测试后端，然后检查 `/api/health`：

```json
{"status":"ok","database":"up","agents":{"vision":"fake-vision-v1","report":"fake-report-v1","text":"fake-text-v1"}}
```

## 2. 执行命令

```powershell
# 准备独立测试库（仅允许库名 diet_test；已有库只跑幂等迁移，含 003）
cd D:\diet-management\backend
npm run test:db:setup

# 启动测试后端并保持运行（Fake Vision / Fake Report / Fake Text）
npm run start:test

# 另开终端启动前端并保持运行
cd D:\diet-management\frontend
npm run dev:test

# 后端类型检查与 HTTP/API 测试
cd D:\diet-management\backend
npx tsc --noEmit
npm run test:api

# 前端类型检查、生产构建与 Playwright E2E（含第一至三版回归）
cd D:\diet-management\frontend
npm run build
npm run test:e2e
```

单独运行第四版某个 spec：

```powershell
cd D:\diet-management\frontend
npm run test:e2e -- e2e/concern-plan.spec.ts
```

## 3. 最近一次实际执行结果

### 3.1 类型检查与构建

| 命令 | 结果 |
|---|---|
| `cd backend && npx tsc --noEmit` | 退出码 0，无类型错误 |
| `cd backend && npm run prisma:generate` | 成功，Prisma Client 7.10.1 生成到 `backend/generated/prisma`（该目录已被 gitignore） |
| `cd frontend && npm run build`（`vue-tsc -b && vite build`） | 退出码 0，通过；输出 `dist/index.html`、CSS 约 27.86 kB、JS 约 136.23 kB（构建约 301ms） |
| `cd backend && npm run test:db:setup` | 退出码 0；输出 `[test-db] ready` 与 `[test-db] schema and migrations ready: .../diet_test`；重复执行仍成功（迁移幂等） |

### 3.2 后端 HTTP/API 测试（`npm run test:api`）

实际执行 **5 个测试文件、40 条测试，全部通过**：

- 输出摘要：`Test Files 5 passed (5)`、`Tests 40 passed (40)`，耗时约 6.83s。
- 开头输出：`[test-backend] ok: http://127.0.0.1:3001 (vision=fake-vision-v1, report=fake-report-v1, text=fake-text-v1)`。

| 测试文件 | 通过数 | 覆盖要点 |
|---|---:|---|
| `backend/tests/concerns-plans.api.test.ts`（新增） | 10 / 10 | 第四版全部接口与硬边界，见下方逐条说明 |
| `backend/tests/nutrition-reports.api.test.ts` | 11 / 11 | 第二版报告 + 第三版饮食运动联合报告回归（保持不变，全部通过） |
| `backend/tests/recognition-drafts.api.test.ts` | 6 / 6 | 第二版拍照草稿回归（保持不变，全部通过） |
| `backend/tests/activities.api.test.ts` | 8 / 8 | 第三版运动接口回归（保持不变，全部通过） |
| `backend/tests/meals.api.test.ts` | 5 / 5 | 第一版手动记餐回归（保持不变，全部通过） |

`concerns-plans.api.test.ts` 的 10 条测试要点：

1. **未登录 401**：不建立匿名会话时，11 个困扰/计划接口（列表、创建、详情、编辑、删除、分析、生成计划、读取计划、采用、修改单项、删除单项）全部返回 401 `UNAUTHORIZED`。
2. **困扰 CRUD 与校验**：创建时前后空白被 trim；列表、详情、按字段编辑（只改提供的字段）、空 PATCH 422（`fields._`）、未知字段（如 `owner`）422、标题/描述长度超限 422、不存在的 ID 读取/删除 404 `CONCERN_NOT_FOUND`、删除返回 204、再次删除 404。
3. **删除级联**：删除困扰前直接查库确认分析 1 条、计划 1 份、计划项 3 条；删除后困扰、分析、计划、计划项全部为 0，且 `GET /api/weekly-plans/:planId` 返回 404 `PLAN_NOT_FOUND`。
4. **两个匿名会话隔离**：Alice/Bob 各自列表互不可见；Bob 对 Alice 的困扰 GET/PATCH/DELETE/analyze/plans，以及对其计划 GET/adopt/修改单项/删除单项一律 404（`CONCERN_NOT_FOUND` / `PLAN_NOT_FOUND`），且直接查库确认 Alice 的分析与计划数量未变化、内容未变；Bob 只能分析和制定自己困扰的计划。
5. **分析失败可重试、成功持久化**：`x-test-text: fail` → 502 `AGENT_FAILED`、`retryable: true`；`timeout` → 504 `AGENT_TIMEOUT`、`retryable: true`，错误信息含“重试”；两次失败后 `latestAnalysis` 仍为 `null` 且数据库 0 行。重试成功返回 201，`modelName="fake-text-v1"`、factors/actions 各 2 项、`disclaimer` 为“不构成医疗或心理诊断建议”声明、不泄漏 `schemaVersion`；刷新 `GET /api/concerns/:id` 得到同一条分析，列表的 `latestAnalysisAt` 等于分析时间；直接查库确认 `prompt_version="concern-analysis/v1"`。之后再注入一次失败，原分析仍保留且仍只有 1 行。
6. **计划生成边界**：未分析时 `POST /api/concerns/:id/plans` 返回 409 `CONCERN_NOT_ANALYZED` 且计划数为 0；分析后 `fail`/`timeout` 分别 502/504、`retryable: true` 且不落库；请求夹带 `recentSummary` 被 422（`fields.recentSummary="不支持的字段"`）、`includeRecentSummary: "true"` 被 422；重试成功返回 201 草稿：`analysisId` 指向最新分析、`status="draft"`、`adoptedAt=null`、`modelName="fake-text-v1"`、3 个计划项依次为 `diet/activity/other`（`position` 0/1/2），补充条件 trim 后回显在 `inputs`、空白项归一化为 `null`，未勾选摘要时 `recentSummary` 全 `null` 且直接查库 `include_recent_summary=false`、`recent_summary IS NULL`、`prompt_version="weekly-plan/v1"`；活动项说明包含“不代表已完成”“不会计入实际运动记录”。成功后再注入失败不会破坏已有草稿或新增计划。
7. **草稿单项修改/删除**：PATCH 只改标题（trim 生效）、或同时改类别/标题/说明；空 body、空白标题、超长说明、非法类别、夹带 `status` 均 422 且有字段错误；不存在单项 404 `PLAN_ITEM_NOT_FOUND`；用另一份计划的 URL 修改第一份计划的单项同样 404，不能跨计划操作。删除两项后只剩 1 项且保留修改后的标题、状态仍为 `draft`；再删最后一项返回 409 `PLAN_LAST_ITEM`，项数与 `updatedAt` 不再变化。
8. **重复/并发采用与运动隔离**：首次 `POST /api/weekly-plans/:id/adopt` 返回 200、`alreadyAdopted=false`，状态 `adopted`、`adoptedAt` 非空、采用前的修改保留、3 项都在；再次采用返回 200、`alreadyAdopted=true`，`adoptedAt`、`updatedAt`、`items` 与首次完全一致；采用后 PATCH/DELETE 单项均 409 `PLAN_ALREADY_ADOPTED` 且计划内容不变。对另一份含运动项的计划并发发起两次采用：两个响应均为 200，`alreadyAdopted` 恰好一个 `false`、一个 `true`，`adoptedAt`、`updatedAt`、`items` 一致。直接查库确认两份计划共有 2 个 `category='activity'` 计划项，但该用户 `activity_logs` 行数为 0；`GET /api/activities` 仍为空数组，`GET /api/reports?period=week` 的 `activity` 统计与采用前基线完全相同（`activitySessions=0` 等），`empty=true`。
9. **空草稿不可采用**：直接删除数据库中某草稿的全部计划项后调用采用，返回 409 `PLAN_EMPTY`；接口和数据库都保持 `status="draft"`、`adopted_at IS NULL`、`items=[]`。
10. **近 7 天摘要仅在主动勾选时纳入**：Alice 在窗口内写入今天与 6 天前的 2 餐、2 次运动（25 + 15 分钟），另写入 7 天前的 1 餐与 1 次运动（应排除）；Bob 在同一批日期写入 2 餐 3 次运动（不得泄漏）。
    - 缺省与显式 `false`（空白补充条件归一化为 `null`）：`inputs.includeRecentSummary=false`、`recentSummary` 全 `null`、`summary` 含“未参考近 7 天饮食与运动记录”，数据库 `recent_summary IS NULL`；非法布尔与夹带 `recentSummary` 均 422。
    - 显式 `true`：`recentSummary.included=true`，`range={start: 今天-6, end: 明天, timeZone: "Asia/Shanghai"}`、`empty=false`；`diet` 精确等于 Alice 窗口内数据（`mealCount=2`、`recordedDays=2`、`completeDays=0`、`partialDays=2`、`energyKcalKnown=232`、`proteinGKnown=5.2`、`carbsGKnown=51.8`、`fatGKnown=0.6`、`vegetableDays=0`、`photoMealCount=0`、`manualMealCount=2` 等），`activity={activitySessions:2, activityMinutes:40, activityDays:2, activityEnergyKcalKnown:null}`；`summary` 含“已参考近 7 天记录（start 至 end）：记录 2 餐、2 天饮食记录、2 次运动、累计 40 分钟。”且不含未参考文案。直接查库确认 `include_recent_summary=true` 且 `recent_summary` 为包含上述数值的 jsonb；刷新 `GET /api/weekly-plans/:id` 与生成响应一致。采用该计划后报告 `activity` 与采用前相等，Alice 实际 `activity_logs` 行数仍为她写入的 3 行；未勾选的两份计划之后仍无摘要。

### 3.3 前端 E2E（`npm run test:e2e`）

Playwright 实际执行 **5 个测试文件、5 条测试，全部通过**（约 3.4s）。以下为第四版当时结果；第五版更新后为 6 个文件 8 条全部通过，见 [`docs/phase-5-navigation.md`](phase-5-navigation.md)：

| 测试文件 | 结果 | 覆盖要点 |
|---|---|---|
| `frontend/e2e/concern-plan.spec.ts`（新增；第四版当时） | 通过（约 1.8s） | 第四版全流程：新建困扰 → 分析 → 生成一周计划草稿（不勾选摘要）→ 修改一项 → 采用 → 刷新查看，见下方步骤 |
| `frontend/e2e/activity.spec.ts` | 通过（约 1.4s） | 第三版回归：记快走 30 分钟 → 保存 → 刷新 → 概览与联合报告仍显示（未修改） |
| `frontend/e2e/meal.spec.ts` | 通过（约 1.5s） | 第一版既有手动记餐回归（未修改） |
| `frontend/e2e/meal-persistence.spec.ts` | 通过（约 1.3s） | 第一版既有记录 120 克食物、刷新后仍可见回归（未修改） |
| `frontend/e2e/photo-meal.spec.ts` | 通过（约 1.3s） | 第二版既有拍照 → 改 120 克 → 确认 → 刷新可见回归（未修改） |

`concern-plan.spec.ts` 的具体步骤（**以下 1–6 步为第四版当时记录**，使用旧 hash 路由；第五版改为 history 多页面后的步骤见下方“第五版变更”）：

1. （第四版当时）`page.goto(baseUrl + "#/concerns")`，等待「添加困扰」标题；填写「困扰标题」（带随机后缀的唯一标题）和「困扰描述」，点击「添加困扰」并等待 `POST /api/concerns` 返回 201；断言 URL hash 匹配 `#/concerns/<uuid>`，详情页出现困扰标题与描述。第五版对应用例从 `/concerns` 进入，断言路径为 `/concerns/<uuid>`。
2. 点击「分析困扰」并等待 `POST /api/concerns/:id/analyze` 返回 201；断言 `.analysis-result` 可见，摘要含困扰标题，并展示「可能的影响因素」「可以尝试的行动」及 Fake 分析内容「日常节奏与压力」。
3. （第四版当时）断言分析结果下出现「生成一周计划」；填写「可用时间」「饮食偏好」「活动限制」；断言复选框「纳入我近 7 天的饮食和运动摘要」**默认未勾选**。点击「制定一周计划」并等待 `POST /api/concerns/:id/plans` 返回 201；断言请求体为 `{ availableTime, dietaryPreferences, activityLimitations, includeRecentSummary: false }`，响应为 3 项 `draft`。断言 `.plan-card` 可见、`.status-pill` 精确文本为「草稿」、`.plan-item` 共 3 个、页面含「未纳入近 7 天摘要」、生成成功后复选框仍为未勾选。第五版起详情页只显示计划入口 `.concern-next-step`（无计划时为「制定一周计划」链接），上述表单与生成步骤实际发生在 `/concerns/<uuid>/plan` 计划页。
4. 修改第二个 `.plan-item`：点击「修改」，将「安排类别」改为 `other`，填写「安排标题」「安排说明」，点击「保存修改」并等待 `PATCH /api/weekly-plans/:id/items/:itemId` 返回 200；断言请求体 `{ category: "other", title, details }` 一致，保存后类别标签为「其他」、标题与说明已更新，状态仍为「草稿」。
5. 点击「采用计划」并等待 `POST /api/weekly-plans/:id/adopt` 返回 200、`alreadyAdopted=false`；断言 `.status-pill` 精确文本变为「已采用」，计划卡内不再有「采用计划」「修改」「删除」按钮，修改后的标题仍在，`.adopted-note` 可见且不包含「已采用」（该精确文本只出现一次）。
6. （第四版当时）`page.reload()` 后断言 URL 仍为同一个 `#/concerns/<uuid>`；困扰标题、`.analysis-result`（含「可能的影响因素」）仍在；`.plan-card` 可见，整页仅 1 个 `.status-pill` 且为「已采用」，仍有 3 个计划项，第二项类别为「其他」、标题与说明为修改后的内容；`.adopted-note` 可见且不含「已采用」；「采用计划」「修改」「删除」按钮均不存在；摘要复选框仍未勾选。第五版刷新后停留在计划页 `/concerns/<uuid>/plan` 并断言上述计划卡与唯一 `.status-pill`，再点「← 返回困扰详情」确认分析结果仍在、详情页入口变为「查看一周计划」。

**第五版变更**：`concern-plan.spec.ts` 仍为 1 条用例，改为 `/concerns` 新建 → 详情 `/concerns/<uuid>` 分析 → 点击 `.concern-next-step` 的「制定一周计划」进入 `/concerns/<uuid>/plan` → 填条件（摘要默认未勾选）→ 生成草稿 3 项 → 修改第二项 → 采用 → 刷新计划页断言唯一 `.status-pill` 为「已采用」→ 点「← 返回困扰详情」确认分析仍在且入口变为「查看一周计划」。第四版全部断言（`.analysis-result`、`.plan-card`、`.plan-item`、`.status-pill`、`.adopted-note` 及精确文案）保留。

新 E2E 使用的标签/按钮/类名刻意避开既有回归选择器：困扰标题、困扰描述、添加困扰、分析困扰、可用时间、饮食偏好、活动限制、纳入我近 7 天的饮食和运动摘要、制定一周计划、安排类别、安排标题、安排说明、保存修改、修改、删除、采用计划、已采用；容器为 `.plan-card` / `.plan-item` / `.status-pill`。不包含「餐次」「克数」「保存这一餐」「用餐时间」「运动项目」「运动时长（分钟）」「保存运动」等既有文案。

## 4. 硬边界对应的测试证据

| 边界 | 测试证据 |
|---|---|
| 困扰/分析/计划归属只来自服务端匿名会话 | 11 个接口未登录 401（用例 1）；两匿名会话列表、读写、分析、计划、计划项全部隔离且跨会话一律 404、Alice 数据不被改动（用例 4）；zod strict 拒绝请求体夹带 `userId`（用例 2） |
| 模型失败/超时返回可重试错误且不落库 | 用例 5：分析 `fail` 502、`timeout` 504，`retryable: true`，数据库仍 0 行；用例 6：计划未分析 409、`fail` 502、`timeout` 504，计划数仍 0；重试成功才写入 |
| 分析结果保存，刷新仍可查看 | 用例 5 的 `GET /api/concerns/:id` 与直接查库；E2E 第 3、6 步在分析后和页面刷新后都断言分析结果可见 |
| 必须先分析才能生成计划 | 用例 6：未分析时 409 `CONCERN_NOT_ANALYZED` 且不写库；前端表单仅在存在分析结果时渲染 |
| 只有用户主动勾选才纳入本人近 7 天摘要 | 用例 6/10：缺省、显式 `false` 均不纳入，`recent_summary IS NULL`，摘要文案明确“未参考”；显式 `true` 才纳入本人 `[今天-6, 明天)` 窗口统计并落库，7 天前记录与另一会话记录被排除；数据库 CHECK 强制 `include_recent_summary` 与 `recent_summary` 成对一致；E2E 断言复选框默认未勾选、请求体 `includeRecentSummary: false`、生成后仍未勾选 |
| 计划草稿可修改、删除单项，采用后冻结 | 用例 7：修改类别/标题/说明生效，删到 1 项成功，删最后一项 409 `PLAN_LAST_ITEM`，跨计划 404；用例 8：采用后 PATCH/DELETE 409 `PLAN_ALREADY_ADOPTED`；E2E 先修改一项再采用，采用后与刷新后均无修改/删除按钮 |
| 重复/并发采用只保存一次 | 用例 8：重复采用返回同一 `adoptedAt/updatedAt/items` 且第二次 `alreadyAdopted=true`；并发两次采用恰好一次 `alreadyAdopted=false`、一次 `true`，状态与时间一致；实现上用事务内 `SELECT ... FOR UPDATE` 串行化 |
| 空计划不可采用 | 用例 9：删除数据库中全部计划项后采用 409 `PLAN_EMPTY`，接口与数据库均保持草稿 |
| 计划中的运动只是安排，不计入实际运动量/报告 | 用例 8/10：直接查库 `activity_logs` 行数不增加，`GET /api/activities` 仍为空，`GET /api/reports` 的 `activity` 统计与采用前完全相同；计划项说明写明“是计划安排，不代表已完成，也不会计入实际运动记录” |
| 采用状态与修改内容刷新后保持 | E2E 第 5、6 步：第四版当时刷新后仍停留在同一详情 hash；第五版起刷新后仍停留在同一计划页路径 `/concerns/:id/plan`（返回详情后入口变为「查看一周计划」），唯一 `.status-pill` 为「已采用」，修改后的第二项类别/标题/说明仍在，草稿操作按钮全部消失 |
| 第四版迁移幂等、仅操作测试库 | `003_concerns_and_plans.sql` 全部使用 `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`；`test:db:setup` 连续执行成功，`prepare-test-db.ts` 拒绝非 `diet_test` 数据库 |
| 第一至三版不回归 | API 其余 4 个文件 30 条全部通过；E2E 其余 4 个文件 4 条全部通过 |

## 5. 失败与修复记录

最终一轮执行（数据库准备、后端类型检查、40 条 API 测试、前端构建、5 条 E2E）**没有失败用例**。

实现过程中处理并验证的事项：

1. **Prisma 可空 Json 写入 SQL NULL**：未勾选摘要时 `recent_summary` 必须是 SQL `NULL` 以满足数据库 CHECK 约束；Prisma 的普通 `null` 不被可空 Json 字段接受，`Prisma.JsonNull` 会写成 JSON `null` 而不是 SQL `NULL`。服务中改为导入 `../../generated/prisma/client` 的 `Prisma` 并使用 `Prisma.DbNull`，测试直接查库断言 `recent_summary IS NULL`。
2. **测试辅助时间戳格式**：Luxon `toFormat("yyyy-MM-dd'T'HH:mm:ssxxx")` 在 tsx 下把 `xxx` 当字面量输出，导致餐食/运动时间无时区偏移；改为 `toISO({ suppressMilliseconds: true })` 后得到带 `+08:00` 的本地时间，近 7 天窗口与边界断言通过。
3. **测试后端需重启加载第四版路由与文字 Agent**：停止旧的 `:3001` 进程（`Stop-Process`），重新运行 `npm run start:test`，确认 `/api/health` 的 `agents` 包含 `text: "fake-text-v1"` 后再运行 API 测试。
4. **复选框样式**：全局 `input:not([type="date"])` 会把 checkbox 拉成 100% 宽、44px 高；第四版样式在文件末尾用 `input[type="checkbox"]` 重置宽高、内边距、边框与背景，保留原生勾选外观和 `accent-color`，并保留焦点轮廓。
5. **极简 hash 路由兼容旧锚点（第四版当时）**：当时 `#/concerns` 与 `#/concerns/<uuid>` 进入困扰页面，`#meal-form`、`#activity-form`、空 hash 等仍渲染仪表盘；从困扰页点击“记一餐/记运动”时在 `nextTick` 后滚动到表单，既有 E2E 锚点行为不变。第五版已移除该极简 hash 路由，改为 Vue Router history 多页面（`/concerns`、`/concerns/:id`、`/concerns/:id/plan` 等），旧的 `#meal-form`/`#activity-form` 锚点入口不再存在；详见 [`docs/phase-5-navigation.md`](phase-5-navigation.md)。
6. 测试库按设计不会在每条测试前清空；每个测试通过新建匿名会话隔离数据；`PLAN_EMPTY` 用例通过直接删除该测试会话草稿的计划项行来触发。重复执行 `npm run test:api` 不依赖固定用户或固定记录数。

## 6. 真实模型联调状态

**未执行。** `backend/src/agents/index.ts` 的 `createRuntimeDependencies()` 只接受并实现 `fake` provider（`VISION_PROVIDER=fake`、`REPORT_PROVIDER=fake`、`TEXT_PROVIDER=fake`），生产环境使用 fake 会直接抛错；真实视觉/报告/文字模型适配器尚未实现。本次全部 API 与 E2E 测试调用的都是固定 `FakeVisionAgent` / `FakeReportAgent` / `FakeTextAgent`，没有调用任何外部模型、没有产生模型调用日志，也没有把任何真实 API Key 写入仓库、前端、测试或日志。`x-test-text` 请求头只被 `FakeTextAgent` 读取，不代表真实模型行为。真实联调必须在单独、显式配置的环境中进行，不复用 `scripts/start-test-backend.ts`。

## 7. 尚未覆盖 / 后续事项

- 真实视觉、报告、文字模型适配器尚未实现；`TEXT_PROVIDER` 目前仅支持 `fake`。
- 详情页只展示最新一条分析与最新创建的计划；同一困扰可多次分析/生成计划，但不能切换回历史分析或旧计划；暂不支持取消采用（恢复草稿）、删除整份计划或删除/编辑分析结果。
- 困扰列表暂无分页、搜索或按状态筛选；第四版当时前端只提供最小 hash 路由，没有独立的历史计划页（第五版已迁为 Vue Router 多页面，并为计划提供独立页面 `/concerns/:id/plan`，见 [`docs/phase-5-navigation.md`](phase-5-navigation.md)）。
- E2E 只覆盖成功路径的新建 → 分析 → 生成 → 修改一项 → 采用 → 刷新；模型失败后的界面重试、草稿删除单项与“至少保留一项”提示由 API 测试与组件逻辑覆盖，未单独写 E2E。
- 测试库按设计不会在每次 API 测试前清空；每个用例通过新建匿名会话实现用户隔离。如需彻底重置，可停止本地 PostgreSQL 后删除 `.pg-test`，再重新运行 `npm run test:db:setup`（会重建测试库）。
