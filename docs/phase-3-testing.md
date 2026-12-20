# 第三版测试说明与最近一次执行记录（运动记录 + 饮食运动联合报告）

执行日期：2026-12-20。以下命令、文件与结果均为本仓库实际执行所得，所有改动（含第一、二版）保持未提交。

## 1. 范围与环境

第三版在原有“真实链路 + 固定 Agent 替身”测试方式上继续扩展：

- **真实链路**：Playwright Chromium → Vite（`:5174`）→ 独立 Express 测试进程（`127.0.0.1:3001`）→ 真实 PostgreSQL 测试库 `diet_test`（`127.0.0.1:55432`）。
- **固定 Agent**：`backend/scripts/start-test-backend.ts` 启动时设置 `VISION_PROVIDER=fake`、`REPORT_PROVIDER=fake`、`COOKIE_SECURE=false`，再导入 `server.ts`；`check-test-backend.ts` 在 API 测试前确认 `/api/health` 的 `vision=fake-vision-v1`、`report=fake-report-v1`。
- **数据库迁移**：第三版**不需要新增迁移**。`activity_logs` 表、CHECK 约束（`duration_minutes` 1..1440、`intensity IN ('light','moderate','vigorous')`、`(estimated_energy_kcal IS NULL) = (estimation_method IS NULL)` 等）与 `activity_logs_user_started_idx` 索引已在第一版 `db/schema.sql` 中；线上库首次升级仍只需应用第二版的 `db/migrations/002_photo_agent.sql`。
- **真实密钥**：测试文件、前端、测试脚本和输出中均不包含真实 API Key；本次未执行任何真实模型调用。

前置服务与第二版相同：

| 服务 | 命令（独立终端/后台） | 地址 |
|---|---|---|
| PostgreSQL 测试库 | `cd backend && npm run test:db:setup` | `127.0.0.1:55432` |
| 测试后端（注入 Fake Agent） | `cd backend && npm run start:test` | `http://127.0.0.1:3001` |
| E2E 前端（代理到 `:3001`） | `cd frontend && npm run dev:test` | `http://localhost:5174` |

## 2. 执行命令

```powershell
# 准备独立测试库（仅允许库名 diet_test；已有库只跑幂等迁移）
cd D:\diet-management\backend
npm run test:db:setup

# 启动测试后端并保持运行（Fake Vision / Fake Report）
npm run start:test

# 另开终端启动前端并保持运行
cd D:\diet-management\frontend
npm run dev:test

# 后端类型检查与 HTTP/API 测试
cd D:\diet-management\backend
npx tsc --noEmit
npm run test:api

# 前端类型检查、生产构建与 Playwright E2E（含第一、二版回归）
cd D:\diet-management\frontend
npm run build
npm run test:e2e
```

单独运行第三版某个 spec 的命令：

```powershell
cd D:\diet-management\frontend
npm run test:e2e -- e2e/activity.spec.ts
```

## 3. 最近一次实际执行结果

### 3.1 类型检查与构建

| 命令 | 结果 |
|---|---|
| `cd backend && npx tsc --noEmit` | 退出码 0，无类型错误 |
| `cd frontend && npm run build`（`vue-tsc -b && vite build`） | 通过，输出 `dist/`（约 205ms） |
| `cd backend && npm run test:db:setup` | 退出码 0；输出 `[test-db] ready` 与 `[test-db] schema and migrations ready` |

### 3.2 后端 HTTP/API 测试（`npm run test:api`）

实际执行 **4 个测试文件、30 条测试，全部通过**：

- 输出摘要：`Test Files 4 passed (4)`、`Tests 30 passed (30)`，耗时 3.67s。
- 开头输出：`[test-backend] ok: http://127.0.0.1:3001 (vision=fake-vision-v1, report=fake-report-v1)`。

