# 架构与关键决定

## 目标与范围

系统以“匿名会话 → 记一餐 → 营养快照 → 按日回看”为主链路，在同一批表和会话边界上提供：照片识别草稿确认、运动记录与联合报告（含按本地日补齐的 `daily` 与报告页每日热量/运动柱状图）、困扰分析与一周计划、未知食物营养估算，以及已添加餐食的修改。模型调用统一通过 `backend/src/agents/` 下的接口进行；当前运行时只接入固定 Fake 实现，真实模型适配器尚未实现。

## 运行结构

```text
Vue 3 + Vue Router（Vite）
  ├─ 报告页：ReportsView → ReportPanel → ReportDailyCharts → DailyBarChart ×2
  │          （echarts@6.1.0 + vue-echarts@8.4.0，按需注册 Bar/Custom/Grid/Tooltip/Aria）
  └─ /api 相对路径
       └─ Express + TypeScript
            ├─ 会话解析（Cookie → SHA-256 → diet.sessions）
            ├─ zod 校验与字段错误
            ├─ 餐食服务（food_reference / 文本 Agent 营养估算、事务、营养快照、
            │            按日查询、整餐替换修改）
            ├─ 草稿服务（视觉 Agent 提议候选、确认事务与幂等）
            ├─ 报告/困扰/计划服务（共享 TextAgent 任务；报告按用户时区逐日补齐 daily）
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

## 报告按日聚合与前端图表（第七版）

### 后端：`daily` 按本地日补齐

`GET /api/reports?period=week|month|year&anchor=YYYY-MM-DD` 的流程不变：`getReport` → `getReportRange`（按会话用户 `timeZone` 计算半开区间 `range.startDate..range.endDate`）→ `computeReportAggregation` → `buildNarrative`。第七版只在 `computeReportAggregation` 内增加按日桶并随响应返回 `daily`：

1. 用 Luxon 从 `range.startDate` 的 `startOf("day")` 逐日加一天补齐到 `range.endDate` 前，为每个本地日 `YYYY-MM-DD` 预置一个零值累加器（`dailyMap`），因此没有记录或只有运动的日期也在结果中（周 7 条、月 28–31 条、年 365/366 条）。
2. 沿用原有两次独立查询（`meal_logs` 含明细、`activity_logs`，均不含草稿）：每餐按 `DateTime.fromJSDate(eaten_at, { zone: timeZone }).toISODate()` 落到本地日，累计 `mealCount`、`itemCount`、`itemsWithKnownEnergy` / `itemsWithUnknownEnergy` 与 `energySum`；每次运动按 `started_at` 落到本地日，累计 `activitySessions` 与 `activityMinutes`。
3. 输出 `ReportDailyPoint`：`date`、`mealCount`、`itemCount`、`itemsWithKnownEnergy`、`itemsWithUnknownEnergy`、`energyKcalKnown`（`itemsWithKnownEnergy > 0 ? round2(energySum) : null`）、`activitySessions`、`activityMinutes`。
4. 语义区分：无记录日 `mealCount = 0`、`itemCount = 0`、`energyKcalKnown = null`；有餐但全部明细热量未知（历史遗留 `nutrition_source = NULL`）时 `mealCount > 0`、`itemsWithKnownEnergy = 0`、`energyKcalKnown = null`，**未知不按 0 计**；部分已知时 `energyKcalKnown` 只合计已知明细。`diet`、`activity`、`metrics`、`habits`、`empty`、`narrative` 与 `ReportAgentInput` 均未改，文字 Agent 不接收 `daily`。

`daily` 是报告接口的增量字段（`ReportResponse.daily`，类型在 `backend/src/domain/report.ts`，接口说明见 `docs/api.md`“报告”小节）；前端对缺少 `daily` 的旧响应按空数组容错，不会崩溃。

### 前端：组件分层与交互

- `views/ReportsView.vue`：周期与基准日期存在 URL（`?period=week|month&anchor=YYYY-MM-DD`），`DateNavigator` 与 `ReportPanel` 受控。
- `components/ReportPanel.vue`：加载报告后渲染 `ReportDailyCharts`；`report.empty` 时只渲染空态与免责声明，不渲染统计卡和图表；非空时依次渲染统计卡（`.report-stat--activity` / `.report-stat--diet`）、文字解读（或“文字解读暂时不可用”）与 `.report-disclaimer`。
- `components/ReportDailyCharts.vue`：`report.empty === true` 渲染 `.report-empty.daily-charts-empty`（“这个时段还没有饮食或运动记录” +「去记第一餐」→ `/meals/new?date=<anchor>`）；否则渲染 `DailyBarChart kind="diet"` 与 `DailyBarChart kind="activity"`，两者传入同一份 `report.daily` 与 `chartPeriod = report.period === "month" ? "month" : "week"`。
- `components/DailyBarChart.vue`（ECharts 6 + vue-echarts 8，`use()` 按需注册 `CanvasRenderer`、`BarChart`、`CustomChart`、`GridComponent`、`TooltipComponent`、`AriaComponent`；`main.ts` 引入 `vue-echarts/style.css`）：
  - 共用 `GRID = { left: 46, right: 12, top: 22, bottom: 42 }` 与同一个日期轴（标签 `M/D`）：周视图 `interval: 0`、`hideOverlap: false`（手机上 7 个标签全部显示），月视图 `interval: "auto"`、`hideOverlap: true`。桌面画布 240px，`<=720px` 216px。
  - 饮食图：已知日画绿色渐变柱（`#2f7d5b → #8fd0ad`，`barMaxWidth: 26`、圆角、选中日描边）；无记录日为 `null`/留空；全未知日柱值也为 `null`，由 custom series `renderDietMarker` 画琥珀色虚线框 + “未知”；部分未知日画已知部分的柱并在柱顶加琥珀色圆点。运动图：青绿渐变柱（`#2c8a82 → #8ad2c8`），`activityMinutes <= 0` 为 `null` 留空。
  - tooltip：`trigger: "axis"`、`renderMode: "html"`、`confine: true`（手机提示框限制在画布内）、`axisPointer.type: "shadow"`；formatter 输出 `.chart-tip-body.chart-tip-body--{known|unknown|empty|activity|activity-empty}`。部分未知日仍为 `known` 状态，用徽标「部分未知」与额外一行“另有 N 条食物明细热量未知，未计入合计”表示。提示框文案与图下 `.daily-chart-footer` 使用同一套完整度语义：`已知 {n} kcal，{itemCount} 条食物明细中 {known} 条可计算`、全未知 `热量未知` / `{itemCount} 条食物明细均不可计算，未按 0 计`、无餐 `无记录` / `这一天还没有饮食记录`，运动 `运动 {minutes} 分钟` / `{sessions} 次运动` 或 `无记录` / `这一天还没有运动记录`。
  - 选日：默认 `selectedDate = anchor`（不在 `points` 中则取首日）；监听 `@zr:click`，用 `chart.convertFromPixel({ xAxisIndex: 0, yAxisIndex: 0 }, [x, y])` 把像素位置换算为 `[categoryIndex, y]`（失败时回退到网格几何计算），忽略网格外点击；`selectDate` 更新详情条后经 `nextTick` 调 `chart.dispatchAction({ type: "showTip", seriesIndex: 0, dataIndex })`。触摸点按走同一路径。
  - 详情条链接：饮食 `/meals?date=<该日>`（「查看当天饮食记录 →」），运动 `/activities?date=<该日>`（「查看当天运动记录 →」）；`<=720px` 链接整行可点（`min-height: 40px`）。
  - 单卡空数据 CTA：整时段只有运动没有饮食时，饮食卡内渲染 `.daily-chart-empty-cta`（“这个时段还没有饮食记录”+「去记第一餐」→ `/meals/new?date=<anchor>`），运动卡不显示该入口。