| 测试文件 | 通过数 | 第三版覆盖要点 |
|---|---:|---|
| `backend/tests/activities.api.test.ts`（新增） | 8 / 8 | ① 保存快走 30 分钟后按日期查回，`activityType/activityName/startedAt/durationMinutes/intensity` 正确，`estimatedEnergyKcal` 与 `estimationMethod` 保持 `null`，次日查不到；② 强度可省略仍保存成功，步行/快走/骑行三个日常选项中文名正确且消耗均为 `null`；③ 时长非法（`0`、`-5`、`1441`、`1.5`、`"30"`、`null`、缺省）均 422 且 `error.fields.durationMinutes` 为字符串，未写入任何记录；④ 非法活动类型、非法强度、客户端夹带 `estimatedEnergyKcal` 均 422 且未写入；⑤ 跨日归属：20 日 23:40 开始 20 分钟归 20 日，`2026-12-20T16:30:00Z`（即上海 21 日 00:30）归 21 日，同一会话的饮食记录使用同一本地日窗口；⑥ 会话时区为 `America/Los_Angeles` 时按该时区归属本地日（`2026-12-21T07:30:00Z` 归 20 日）；⑦ A/B 匿名会话运动记录互相隔离，未登录 GET/POST 均 401；⑧ 查询日期格式非法 422 |
| `backend/tests/nutrition-reports.api.test.ts`（扩展） | 11 / 11 | 在第二版 8 条基础上更新 week/month/year 断言并新增联合报告场景（详见下表） |
| `backend/tests/recognition-drafts.api.test.ts` | 6 / 6 | 第二版拍照草稿回归（保持不变，全部通过） |
| `backend/tests/meals.api.test.ts` | 5 / 5 | 第一版手动记餐回归（保持不变，全部通过） |

`nutrition-reports.api.test.ts` 的 11 条测试要点：

1. **week 报告**：Alice 本周 4 餐（含 1 张已确认拍照餐）+ 同一天 12-07 的 3 次运动（快走 30 + 步行 20 + 骑行 40 分钟）；Bob 同周另有 1 餐和 1 次运动。断言 Alice 的 `diet` 与 `activity` 仅包含自己的数据：`activitySessions=3`、`activityMinutes=90`、`activityDays=1`、`activityEnergyKcalKnown=null`；`habits.evidence.activityDates=["2026-12-07"]`。
2. **拍照确认的文字份量记录**：缺少克数和食物库营养时 `portionGrams/energyKcal/proteinG/carbsG/fatG/nutritionSource` 保持 `NULL`，不计为 0（第二版回归）。
3. **month / year 报告**：同一聚合逻辑按自然月与自然年汇总；`month` 与 `year` 的 `activity` 均为 3 次 / 90 分钟 / 1 天；区间外餐食与运动不串入。
4. **week 半开区间**：在周一 00:00、上周日 23:59:59、下周一 00:00 等边界分别写入餐食与运动（10 + 10 + 20 + 10 分钟），断言本周只计入 2 条餐食与 2 次运动（30 分钟、2 个运动日），`activityDates=["2026-12-07","2026-12-13"]`；month 计入全部 4 次 / 50 分钟。
5. **同一天两餐、三次运动（核心去重断言）**：在 2026-12-08 写入早餐、午餐 2 餐与快走 30 + 步行 20 + 骑行 40 共 3 次运动；对 `week` 与 `month` 两个周期分别断言 `mealCount=2`、`recordedDays=1`、`activitySessions=3`、`activityMinutes=90`、`activityDays=1`，`diet.mealCount=2`，`activity={3,90,1,null}`，并确认文字解读同时引用了 `mealCount` 与 `activitySessions/activityMinutes`，没有因餐食×运动组合变成 6 条或 6 次。
6. **只有饮食**：1 餐且全部营养未知 -> `empty=false`、`diet.mealCount=1`、`activity` 全 0 且消耗 `null`、`narrative.status="ok"`，解读只引用饮食指标键；同一数据加 `x-test-report: fail` 后仍返回 200 且 `diet/activity/metrics` 不变，仅 `narrative.status="unavailable"`。
7. **只有运动**：快走 30 分钟 -> `empty=false`、`diet.mealCount=0`、`nutritionCoveragePct=null`、`activity={1,30,1,null}`、`habits.recordedDays=0`、`activityDays=1`、`activityDates=["2026-12-09"]`，解读只引用运动指标键；Agent 失败后仍保留统计与 `activity.activityMinutes=30`。
8. **空时段**：新建会话直接查 week，即使带 `x-test-report: fail` 也 `empty=true`、`narrative.status="empty"`（不调用 Agent），`diet` 与 `activity` 全 0，`activityEnergyKcalKnown=null`。
9. **Agent 失败降级**：`x-test-report: fail` 返回 HTTP 200，`metrics/habits/diet/activity` 与正常响应一致，`narrative.status="unavailable"`。
10. **自然语言结构校验**：解读只校验结构、类型与 `metricKeys` 是否在 `metrics ∪ diet ∪ activity` 的合法指标键集合内。
11. **会话与参数校验**：未登录/非法 period 被拒绝（第二版回归）。

### 3.3 前端 E2E（`npm run test:e2e`）

Playwright 实际执行 **4 个测试文件、4 条测试，全部通过**（约 2.7s）：

| 测试文件 | 结果 | 覆盖要点 |
|---|---|---|
| `frontend/e2e/activity.spec.ts`（新增） | 通过 | 全新匿名会话打开页面，先断言联合报告为空时段提示；在 `#activity-form` 选择运动项目 `brisk_walking`（快走）、填写“运动时长（分钟）” `30`，点击“保存运动”并等待 `POST /api/activities` 返回 201；断言概览首卡 `.stat-card--activity` 显示 30 分钟与 1 次运动；当天 `article.activity-card` 出现“快走 / 30 分钟 / 消耗未知”；断言联合报告卡 `.report-stat--activity` 显示 1 次与 30 分钟且报告含“暂无饮食记录”；`page.reload()` 后同一匿名会话下运动卡片、概览 30 分钟和报告 30 分钟仍可见 |
| `frontend/e2e/meal.spec.ts` | 通过 | 第一版既有手动记餐用例（未修改） |
| `frontend/e2e/meal-persistence.spec.ts` | 通过 | 第一版既有记录 120 克食物、刷新后仍可见用例（未修改） |
| `frontend/e2e/photo-meal.spec.ts` | 通过 | 第二版既有拍照上传 → 改 120 克 → 确认 → 刷新可见用例（未修改） |

新 E2E 使用的标签与按钮刻意避开既有回归用例的选择器：活动表单为“运动项目”“运动时间”“运动时长（分钟）”“强度（可选）”“保存运动”；列表为 `.activity-card` / `.activity-duration`；不包含“餐次”“克数”“保存这一餐”“用餐时间”等既有文案。

## 4. 硬边界对应的测试证据