- 样式集中在 `frontend/src/style.css` 的 `.daily-charts*`、`.daily-chart*`、`.legend-*`、`.chart-tip*`（位于 `.report-stats` 前约 400 行），沿用 `--brand` / `--brand-strong` / `--brand-soft` / `--accent` 绿色主题变量，不新增依赖全局样式重置。
- 图表不修改数据：点击/点按只用于选日、查看完整度与跳转当天记录页；前端不自行重算或补齐每日热量。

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
- API 测试（`npm run test:api`，`backend/tests/*.api.test.ts`）：真实 HTTP 与 `diet_test`，覆盖会话、手动记餐、食物库引用与文本 Agent 估值、Agent 失败/超时不写库且可重试、餐食读取与整餐替换修改（原位保留行 id 与拍照元数据）、草稿确认/幂等、运动记录、联合报告（含手动构造历史 NULL 明细验证未知缺口、`daily` 按本地日补齐：周 7 天/月 31 天/空周全为无记录且 `energyKcalKnown = null`）、困扰与一周计划。
- 浏览器 E2E（`npm run test:e2e`，`frontend/e2e/`）：手动记餐回归、首页 → 记一餐 → 保存 → 返回所选日期列表 → 刷新持久化与首页统计、拍照记餐、修改餐食、修改不存在餐食、旧版后端 404 误报防护（mock `404 NOT_FOUND` 显示“餐食加载失败”并可重试）、记运动抽屉与联合报告、困扰 → 详情 → 计划全流程、日期与报告周期 URL 上下文、手机底部五项导航、报告页每日图表（`report-charts.spec.ts` 5 条：真实数据周/月切换与点击跳转、mock 周报告覆盖完整/部分未知/全未知/无记录状态及 `.chart-tip-body--*` 类、空周 CTA、仅运动 CTA、手机 390×844 触摸点按与跳转）。
- 图表测试策略：真实 API 写入的食物营养总是已知，因此“部分未知 / 全部未知”在浏览器 E2E 中通过 `page.route` mock `/api/reports` 覆盖（与 API 测试用数据库构造历史 NULL 明细互补）；造数统一使用 `page.request`（与页面共享 cookie，不能使用 Playwright 独立的 `request` fixture）；手机用例使用 `test.describe` + `test.use({ viewport: 390×844, hasTouch: true, isMobile: true })` 与 `page.touchscreen.tap`；`docs/screenshots/` 的 4 张截图由不入库的临时脚本生成（真实测试后端造数 + 测试库把两条明细营养置 `NULL` 模拟历史未知），手机截图为视口截图而非 `fullPage`（避免 fixed 底部导航压住图表）。
- 最近一次实测（2026-12-21，第七版；测试库 `diet_test` + Fake Agents）：后端 `npm run typecheck` 通过（退出码 0）；`npm run test:api` 5 个文件 53 条全部通过（12.27s）；前端 `npm run build` 通过（`dist/index.html` 0.64 kB、CSS 52.34 kB、JS 727.97 kB，Vite 提示单个 chunk 超过 500 kB，属 ECharts 按需打包后的已知边界）；`npx playwright test e2e` 8 个文件 16 条全部通过（13.1s）。第六版历史实测为 API 52/52、E2E 11/11。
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
- 报告页图表后续可扩展的方向：把 `DailyBarChart` 改为路由级/异步组件以减小首屏主包（当前 ECharts 按需打包后主包约 728 kB、gzip 约 249 kB）；在页面上提供“本年”切换或按年/按月历史报告浏览；如有可靠依据再为运动图叠加消耗估算（当前运动消耗保持未知、不画 0）。