| 边界 | 测试证据 |
|---|---|
| 运动身份只来自会话，不能跨会话访问 | `activities.api.test.ts`：A 写入后 B 查询为空；B 写入后双方各只见自己的记录；无 Cookie 的 GET/POST 均 401 |
| 时长非法返回字段错误且不落库 | `activities.api.test.ts`：7 种非法时长全部 422 且 `error.fields.durationMinutes` 存在，随后查询记录为空 |
| 运动热量缺少依据时保持 `NULL`，不由模型猜数 | `activities.api.test.ts`：所有写入响应的 `estimatedEnergyKcal`/`estimationMethod` 均为 `null`，客户端夹带 `estimatedEnergyKcal` 被 422 拒绝；`nutrition-reports.api.test.ts`：所有含运动的报告 `activityEnergyKcalKnown` 均为 `null`，降级响应同样保持 |
| 查询日期与饮食记录使用同一用户时区/本地日 | `activities.api.test.ts`：跨午夜活动归属开始日；`America/Los_Angeles` 会话按该时区归属；同一会话的 `/api/meals` 与 `/api/activities` 边界一致；`nutrition-reports.api.test.ts`：周报半开区间对餐食与运动同时生效 |
| 饮食与运动分别聚合、不重复计数 | `reports.ts` 分别 `findMany` `meal_logs`（排除草稿）与 `activity_logs`，在 JS 中独立循环聚合；`nutrition-reports.api.test.ts` “同一天两餐、三次运动”断言 2 餐 / 3 次 / 90 分钟；另有各周期和空时段断言 |
| 只有饮食、只有运动、两者都没有均有合理结果 | `nutrition-reports.api.test.ts` 三个独立用例分别断言饮食/运动统计、`empty` 与 `narrative`；`frontend/e2e/activity.spec.ts` 断言页面空时段提示与“只有运动”时的报告卡片和“暂无饮食记录”；`ReportPanel.vue` 对 `narrative.status="unavailable"` 保留统计并显示降级提示 |
| 文字 Agent 失败仍返回统计 | `nutrition-reports.api.test.ts`：`x-test-report: fail` 返回 200，`metrics/habits/diet/activity` 与正常响应相等，`narrative.status="unavailable"`；仅饮食、仅运动场景也分别验证降级 |
| 当天概览优先展示运动总分钟数，无热量也可记录 | `activity.spec.ts`：保存后 `.stat-card--activity`（5 张卡中的首卡）显示 `30 分钟` 与 `1 次运动`，运动卡片显示“消耗未知”，E2E 未提交任何热量值 |
| 切换日期饮食和运动同步切换 | `App.vue` 的 `loadDay()` 用 `Promise.allSettled` 同时请求 `/api/meals?date=` 与 `/api/activities?date=` 并共享 `loadToken`；后端按日期窗口查询由 `activities.api.test.ts` 与 `nutrition-reports.api.test.ts` 的跨日/边界用例覆盖 |
| 第一、二版功能不回归 | 原有 `meals.api.test.ts` 5 条、`recognition-drafts.api.test.ts` 6 条、报告原有场景以及 `meal.spec.ts`、`meal-persistence.spec.ts`、`photo-meal.spec.ts` 全部通过 |

## 5. 失败与修复记录

第三版最终一轮执行（类型检查、构建、测试库准备、30 条 API 测试、4 条 E2E）**没有失败用例**。

实现过程中已处理的事项：

1. 前端新增“记运动”和联合报告卡片后，回归运行全部 4 个 E2E 仍全部通过；新增表单标签/按钮与既有 `meal.spec.ts`、`photo-meal.spec.ts` 的定位文案不冲突。
2. 测试库按设计不会在每条测试前清空；每个测试通过新建匿名会话隔离数据，因此重复执行 `npm run test:api` 不依赖固定用户或固定记录数。
3. 历史默认 `backend/vitest.config.mts` 引用的 `tests/setup/global-setup.ts`、`tests/unit/`、`tests/integration/` 不在当前工作树，旧 `npm test` 仍不可用；有效命令为 `npm run test:api`。

## 6. 真实模型联调状态

**未执行。** `backend/src/agents/index.ts` 目前只允许并接入 `fake` provider（生产环境使用 fake 会直接报错），真实视觉/报告模型适配器尚未实现。本次全部 API 与 E2E 测试调用的是固定 `FakeVisionAgent` / `FakeReportAgent`，没有调用外部模型、没有模型调用日志，也没有把真实 API Key 写入仓库、前端或日志。真实联调必须在单独、显式配置的环境中进行，不复用 `scripts/start-test-backend.ts`。

## 7. 尚未覆盖 / 后续事项

- 运动热量估算（需要可靠的体重、MET 值与计算版本依据）、真实视觉/报告模型适配器、图片私有存储与限流仍未落地。
- 联合报告前端目前只提供“本周/本月”切换并锚定当前所选日期；`year` 周期接口已支持并有 API 测试，但页面暂没有“本年”按钮或独立的历史报告页。
- 运动记录的跨设备同步/账号绑定、运动记录的编辑与删除、独立运动统计页尚未实现；当前只支持记录与按日/报告查询。
- 测试库按设计不会在每次 API 测试前清空；每个用例通过新建匿名会话实现用户隔离。如需彻底重置，可停止本地 PostgreSQL 后删除 `.pg-test`，再重新运行 `npm run test:db:setup`（会重建测试库）。
