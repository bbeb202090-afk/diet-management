# 饮食记录

在手机上按日记录每一餐和运动的基础系统，已接入第二版的拍照记餐草稿与营养报告能力，在第三版完成运动记录与饮食运动联合报告，在第四版完成“我的困扰与行动计划”，在第五版把前端从单页仪表盘（含极简 hash 路由）重构为 Vue Router 多页面导航，并统一打磨了日期导航栏、首页底部两列、困扰页双栏与运动记录页看板布局；第六版让没有营养数据的食物通过现有共享文本 Agent 估算营养（不再显示“热量未知”），并支持修改已添加的餐食；第七版在报告页接入基于 ECharts 的“每日已知摄入热量”和“每日运动时长”两张日期对齐的柱状图，区分完整、部分未知、热量未知与无记录，支持周/月切换、手机点按查看详情，并可从某天跳转到当天的饮食或运动记录；第八版为运动记录加入确定性的 MET 消耗估算（默认参考体重 60kg，不调用 Agent），报告运动统计、文字解读、运动页与首页改用估算口径，报告运动图改为“每日运动消耗热量（kcal）”，区分已估算、消耗未知与无记录；同时旧版后端即使没有 `daily` 或缺少 `daily[].activityEnergyKcalKnown`，前端也会按日回退拉取/补算并画出两张柱状图。第八版之后，首页把原「最近一餐」单卡改为可上下滚动的「今日餐饮」：按当天各餐的用餐时间从早到晚排布全部今日餐食，底部固定显示餐次/明细汇总与滚动提示，未新增后端接口或数据库迁移。

第一版打牢“匿名会话 → 手动记餐 → 营养快照 → 刷新后仍能看到”的链路；第二版加入“照片 → Agent 提议候选 → 用户修改份量 → 后端确认入库”的拍照记餐流程，以及周/月/年报告聚合与文字解读；第三版加入运动记录与饮食运动分开聚合的联合报告，并在页面上增加“记运动”入口、运动总分钟数概览和联合报告卡片；第四版加入困扰增删改查、文字 Agent 困扰分析（可能的影响因素与可尝试行动）、按用户主动勾选纳入本人近 7 天饮食/运动摘要的一周计划草稿，以及可修改/删除单项且幂等保存的“采用计划”；第五版在不改后端接口、匿名会话与第一至四版业务边界的前提下，按页面拆分 views 与公共组件，桌面使用左侧导航、手机使用底部五项导航，首页只保留今日摘要、今日餐饮和快捷入口（后续首页迭代改为按用餐时间滚动的全部今日餐食），日期与报告周期保存在 URL 查询参数中，第四版的困扰、分析、计划分别接入 `/concerns`、`/concerns/:id` 与 `/concerns/:id/plan`。第五版同时对界面做了统一打磨：共享日期导航重做为单行工具栏（日历徽标 + 相对日期胶囊 + 分段步进 / 原生日期选择 / 回到今天，窄屏自动两行），首页“今日餐饮”与“快捷入口”两列等高对齐并美化空态与快捷卡片，`/concerns` 左右卡片等高对齐、空态改为居中虚线徽章，`/activities` 重做为“当天概览 + 运动记录”双栏看板（项目时长占比、带图标徽章与时长胶囊的记录卡、虚线空态与「记下第一次运动」入口）。第六版新增共享文本 Agent 的 `food_nutrition` 任务：手动记餐、草稿确认与修改餐食时，自定义食物、只有份量说明没有克数的食物、以及食物库中营养为空的食物都由现有 `TextAgent` 分析每 100 克营养（无克数时附带按份量说明估算的克数），再由后端函数按份量换算整份营养（当前只接入 `FakeTextAgent`，后端不在本地猜测营养值）；同时新增 `GET/PATCH /api/meals/:id` 整餐替换修改与前端 `/meals/:id/edit` 编辑页。历史遗留的无营养明细仍保持未知、不按 0 计。真实模型适配器仍未实现，真实模型联调尚未执行。第七版在不改匿名会话、报告周期 URL 与 Fake Agent 边界的前提下，为 `GET /api/reports` 增加按本地日补齐的 `daily` 聚合，并在报告页用 `echarts@6.1.0` + `vue-echarts@8.4.0`（按需注册）绘制每日已知摄入热量与每日运动时长：两张图共用同一条日期轴与同一网格，热量图区分“已知/部分未知/热量未知/无记录”（全未知画虚线框“未知”而不是 0 柱），提示框与图下详情条同时给出完整度（例如“已知 139 kcal，2 条食物明细中 1 条可计算”），点击或点按某天可查看详情并通过链接跳到 `/meals?date=…` 或 `/activities?date=…`；整时段无记录时保留空态并提供“去记第一餐”，只有运动没有饮食时热量卡内单独给出“去记第一餐”。第八版把运动图从“运动时长（分钟）”改为“每日运动消耗热量（kcal）”：后端 `backend/src/domain/activity.ts` 用固定 MET × 默认体重 60kg × 时长（小时）确定性估算每条运动消耗并随记录持久化（`met_estimate_v1`，不调用 Agent），`GET/POST /api/activities`、报告总计与 `daily` 的 `activityEnergyKcalKnown` 都使用同一套 `resolveActivityEnergy`（历史 NULL 行读取时按需估算，未知活动类型保持 `null` 不按 0 计）；运动图有估算值时显示 `消耗约 N kcal`、`运动 X 分钟 · N 次运动`、`按 MET 与默认体重 60kg 估算，仅供参考` 与「已估算」徽标，有运动但无法估算时画虚线框「未知」并显示「消耗未知」；报告活动统计卡显示“估算消耗：N 千卡（按 MET，仅供参考）”，运动列表显示“约 N 千卡（估算）”，运动页/首页概览给出估算消耗合计，Fake 报告 Agent 的文案与 caveat 也改为 MET 估算口径。前端新增 `utils/activityEnergy.ts`（镜像后端公式）与 `utils/reportDaily.ts`：旧后端缺 `daily` 且报告非空时按 `[range.start, range.end)` 并行调用 `GET /api/meals?date=` 与 `GET /api/activities?date=` 在浏览器聚合出每日数据；第七版 `daily` 缺 `activityEnergyKcalKnown` 时只为有运动的日期调用 `/api/activities` 补算；`/api/activities` 返回 `estimatedEnergyKcal: null` 时对受支持的活动类型兜底估算，未知类型仍为 `null`；回退加载中显示占位、失败显示错误与“重试加载图表”，不再退化成两张卡各自的空态按钮。

## 已实现

### 第一版

- 匿名会话：HttpOnly Cookie 携带随机令牌，数据库只保存 SHA-256 摘要和过期时间。
- 手动记餐接口：一餐多条明细，支持食物库引用或自定义名称；克数与份量说明至少填一项。
- 营养快照：有食物引用且有克数时按每 100g 数据计算；拿不到数据时第一版当时保持 `NULL`，不猜。第六版起，新写入的未知营养明细改由共享文本 Agent 分析每 100 克营养并由后端按份量换算（见下文“第六版”）；历史遗留的 `NULL` 明细读取时仍保持未知。
- 按日查询：以用户时区的本地日计算半开区间 `[当天 00:00, 次日 00:00)`。
- 写入事务：一餐和全部明细在同一事务内提交，任一条失败整体回滚。
- 前端：响应式 Sakai 风格仪表盘、日期切换、当天汇总、餐次列表、可增删明细的记餐表单、失败保留输入。
- 线上迁移：`db/migrations` 前向迁移，`diet._migrations` 记录已执行文件。

### 第二版

- 拍照记餐（`POST /api/meal-drafts`、`GET /api/meal-drafts/:id`、`POST /api/meal-drafts/:id/confirm`、`DELETE /api/meal-drafts/:id`）：
  - 上传图片后由视觉 Agent 只提议候选（名称、估算克数、置信度、份量描述），后端把候选匹配到食物库并生成**草稿**；草稿不计入当天记录和报告。
  - 草稿状态机 `processing → ready → confirmed`，失败/丢弃为 `failed/discarded`；确认事务用 `SELECT ... FOR UPDATE` 和数据库唯一约束，保证一个草稿最多生成一餐，并发重复确认返回同一餐食。
  - 确认请求只接受 `candidateId/foodId/name/portionGrams/portionNote` 等字段；夹带营养字段会被 strict zod 以 422 拒绝。营养只由后端解析：第二版当时只按食物库重算、未知保持 `NULL`；第六版起未匹配食物库或食物库营养为空的明细改由共享文本 Agent 估算（见下文“第六版”）。
  - 草稿按用户隔离：他人的草稿读/确认返回 404；过期返回 410；未就绪/不可用返回 409。
  - 图片先存入本地 `LocalImageStore`（`backend/.local-storage/meal-images`，已被 gitignore），每次上传限制 10MB。
- 营养报告（`GET /api/reports?period=week|month|year&anchor=YYYY-MM-DD`）：
  - 按用户时区计算半开区间：`week` 周一起始、`month` 自然月、`year` 自然年；三个周期共用同一区间函数 + 同一聚合逻辑。
  - 指标包含餐次（含分餐次）、记录天数、完整天数、部分天数、明细数、已知/未知营养条数、营养覆盖率、已知热量/蛋白质/碳水/脂肪合计、蔬菜天数、拍照/手动餐次数等。
  - 未知营养保留 `NULL`，不当 0；全部未知时合计为 `null`；无明细时覆盖率为 `null`。
  - 报告文字 Agent 只生成自然语言解读并引用后端算好的 `metricKeys`；Agent 失败仍返回 HTTP 200 和统计，只把 `narrative.status` 置为 `unavailable`；空时段返回 `empty=true` / `narrative.status="empty"` 且不调用 Agent。
- 模型接入边界：`backend/src/agents/` 定义 `VisionAgent` / `ReportAgent` / 共享 `TextAgent` 接口、strict zod 输出校验与 Fake 实现；运行时只允许显式配置的 provider，生产环境使用 `fake` 默认直接报错，仅在显式设置 `ALLOW_FAKE_AGENTS_IN_PRODUCTION=true` 的知情演示部署中允许并打印警告（见下文“Railway 部署”）。第六版文本 Agent 新增 `food_nutrition` 任务用于分析未知食物每 100 克营养，份量换算由后端完成。

### 第三版

- 运动记录接口：
  - `POST /api/activities` 支持活动类型、开始时间（带时区的 ISO 8601）、整数分钟时长与可选强度。
  - 活动类型对齐数据库字段：`walking` 步行、`brisk_walking` 快走、`cycling` 骑行、`running` 跑步、`swimming` 游泳、`strength_training` 力量训练；强度沿用模型约束 `light / moderate / vigorous`。
  - 用户身份只来自匿名会话；`GET /api/activities?date=YYYY-MM-DD` 与饮食记录共用 `getLocalDayRange(date, user.timeZone)` 的本地日半开区间，跨午夜按开始时间归属，换时区按会话用户时区计算。
  - 时长非法（非数字、小数、`<=0`、`>1440` 等）返回 422 与 `error.fields.durationMinutes` 字段错误，不写入记录；strict zod 拒绝客户端夹带 `estimatedEnergyKcal` 等字段。
  - **第三版当时**缺少可靠体重/MET 估算依据，`estimated_energy_kcal` 与 `estimation_method` 成对写入 `NULL`，不让模型猜数写库，也不把未知当 0；**第八版起**改为按固定 MET 公式确定性估算并持久化（见下文“第八版”），第三版留下的历史 `NULL` 行在读取时按同一公式解析，未知活动类型仍保持 `NULL`。
- 前端：
  - 头部新增“记运动”入口（窄屏可见，直接跳到 `#activity-form`），保留“记一餐”和“拍照记餐”入口。
  - 新增 `ActivityForm.vue`（运动项目、运动时间、运动时长（分钟）、强度（可选）、保存运动）与 `ActivityList.vue`（当天运动记录，显示项目、时间、分钟数、强度与消耗）；第三版当时的列表显示“消耗未知”，第八版起估算后显示“约 N 千卡（估算）”，无法估算的旧类型仍显示“消耗未知”。
  - 当天概览首卡优先展示运动总分钟数与运动次数；第三版当时没有热量数据也能正常记运动，第八版起概览同时展示“估算消耗约 N 千卡（MET，仅参考）”。
  - 切换日期时用同一个加载令牌并行刷新当天饮食和运动，丢弃过期响应，两者同步切换。
  - 新增 `ReportPanel.vue`：在页面下方展示联合报告，可切换本周/本月（区间锚定当前所选日期）；分别展示运动与饮食统计；覆盖只有饮食、只有运动、两者都没有以及文字解读不可用时仍显示统计的场景。
- 饮食运动联合报告：
  - 扩展已有 `GET /api/reports` 的 `week / month / year`：响应保留旧 `metrics` / `habits` / `narrative`，新增独立的 `diet` 与 `activity` 两组统计；`metrics` 增加 `activityDays`，`habits.evidence` 增加 `activityDates`。
  - 后端分别查询 `meal_logs`（排除草稿）和 `activity_logs`，在 JS 中各自按用户与时间区间独立聚合，**不使用会导致行相乘的 SQL join**；同一天两餐、三次运动分别得到 2 餐与 3 次运动、准确总分钟数，不会变成 6 条。
  - 两组统计 `diet`、`activity` 与原有 `metrics`/`habits` 一起交给已有报告文字 Agent；`FakeReportAgent` 按有无饮食/运动动态生成标题与段落，分别引用饮食指标键与 `activitySessions/activityMinutes/activityDays/activityEnergyKcalKnown`（第三版当时运动消耗恒为 `null`，文字只说明未知、不按 0 计；第八版起有估算值时说明按 MET 估算合计约 N 千卡）。
  - 只有饮食：运动统计为 0、消耗为 `null`，文字解读只讲饮食；只有运动：饮食统计为 0，文字解读只讲运动（第八版起含按 MET 估算的消耗合计）；两者都没有：`empty=true`、`narrative.status="empty"`；文字 Agent 失败：仍返回 HTTP 200 和全部统计，`narrative.status="unavailable"`，页面显示“文字解读暂时不可用”并保留统计卡片。
- 数据库迁移：**第三版不需要新增迁移**。`activity_logs` 表、CHECK 约束（`duration_minutes` 1..1440、`intensity` 枚举、`estimated_energy_kcal`/`estimation_method` 成对 NULL）和 `activity_logs_user_started_idx` 索引在第一版 `db/schema.sql` 中已存在，Prisma `activity_logs` 模型已有全部字段；线上库首次升级只需应用第二版已有的 `db/migrations/002_photo_agent.sql`。
- 测试：新增 `backend/tests/activities.api.test.ts`（8 条）并扩展 `backend/tests/nutrition-reports.api.test.ts`（11 条）；新增 `frontend/e2e/activity.spec.ts`。第三版合计 API 4 个文件 30 条、E2E 4 个文件 4 条（含第一、二版全部回归），均使用真实 PostgreSQL/Express/Vite/Playwright，只替换外部模型调用。

### 第四版

- 困扰与归属：
  - 新增 `GET /api/concerns`、`POST /api/concerns`、`GET/PATCH/DELETE /api/concerns/:id`。困扰归属只来自服务端匿名会话，客户端不能指定 `userId`（strict zod 拒绝未知字段）。
  - `title` trim 后 1..120 字、`description` trim 后 1..2000 字；PATCH 至少提供标题或描述之一，只更新提供的字段；列表按 `updated_at` 倒序并附带最新分析时间与最新计划摘要；删除困扰会级联删除其分析结果、计划与计划项。
  - 前端新增“我的困扰”列表页与详情页；第四版当时采用极简 hash 路由（`#/concerns` → 列表、`#/concerns/<困扰 ID>` → 详情），第五版已整体迁移为 Vue Router history 多页面路由（见下文“第五版”）。
- 文字 Agent 分析困扰：
  - `POST /api/concerns/:id/analyze` 复用现有共享 `TextAgent`（`deps.textAgent`，测试中为 `FakeTextAgent`，模型 `fake-text-v1`）与独立提示词 `CONCERN_ANALYSIS_SYSTEM_PROMPT`（版本 `concern-analysis/v1`），strict zod 校验 `summary/factors/actions/caveats/disclaimer` 后才写入 `concern_analyses`。
  - 分析结果保存为 `latestAnalysis`，刷新详情仍可查看；模型失败返回 502 `AGENT_FAILED`、超时返回 504 `AGENT_TIMEOUT`，均 `retryable: true` 且不写库，页面显示错误与“重试分析”。
  - `POST /api/concerns/:id/plans` 在困扰尚无分析结果时返回 409 `CONCERN_NOT_ANALYZED`。
- 一周计划草稿与近 7 天摘要：
  - `POST /api/concerns/:id/plans` 接受可选的 `availableTime`、`dietaryPreferences`、`activityLimitations`（各 trim 后最多 300 字）与 `includeRecentSummary`（布尔）；使用独立提示词 `WEEKLY_PLAN_SYSTEM_PROMPT`（版本 `weekly-plan/v1`）与 strict zod 校验 `title/summary/items/caveats/disclaimer`，同一事务写入 `weekly_plans`（`status='draft'`）与 `weekly_plan_items`（`category` 为 `diet/activity/other`，`position` 0 起）。
  - **近 7 天摘要默认不纳入**：只有 `includeRecentSummary === true` 时才按会话用户时区计算 `[今天-6 00:00, 明天 00:00)` 的本人饮食和运动统计（复用 `computeReportAggregation` 与 `getRecentDaysRange(timeZone, 7, now)`）并写入 `recent_summary`；缺省或显式 `false` 时不计算、不落库，`recent_summary` 写 SQL `NULL`（`Prisma.DbNull`），数据库 CHECK 约束要求 `include_recent_summary` 与 `recent_summary` 成对一致。请求体夹带 `recentSummary` 等字段被 422 拒绝。
  - 模型失败/超时返回 502/504、`retryable: true` 且不落库，重试成功才保存；失败的重生成不会破坏已有草稿。前端复选框默认未勾选且每次生成成功后重置为未勾选。
- 草稿修改、删除与幂等采用：
  - `GET /api/weekly-plans/:id` 读取计划与单项；`PATCH/DELETE /api/weekly-plans/:id/items/:itemId` 仅允许修改草稿计划的单项（可选 `category`、`title` ≤120 字、`details` ≤500 字，至少提供一项）；采用后再改删返回 409 `PLAN_ALREADY_ADOPTED`；删除最后一项返回 409 `PLAN_LAST_ITEM`；跨会话、跨计划或不存在的项返回 404。
  - `POST /api/weekly-plans/:id/adopt` 在事务内对计划行执行 `SELECT ... FOR UPDATE`：首次采用将状态置为 `adopted` 并写 `adopted_at`，返回 200 `{ alreadyAdopted: false, plan }`；重复或并发调用返回 200 `{ alreadyAdopted: true, plan }`，不产生第二次写入（`adoptedAt/updatedAt/items` 一致）；空计划采用返回 409 `PLAN_EMPTY`。
  - **计划中的运动只是安排**：`category='activity'` 只存在于 `weekly_plan_items`，不会写入 `activity_logs`，不改变 `GET /api/activities` 或 `GET /api/reports` 的实际运动统计。
  - 详情页展示分析结果与计划草稿：可逐项“修改”（安排类别/标题/说明）或“删除”，点击“采用计划”后 `.status-pill` 显示“已采用”、隐藏修改/删除/采用按钮并展示最终安排说明；刷新后仍停留在同一页面且修改内容与采用状态保留。第五版起，困扰编辑/删除与 AI 分析留在详情页 `/concerns/:id`，计划表单、草稿改删与采用移到独立计划页 `/concerns/:id/plan`。
- 数据库迁移：新增幂等前向迁移 `db/migrations/003_concerns_and_plans.sql`，创建 `diet.concerns`、`diet.concern_analyses`、`diet.weekly_plans`、`diet.weekly_plan_items` 四张表（复合归属外键、CHECK、索引、RLS 与注释）；`db/schema.sql` 同步更新，`backend/prisma/schema.prisma` 新增四个模型并重新生成客户端。
- 测试：新增 `backend/tests/concerns-plans.api.test.ts`（10 条）与 `frontend/e2e/concern-plan.spec.ts`（1 条）。第四版当时合计 API 5 个文件 40 条、E2E 5 个文件 5 条（含第一至三版全部回归），均使用真实 PostgreSQL/Express/Vite/Playwright，只替换外部模型调用；第五版更新后的 E2E 结果见下文。

### 第五版（前端多页面导航）

- 路由与直达：引入 `vue-router@^4`（`^4.6.5`），使用 `createWebHistory`，每个页面拥有独立 URL，支持刷新、浏览器后退/前进与直接访问，未知路径重定向回首页 `/`。路由表见下方“前端路由”小节；`router.afterEach` 同步页面标题，`scrollBehavior` 在后退时恢复位置、同页查询参数变化时保持滚动位置。
- 共享布局 `App.vue`：桌面（`>=900px`）为左侧固定侧边导航（品牌、五个页面入口与提示、隐私说明、会话时区）；手机（`<900px`）隐藏侧边栏，显示移动顶栏与底部五项导航（首页 / 饮食 / 运动 / 困扰 / 报告）。当前页面以 `.active` 与 `aria-current="page"` 标出；子路由（如 `/meals/new`、`/concerns/:id/plan`）保持所属栏目选中。匿名会话与食物目录抽到 `state/session.ts` 单例，启动中/失败显示占位卡片；保存提示统一由 `state/toast.ts` 与共享布局展示。
- 首页 `views/HomeView.vue`：只保留今日摘要（读取真实 `GET /api/meals`、`GET /api/activities`，五项统计；热量/蛋白质无已知数据时显示“—”并提示未知条数未按 0 计）、今日餐饮（标题「今日餐饮」，保留「查看今日饮食 →」链接、`.home-recent` 兼容类与 `MealCard.vue` 复用；第八版之前为单张“最近一餐”卡片）和六个快捷入口（记一餐、拍照记餐、记运动、饮食记录、运动记录、报告）。完整列表、表单与报告移到各自页面。首页从 `GET /api/meals?date=<今天>` 取到当天餐食后，用 `todayMeals` computed 在前端按 `eatenAt` 升序重排（同一时间按 `createdAt`、`id` 兜底，不依赖后端返回顺序），从早到晚全部渲染进 `.today-meals-scroll`（`role="region"`、`aria-label="今日餐饮列表，按用餐时间从早到晚排列"`、`tabindex="0"`、`overflow-y: auto`、`overscroll-behavior: contain`，桌面 `max-height: 280px`、`<=640px` 为 `300px`；内嵌 `.meal-card` 去掉外框/圆角/阴影，保留左侧餐次彩色条与虚线分隔）；底部 `.home-recent-foot` 在滚动区外固定显示“今日共 N 餐 · M 条明细”与“按用餐时间从早到晚 · 可上下滚动查看”。无餐时仍为虚线卡片 + 圆形渐变徽章 + 居中提示（“记下第一餐后，今天的每一餐会按用餐时间显示在这里；完整列表在「饮食」页。”）。底部 `.home-grid` 左右两列等高对齐：`.home-recent` 与 `.home-quick` 纵向伸缩，`.home-recent > .card` 与 `.home-quick > .quick-grid` 均 `flex: 1 1 auto`，桌面 `.today-meals-card` 与右侧 `.quick-grid` 底边落在同一水平线；右列 `.quick-grid` 行高统一（约 114px/卡），六张 `.quick-card` 统一图标底色（`quick-card--photo / move / meals / activity / report / primary`）、右上角 `→` 悬停提示与上浮阴影。
- 饮食与录入：`views/MealsView.vue`（`/meals?date=YYYY-MM-DD`）复用 `DateNavigator.vue`，提供“+ 记一餐”和“拍照记餐”入口；`views/MealNewView.vue`（`/meals/new?date=YYYY-MM-DD[&mode=photo]`）提供返回饮食记录的链接、录入日期选择、手动填写/拍照识别标签切换；保存后提示“这一餐已保存”并跳回所选日期的列表 `/meals?date=<该日>`。`MealForm`/`PhotoMeal` 内部交互与文案未改。
- 运动：`views/ActivitiesView.vue`（`/activities?date=...`）展示当天运动汇总卡（`.stat-card--activity`）与运动列表；新增运动改为抽屉（`Teleport` 到 body、`role="dialog"`、`aria-modal="true"`、点遮罩或 Esc 关闭、打开时聚焦首个字段并锁定背景滚动）；`?new=1` 自动打开抽屉，保存后关闭抽屉、提示“这次运动已保存”并刷新当天列表与汇总。运动页布局已重做为 `.activities-board` 双栏看板（`>=1024px` 为约 `0.62fr / 1.38fr` 两列并等高）：左列概览卡为大号分钟数（44px）、「N 次运动」胶囊与图标，2 项及以上运动时追加按项目名称聚合的时长占比条 `.activity-breakdown`（`快走 30 分钟 · 55%` 等，仅由当天真实记录计算），空态时底部显示虚线提示；右列 `ActivityList.vue` 标题带「N 次」胶囊，记录卡改为图标徽章 `.activity-mark` + 项目/时间 + 强度/消耗（`·` 分隔）+ 右侧 `.activity-duration` 时长胶囊，`.activity-list` 用 `grid-auto-rows: 1fr` 撑满列高使最后一张卡底边与概览卡齐平；空态 `.activity-empty` 为虚线边框 + 顶部淡青径向渐变 + 圆形 🏃 徽章，并新增「记下第一次运动」按钮（触发 `create` 事件打开抽屉）。`<1024px` 单栏堆叠，概览卡占满整行并隐藏其内部重复的空态提示。
- 困扰与计划：`views/ConcernsView.vue`（`/concerns`）添加困扰并跳转详情；左右两卡（`.concern-create-card` 与 `.concern-index`）等高对齐：表单卡纵向排列并把 `.form-actions` 用 `margin-top: auto` 固定在底部，列表卡纵向排列、空态/加载/错误区域 `.concern-list-state` 撑满剩余高度并在虚线圆角区域内居中（空态为圆形 🗒️ 徽章 + 标题 + 说明），有困扰时底部用虚线分隔的 `.concern-index-foot` 显示“共 N 条困扰 · 内容只属于当前匿名会话，分析与计划仅供参考”；`views/ConcernDetailView.vue`（`/concerns/:id`）承载困扰编辑/删除、AI 分析与重试，有分析后显示 `.concern-next-step` 计划入口卡片（无计划时链接为“制定一周计划”，已有计划时为“查看一周计划”）；`views/ConcernPlanView.vue`（`/concerns/:id/plan`）承载计划表单（可用时间/饮食偏好/活动限制、近 7 天摘要默认不勾选）与计划卡（草稿修改/删除单项、采用计划、已采用状态与最终安排说明）；无分析时给出“还没有分析结果”与“去分析困扰”链接。详情页返回“← 返回我的困扰”，计划页返回“← 返回困扰详情”。
- 报告：`views/ReportsView.vue`（`/reports?period=week|month&anchor=YYYY-MM-DD`）用 `DateNavigator`（“报告基准日期”）与受控 `ReportPanel.vue` 展示联合报告；周期和基准日期均在 URL 查询参数中，刷新与后退/前进后保持一致。首页快捷入口与记录页链接均带上日期/周期上下文。
- 公共组件与样式：新增 `NavIcon.vue`、`DateNavigator.vue`、`MealCard.vue`（含可选 `footer` 插槽；首页「今日餐饮」改为把页脚放在外层 `.today-meals-card` 底部，不再使用该插槽），`MealList.vue` 复用 `MealCard` 并支持可选 `emptyHint`，`ActivityForm.vue` 新增 `compact` 供抽屉使用；`DateNavigator.vue` 已重做并保留 `.date-card`、`.date-arrow`（`aria-label` 为“前一天/后一天”）、`.date-input`、`.date-label`、`.today-btn` 等既有选择器：左侧 `.date-main` 为绿色渐变日历徽标 `.date-badge` + `.date-caption`（label）+ 大号 `.date-label` + 相对日期胶囊 `.date-label em`（今天 `.is-today` 实心绿，昨天/明天浅绿胶囊），右侧 `.date-controls` 为分段步进 `.date-nav`（SVG 箭头）、带边框胶囊 `.date-picker`（包裹原生 `.date-input`，焦点由 `.date-picker:focus-within` 呈现）与圆角 `.today-btn`（已为今天时 disabled 为柔和态）；`<=720px` 时 `.date-card` 换行、`.date-controls` 占满一行且 `.date-picker` 弹性伸展，`<=640px` / `<=380px` 进一步收紧尺寸；`style.css` 末尾追加第五版布局/侧栏/底栏/日期导航/首页/运动看板/困扰对齐/录入标签/抽屉/返回链接/计划入口与 900px、720px、640px、380px 响应式样式；旧的 `components/ConcernList.vue` 与 `components/ConcernDetail.vue` 已删除（逻辑迁入对应 views）。
- 部署提示：history 模式在 Vite 开发服务器下已自动回退到 `index.html`（直访 `/meals?date=...`、`/concerns/:id/plan` 等返回 200）；生产环境静态托管需把非静态资源请求回退到 `index.html` 并转发 `/api` 到后端。
- 测试：更新并扩展 `frontend/e2e/` 为 6 个文件 8 条用例（新增 `navigation.spec.ts` 覆盖指定日期上下文保存、报告周期 URL 刷新/后退、手机 390px 底部五项导航切换）；后端接口未改，API 5 个文件 40 条继续全部通过。

### 第六版（未知食物营养估算与修改餐食）

- 未知食物营养由现有共享文本 Agent 估算，不在后端本地估算：
  - `TextAgentRequest` 新增 `task: "food_nutrition"`（`AgentName` 新增 `"nutrition"`）；`backend/src/domain/meal.ts` 定义 `FOOD_NUTRITION_PROMPT_VERSION = "food-nutrition/v2"`、`FOOD_NUTRITION_INPUT_SCHEMA_VERSION = "food-nutrition-input/v2"`、`FoodNutritionAgentInput` 与 strict 输出 schema `foodNutritionAgentOutputSchema`（每 100g 的 `kcalPer100g` 必填 0–1000，`proteinGPer100g/carbsGPer100g/fatGPer100g` 可空 0–100，`estimatedGrams` 可空 0–10000）；`prompts.ts` 新增 `FOOD_NUTRITION_SYSTEM_PROMPT`。
  - 分工：**文本 Agent 只做营养分析**（每 100 克营养；输入无克数时按份量说明估算 `estimatedGrams`），**后端函数只做份量换算**。`backend/src/services/meal-nutrition.ts` 的 `resolveMealItems` 先用 `buildMealItems` 算食物库引用（`nutritionSource = "food_reference"`，每 100g × 克数 / 100，四舍五入两位）；对 `nutritionSource === null` 的明细（自定义食物、只有 `portionNote` 没有克数的食物库引用、或食物库四项营养全为 `null`）并行调用 `deps.textAgent.generate`（每条 8 秒超时），输出经 strict zod 校验后由 `calculateNutritionFromAnalysis` 按 `每 100 克值 × 克数 / 100` 计算整份估值（有 `portionGrams` 用输入克数，否则用 `estimatedGrams`；无克数且 `estimatedGrams` 为 `null` 视为非法输出），成功后写入 `nutritionSource = "text_agent"`（四舍五入两位）。任一调用失败或输出非法映射为可重试的 `502 AGENT_FAILED`（“营养估算暂时不可用，请稍后重试”），超时映射为 `504 AGENT_TIMEOUT`（“营养估算暂时超时，请稍后重试”），整次请求不写库、不存在本地兜底。
  - `POST /api/meals`、`PATCH /api/meals/:id` 与草稿确认共用同一解析逻辑；营养调用发生在写事务之外，事务内不持有数据库锁等待模型。草稿确认先在事务外预检预解析，再在行锁内复核；失败不改变草稿状态，可重试确认。`x-test-text: fail | timeout` 仍只被 `FakeTextAgent` 读取，用于模拟营养估算失败/超时。
  - `FakeTextAgent`（模型名 `fake-text-v1`）对营养任务只返回确定性每 100g 表与估算克数，不做份量缩放：米饭 116 kcal/2.6g 蛋白/25.9g 碳水/0.3g 脂肪；米线、米粉、过桥米线 110/2.2/24.5/0.4；番茄炒蛋 85/4.8/3.9/5.6；苹果 52/0.3/13.8/0.2；鸡胸肉 133/24.6/0/2.5；鸡蛋 144/13.3/2.8/8.8；牛奶 54/3/3.4/3.2；面条 110/3.5/22.5/0.8；香蕉 93/1.4/22/0.2；按关键字首匹配，未命中用默认 150/8/15/6；输入无克数时 `estimatedGrams` 返回 100，有克数时返回 `null`。真实模型适配器仍未实现。
- 读取与修改餐食：
  - 新增 `GET /api/meals/:id`（`getMeal`）与 `PATCH /api/meals/:id`（`updateMeal`）：`PATCH` 为**整餐替换**，请求体结构同 `POST`，`items` 是修改后的完整明细（1–50 条），每条可带该餐已有明细的可选 `id`。显式 `id` 优先并校验归属与去重（422 字段 `items.N.id`）；未带 `id` 时按相同 `foodId` 匹配第一条尚未占用的旧明细，匹配不到则新增；未出现的旧明细删除。未匹配到食物库的明细重新走文本 Agent；不存在的餐食或跨会话返回 `404 MEAL_NOT_FOUND`（“餐食不存在”），成功返回 `200` 与完整餐食 DTO。
  - 原地更新保留明细行 `id` 及拍照确认写入的 `food_group`、`cooking_style`、`source_candidate_id`；`meal_logs.source` 与 `recognition_draft_id` 不变，拍照确认的餐食修改后仍是 `source='photo'` 并关联原草稿。校验失败或 Agent 失败/超时（502/504）不修改原餐食。
  - 前端：`api/meals.ts` 新增 `getMeal`、`updateMeal` 与明细可选 `id`；`MealForm.vue` 接受可选 `meal` prop 进入编辑模式（带出餐次、时间、明细，提交 `PATCH`，标题“修改餐食”、按钮“保存修改”，创建模式保持“记一餐”/“保存这一餐”与既有 `#meal-form` 不变）；新增 `views/MealEditView.vue` 与路由 `/meals/:id/edit`（名称 `meal-edit`）：仅在后端返回 `404 MEAL_NOT_FOUND` 或 422 时显示“餐食不存在”并可返回饮食记录；若旧版后端对 `GET /api/meals/:id` 返回通用 `404 NOT_FOUND`（接口不存在），页面显示“餐食加载失败”并提示“当前后端服务尚未更新”，提供“重试”与返回链接，不再误报餐食被删除；`MealCard.vue` 新增“修改”链接，保存成功后提示“这一餐已更新”并返回 `/meals?date=<该餐日期>`。
  - 文案调整：`App.vue` 侧栏/页脚、`HomeView.vue` 头部说明改为“没有营养数据的食物由文本 Agent 估算；历史遗留未知保持未知、不按 0 计”；`MealForm.vue` 对营养为空的库食物显示“（营养待估算）”，提示“没有营养数据的食物由文本 Agent 分析每 100 克营养，再按份量换算热量”；`PhotoMeal.vue` 的未匹配/多匹配/匹配但营养为空提示改为“营养待估算/营养由文本 Agent 估算”，保留“已匹配食物库：/未匹配到食物库”。历史遗留明细的“热量未知”与首页“未知条数未计入热量汇总”仍保留，仅用于旧数据或非 API 写入。
- 数据库迁移：新增幂等 `db/migrations/004_demo_foods.sql`，按固定 UUID（与 `backend/scripts/prepare-test-db.ts` 一致）插入 4 条演示食物（米饭、番茄炒蛋、苹果、鸡胸肉，`source_name = '演示食物库'`），按 `id` 或 `name` 去重，不覆盖已有食物。线上库需在本地执行一次 `npm run db:migrate`；本仓库未修改已上线 `DATABASE_URL` 或 Supabase 现有数据。
- 测试：`backend/tests/meals.api.test.ts`（15 条，新增文本 Agent 估算/失败超时/GET/PATCH 修改与原位匹配等）、`recognition-drafts.api.test.ts`（8 条，新增未匹配草稿营养估算、失败超时重试、修改拍照确认餐食保留元数据）、`nutrition-reports.api.test.ts`（11 条，新增历史 NULL 明细读取保持未知且报告不当 0）同步更新；`frontend/e2e/meal-persistence.spec.ts`、`photo-meal.spec.ts` 按 Fake 文本 Agent 估值更新断言，新增 `frontend/e2e/meal-edit.spec.ts`（修改餐食、不存在餐食、旧版后端 404 误报防护 3 条）。第六版实测 API 5 个文件 52/52 通过，E2E 7 个文件 11/11 通过（见下文“最近一次实际执行结果”）。

### 第七版（报告页每日热量与运动图表）

- 后端按日聚合（不改接口路径、匿名会话与 Fake Agent 边界）：
  - `GET /api/reports` 响应新增 `daily` 数组（`ReportDailyPoint`），按会话用户时区用 Luxon 从 `range.startDate` 逐日补齐到 `range.endDate` 前的每个本地日（周 7 条、月 28–31 条、年 365/366 条），字段：`date`、`mealCount`、`itemCount`、`itemsWithKnownEnergy`、`itemsWithUnknownEnergy`、`energyKcalKnown`、`activitySessions`、`activityMinutes`（第八版新增 `activityEnergyKcalKnown`，见下文“第八版”）。
  - 与总聚合使用同一批已确认记录（草稿不计入）：无餐日 `mealCount = 0`、`itemCount = 0`、`energyKcalKnown = null`；有餐但全部明细热量未知（历史遗留 `nutrition_source = NULL`）时 `mealCount > 0`、`itemsWithKnownEnergy = 0`、`energyKcalKnown = null`，不按 0 计；部分明细已知时 `energyKcalKnown` 只合计已知明细（两位小数）。`diet` / `activity` / `metrics` / `habits` / `narrative` 与 `ReportAgentInput` 均未改，文字 Agent 不接收 `daily`。
- 前端图表依赖与注册：
  - 新增 `echarts@6.1.0` 与 `vue-echarts@8.4.0`（因既有 vitest peer 冲突使用 `npm install echarts vue-echarts --legacy-peer-deps`，已写入 `frontend/package.json` 与 `package-lock.json`）；`frontend/src/main.ts` 引入 `vue-echarts/style.css`（v8 的 `<x-vue-echarts>` 自定义元素需要该样式保证 100% 宽高）。
  - `frontend/src/components/DailyBarChart.vue` 按需注册 `CanvasRenderer`、`BarChart`、`CustomChart`、`GridComponent`、`TooltipComponent`、`AriaComponent`，没有整包引入 ECharts。
- 两张日期对齐的图（`ReportDailyCharts.vue` 渲染，位于 `.report-panel` 统计卡上方）：
  - **每日已知摄入热量**（绿色渐变柱 `#2f7d5b → #8fd0ad`，单位 pill `kcal`）与**每日运动时长**（青绿渐变柱 `#2c8a82 → #8ad2c8`，单位 pill `分钟`；第八版已改为“每日运动消耗热量”，单位 `kcal`）共用 `report.daily` 的同一个日期轴和同一套 `GRID = { left: 46, right: 12, top: 22, bottom: 42 }`；桌面画布高 240px，`<=720px` 为 216px，x 轴标签为 `M/D`。周视图 7 天全部显示标签（`interval: 0`、`hideOverlap: false`，手机上 7 个标签也都在），月视图交给 ECharts 自动隐藏重叠标签。
  - 饮食图：无记录日留空；热量全部未知日不画 0 柱，改用 custom series 画琥珀色虚线框和“未知”文字；部分未知日画已知部分的柱，并在柱顶加琥珀色圆点；第七版运动图：`activityMinutes <= 0` 留空（第八版改为按 `activityEnergyKcalKnown` 画估算消耗柱，无法估算但有运动时画“未知”虚线框）。柱宽 `barMaxWidth: 26`、圆角、选中日加深色描边，关闭 hover 放大（`emphasis.disabled`）。
- 完整度提示框与详情条：
  - tooltip 为 `trigger: "axis"` 的 HTML 提示框（`confine: true` 限制在画布内、`transitionDuration: 0`、`axisPointer.type: "shadow"`），与图下方 `.daily-chart-footer` 同步展示当前选中日：
  - 饮食完整日：徽标「完整」，主文案 `已知 {n} kcal，{itemCount} 条食物明细中 {known} 条可计算`；部分未知日：徽标「部分未知」，主文案相同，并追加 `另有 {unknown} 条食物明细热量未知，未计入合计`；全部未知日：徽标「热量未知」，主文案 `热量未知`，副文案 `{itemCount} 条食物明细均不可计算，未按 0 计`；无餐日：徽标「无记录」，主文案 `无记录`，副文案 `这一天还没有饮食记录`。
  - 运动：第七版当时有记录显示 `运动 {minutes} 分钟` + `{sessions} 次运动`、徽标「已记录」；无记录 `无记录` + `这一天还没有运动记录`、徽标「无记录」。（第八版改为估算消耗文案，见下文“第八版”。）
- 选日、跳转与空态：
  - 默认选中基准日期（`anchor`，不在 `points` 时取首日）；监听 `@zr:click`，用 `chart.convertFromPixel({ xAxisIndex: 0, yAxisIndex: 0 }, [x, y])` 把点击/触摸位置换算成日期下标（失败时回退网格几何计算），忽略网格外点击；选中后经 `nextTick` 调 `chart.dispatchAction({ type: "showTip", seriesIndex: 0, dataIndex })`，触摸点按同样触发。
  - 详情条右侧链接：饮食图 `查看当天饮食记录 →` 指向 `/meals?date=<该日>`，运动图 `查看当天运动记录 →` 指向 `/activities?date=<该日>`；手机下链接整行可点（`min-height: 40px`）。
  - 整时段没有任何饮食和运动：`ReportDailyCharts.vue` 渲染 `.report-empty.daily-charts-empty`（“这个时段还没有饮食或运动记录” +「去记第一餐」→ `/meals/new?date=<anchor>`），`.report-stats` 与图表不渲染，`.report-disclaimer` 仍显示。只有运动没有饮食：保留 `.report-stat--diet`“暂无饮食记录”，运动图正常画柱，热量卡内显示 `.daily-chart-empty-cta`“这个时段还没有饮食记录”+「去记第一餐」，运动图不显示该入口。
  - `ReportPanel.vue` 保留 `.report-panel`、`.report-tab.active`、`.report-stat--activity`、`.report-stat--diet` 等既有选择器与文案；统计卡、文字解读降级提示与 `.report-disclaimer` 结构不变。第七版当时 `ReportDailyCharts.vue` 对缺少 `daily` 的旧响应容错为空数组（第八版起改为按日回退拉取并画出图表，见下文“第八版”）。
- 样式：`frontend/src/style.css` 新增约 400 行图表样式（`.daily-charts*`、`.daily-chart*`、`.legend-*`、`.chart-tip*`），沿用现有绿色主题变量（`--brand: #2f7d5b`、`--brand-strong: #22694a`、`--brand-soft: #e8f3ec`、`--accent: #e89b46`）与侧栏/底部导航；`<=720px` 收紧卡片 padding 与画布高度。
- 测试与截图：
  - 后端 `backend/tests/nutrition-reports.api.test.ts` 新增 `daily` 用例（周 7 天、月 31 天、空周全为无记录/null 且不影响既有统计），API 5 个文件 **53/53** 通过。
  - 新增 `frontend/e2e/report-charts.spec.ts` 共 5 条（文件顶层 `test.use({ timezoneId: "Asia/Shanghai", locale: "zh-CN" })`）：① 真实数据桌面流程：两张画布宽度/高度对齐（240px）、默认选中锚点 12-09、点击 12-08 与运动图 12-10 的详情条+提示框、跳转 `/meals?date=2026-12-08` 与 `/activities?date=2026-12-10`、后退后切「本月」验证 2026-12-01 至 2027-01-01 的 31 天轴并点击 12-10；② mock 周报告覆盖 12-07 完整 353 kcal、12-09 部分未知 139 kcal（1/2 可计算）、12-10 全未知、12-08 无记录，以及运动图有记录/无记录的 `.chart-tip-body--*` 状态类；③ 空周 `.report-empty` 文案、无图表/统计卡、`.report-disclaimer` 可见、“去记第一餐”跳到 `/meals/new?date=2026-12-09` 且 `#meal-form` 日期回填；④ 只有运动时 `.report-stat--diet`“暂无饮食记录”、饮食图 `.daily-chart-empty-cta` 与运动图正常画柱；⑤ 手机 `390×844`（`hasTouch: true, isMobile: true`）画布高 216、两图尺寸一致，`page.touchscreen.tap` 点按饮食图 12-10 与运动图 12-08 显示提示框并 `.tap()` 跳转。E2E 8 个文件 **16/16** 通过。
  - 截图脚本用真实测试后端造一周数据（12-07 至 12-13），并把 12-10 的一条“神秘汤”和 12-11 的“手作浓汤”明细营养字段置 `NULL` 模拟历史遗留未知，生成 4 张截图到 `docs/screenshots/`：`reports-charts-desktop.png`（1440×1000 桌面周视图，点选 12-10 部分未知）、`reports-charts-desktop-month.png`（桌面月视图 31 天轴）、`reports-charts-mobile.png`（390×844 手机点按 12-10）、`reports-charts-mobile-activity.png`（手机点按 12-12 运动图，“运动 60 分钟 / 2 次运动”）。截图时无 console error/warning。
- 第七版当时实测 API 5 个文件 **53/53**、E2E 8 个文件 **16/16**，后端 typecheck 与前端 build 通过（详细数字与失败修复见下文“第七版历史结果”）；第八版更新后的实测结果见下一节。

> 第七版截图与实测记录保留为历史；第八版更新后的截图（运动图显示估算消耗 kcal）与 E2E 见下文。

### 第八版（运动消耗 MET 估算与报告图表旧后端兼容）

- 后端运动消耗估算（确定性公式，不调用 Agent）：
  - `backend/src/domain/activity.ts` 定义 `ACTIVITY_ENERGY_DEFAULT_WEIGHT_KG = 60`、`ACTIVITY_ENERGY_ESTIMATION_METHOD = "met_estimate_v1"`、`ACTIVITY_ENERGY_CALCULATION_VERSION = "met-v1"`；基础 MET：`walking` 3.5、`brisk_walking` 4.3、`cycling` 6.8、`running` 8.3、`swimming` 7.0、`strength_training` 3.8；强度系数：`light` 0.8、`moderate` 1、`vigorous` 1.3，省略强度按 1。公式 `kcal = round2( round2(基础 MET × 强度系数) × 60 × durationMinutes / 60 )`。常见样例：快走 30 分钟中等 129、步行 30 分钟省略强度 105、步行 30 分钟 `light` 84、`vigorous` 136.5、步行 20 分钟省略强度 70、步行 15 分钟省略强度 52.5、快走 25 分钟省略强度 107.5、快走 20 分钟省略强度 86、骑行 40 分钟省略强度 272、骑行 35 分钟省略强度 238、步行 10 分钟省略强度 35。
  - `estimateActivityEnergy(activityType, durationMinutes, intensity)` 只对受支持的六种类型和合法时长返回估算；`createActivity` 写入时同时持久化 `estimated_energy_kcal`、`estimation_method`、`met_value`、`weight_kg`、`calculation_version`（不修改数据库结构，沿用第一版已有的列与 CHECK 约束：能量列与 `estimation_method` 必须成对 NULL 或成对非空；客户端夹带热量字段仍 422）。
  - `resolveActivityEnergy(row)`：有存储值优先返回；历史 `NULL` 行且 `activity_code` 为受支持类型时按同一公式即时解析（`estimationMethod = "met_estimate_v1"`）；`activity_code` 为空或不在支持列表（如 `legacy_unknown`）时保持 `null`，**不按 0 计**。`toActivityDto`、`listActivities`、`createActivity`、`reports.ts` 的总计与每日 `daily` 聚合均使用该函数，因此历史运动记录也会进入报告估算合计。
  - `ReportDailyPoint` 新增 `activityEnergyKcalKnown: number | null`（无运动或全部运动无法估算时为 `null`）；`activity.activityEnergyKcalKnown` 与 `metrics.activityEnergyKcalKnown` 不再是恒 `null`，形状不变。`FakeReportAgent` 有能量时文案改为“运动消耗按活动类型、强度与时长用 MET 估算合计约 N 千卡（默认体重 60kg，仅供参考）”，caveat 为“运动消耗为按 MET 与默认体重 60kg 估算的参考值，不代表实测消耗。”；无法估算时仍说明未知、不按 0 计。
- 前端估算镜像：
  - 新增 `frontend/src/utils/activityEnergy.ts`：`round2`、`estimateActivityEnergy`、`activityEnergyKcal`，常量与公式逐项镜像后端（注释注明两端需保持同步）；`activityEnergyKcal(activity)` 优先使用服务端 `estimatedEnergyKcal`，旧后端恒返回 `null` 时对受支持类型用同一公式兜底估算，`activityType` 为空/未知保持 `null`。
- 报告图表与运动数据（`ReportDailyCharts.vue`、`DailyBarChart.vue`、新增 `utils/reportDaily.ts`）：
  - `ReportDailyPoint.activityEnergyKcalKnown` 在 `api/reports.ts` 中设为可选（`?: number | null`）以兼容第七版响应。
  - 旧后端回退：`report.empty === true` 时仍显示整段空态（“这个时段还没有饮食或运动记录”+「去记第一餐」）；`daily` 缺失或为空数组但报告非空时，`fetchFullDailyFallback(report)` 按 `localDatesInRange(range.start, range.end)`（半开区间 `[start, end)`）逐日并行调用 `GET /api/meals?date=` 与 `GET /api/activities?date=`，用 `pointFromDay` 生成与后端相同结构的 `ReportDailyPoint[]`；`daily` 存在但每一项 `activityEnergyKcalKnown === undefined` 时，`enrichActivityEnergyForDays(daily)` 只为 `activitySessions > 0` 或 `activityMinutes > 0` 的日期调用 `GET /api/activities?date=` 补算，其余日期补 `null`，已有字段的点保持不变。加载期间显示加载占位（`aria-busy="true"`），失败时显示错误 +「重试加载图表」，不会掉到单卡空态按钮。
  - 运动图改为**每日运动消耗热量**（单位 `kcal`，图例「估算消耗 / 消耗未知 / 无记录留空」）：`activityEnergyKcalKnown` 非空时画青绿柱（柱高为该日估算 kcal），详情条与提示框主文案 `消耗约 {energy} kcal`，副文案 `运动 {minutes} 分钟 · {sessions} 次运动`，extra `按 MET 与默认体重 60kg 估算，仅供参考`，徽标「已估算」，状态类 `chart-tip-body--activity` / `daily-chart-badge--activity`；有运动（`activitySessions > 0` 或 `activityMinutes > 0`）但能量为 `null` 时不画 0 柱，改用 custom series 画虚线框「未知」，主文案 `消耗未知`，副文案 `运动 {minutes} 分钟 · {sessions} 次运动（未估算消耗，未按 0 计）`，徽标「消耗未知」，状态类 `chart-tip-body--activity-unknown` / `daily-chart-badge--activity-unknown`；无运动留空，徽标「无记录」。yAxis `minInterval: 0`。
  - 饮食图逻辑不变（完整/部分未知/热量未知/无记录，提示框与详情条同步显示“已知 N kcal，X 条食物明细中 Y 条可计算”等）。
- 其他页面与文案统一为 MET 估算口径：
  - `ReportPanel.vue` 活动统计卡：合计非空显示“估算消耗：{N} 千卡（按 MET，仅供参考）”，`null` 显示“消耗：未知（未按 0 计）”；`ActivityList.vue` 每条显示“约 {Math.round(N)} 千卡（估算）”或“消耗未知”；`ActivitiesView.vue` 与 `HomeView.vue` 概览卡汇总当天/今日估算消耗合计“估算消耗约 N 千卡（MET，仅参考）”；`ActivityForm.vue`、`ActivitiesView.vue`、`HomeView.vue`、`App.vue` 侧栏脚注/免责声明和 `ReportPanel` 的免责声明统一说明“按 MET 与默认体重 60kg 估算，仅参考，不代表实测消耗”。
- 测试与截图：
  - 后端测试：`activities.api.test.ts`（10 条）覆盖快走 30 分钟中等 129 / `met_estimate_v1`、省略强度 52.5/107.5/272、强度越高消耗越大（84/105/136.5）、历史 NULL 行解析（272/105/未知类型保持 NULL）且报告合计 377（未知不参与也不按 0 计）；`nutrition-reports.api.test.ts`（12 条）把周/月/年运动合计更新为 457（129+56+272），校验 `daily[0] = 457`、无运动日 `null`、空周 `activityEnergyKcalKnown: null`、月度每日能量合计与总计一致、边界周内 121（12-07=35、12-13=86）、同日两餐三次运动 457、只有运动（快走 30 分钟中等 = 129，`daily` 12-09 完整对象断言）与只有饮食/空时段仍 `null`；`concerns-plans.api.test.ts`（10 条）近 7 天摘要 `activity.activityEnergyKcalKnown = 160`（快走 25 中等 107.5 + 步行 15 中等 52.5）。`backend/tests/nutrition-reports.api.test.ts` 与 `activities.api.test.ts` 的测试类型同步新增 `activityEnergyKcalKnown`。
  - 前端 E2E：`report-charts.spec.ts` 扩到 7 条：mock 周报告覆盖 12-07 457、12-09 238、12-11 `activityEnergyKcalKnown: null`（有运动但消耗未知）与无记录留空，断言标题“每日运动消耗热量”、单位 `kcal`、图例、已估算/消耗未知/无记录文案与 `chart-tip-body--activity-unknown`；真实数据 12-08 骑行 272、12-09 步行 105、12-10 步行 70、周合计 447，只有运动（步行 30 分钟 105），手机骑行 35 分钟 238、步行 20 分钟 70；新增“旧后端报告没有 daily 时：前端按日回退拉取并画出两张柱状图与估算消耗”（mock `/api/reports` 删 `daily` 且运动合计 `null`、mock `/api/activities` 返回 `estimatedEnergyKcal: null`，断言周 7 天与月 31 天按 `[start, end)` 拉取、`消耗约 129 kcal`）与“v7 旧后端 daily 缺少运动能量字段时：只为有运动的日期补算消耗”（断言只请求 `["2026-12-09"]`、105 kcal）两条；`activity.spec.ts` 改为断言概览“估算消耗约 129 千卡（MET，仅参考）”、列表“约 129 千卡（估算）”、报告统计卡“估算消耗：129 千卡（按 MET，仅供参考）”、运动图 `消耗约 129 kcal` 与「已估算」。本轮实测 API 5 个文件 **55/55**、E2E 8 个文件 **18/18**，详见下文“最近一次实际执行结果”。
  - 截图 4 张已重拍（临时脚本用真实测试后端造 2026-12-07 至 12-13 数据，周汇总 10 餐 / 18 条明细（16 已知、2 未知）/ 已加热量 2413.7 kcal，运动 7 次 / 200 分钟 / 5 天 / MET 估算 965 kcal；运动图显示估算消耗 kcal 与 MET 提示）：`docs/screenshots/reports-charts-desktop.png`、`reports-charts-desktop-month.png`、`reports-charts-mobile.png`、`reports-charts-mobile-activity.png`，逐张说明见下文“最近一次实际执行结果”的“截图”条目。

### 首页「今日餐饮」滚动列表（第八版后迭代）

- 范围：只改前端 `frontend/src/views/HomeView.vue`、`frontend/src/style.css`、E2E 与文档；不改后端接口、Fake Agent 边界、匿名会话、数据库结构或迁移，也不改动第八版报告图表、MET 估算与旧后端回退逻辑。
- 标题与兼容：首页左列仍使用 `.home-recent` 并追加 `.today-meals`，标题由“最近一餐”改为「今日餐饮」，保留 `#today-meals-title`、`查看今日饮食 →` 链接（`/meals?date=<今天>`）与既有空态；不再出现“仅显示最近一餐”文案。
- 排序与渲染：`HomeView.vue` 移除只取最新一条的 `recentMeal`，新增 `todayMeals` computed，对 `GET /api/meals?date=<今天>` 的结果按 `eatenAt` 时间戳升序排序（相同时间按 `createdAt`、再按 `id` 排序），从早到晚用 `v-for` 复用 `MealCard` 渲染全部今日餐食（含加餐等任意餐次）。即使旧后端/接口返回乱序，页面顺序仍按用餐时间排列。
- 滚动结构：有餐时渲染 `.card.today-meals-card`（`display: flex; flex-direction: column; min-height: 0`），内部 `.today-meals-scroll` 为可聚焦滚动区（`flex: 1 1 auto; min-height: 0; max-height: 280px; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch`，细滚动条；`<=640px` 时 `max-height: 300px` 并收紧卡片内边距），`role="region"`、`aria-label="今日餐饮列表，按用餐时间从早到晚排列"`、`tabindex="0"` 支持键盘方向键/PageUp/PageDown/Home/End；`.today-meals-scroll .meal-card` 去掉外层边框/圆角/阴影/背景，保留左侧餐次色条并用 `border-top: 1px dashed var(--line)` 分隔相邻餐食。
- 固定页脚：`.home-recent-foot` 移出 `MealCard` 的 `footer` 插槽，直接放在 `.today-meals-card` 底部、滚动区域之外（`flex: 0 0 auto; margin-top: auto`），左侧 `.home-recent-foot-count` 显示“今日共 N 餐 · M 条明细”，右侧 `.home-recent-foot-note` 显示“按用餐时间从早到晚 · 可上下滚动查看”；滚动列表时页脚保持不动。
- 布局与空态：`.home-grid { align-items: stretch }`、`.home-recent`/`.home-quick` 纵向 flex、`.home-recent > .card` 与 `.home-quick > .quick-grid` 设 `flex: 1 1 auto` 的等高规则保留；桌面（`>=1080px` 两列）有记录时 `.today-meals-card` 与 `.quick-grid` 底边对齐（卡片内容超过 280px 后在卡片内部滚动，不撑高右列到任意高度）；无餐时仍渲染 `.card.empty-state`，文案为“今天还没有记录 / 记下第一餐后，今天的每一餐会按用餐时间显示在这里；完整列表在「饮食」页。”，底边同样与快捷入口对齐。
- 测试：新增 `frontend/e2e/today-meals.spec.ts`（mock `/api/meals?date=` 返回乱序 4 餐、mock `/api/activities` 为空），断言标题/链接/旧文案消失、DOM 顺序与时间文案（早餐 07:30 → 午餐 12:10 → 加餐 15:00 → 晚餐 18:40）、页脚位于滚动区外、`scrollHeight > clientHeight` 且滚动到底后最后一条完整可见、页脚位置不变、键盘 Home/End 可滚动；`meal-persistence.spec.ts` 改为在 `.home-recent .today-meals-scroll` 内验证新餐并检查页脚汇总/滚动提示，`activity.spec.ts` 注释同步为“今日餐饮”。实测见下文“最近一次实际执行结果”。

## 运行结构

```text
浏览器 (Vue 3 + Vite, :5173)
        │  /api 开发期由 Vite 代理
        ▼
Express + TypeScript (:3000)
        │  单例 PrismaClient
        ▼
Supabase PostgreSQL · schema diet
```

部署时前端仍使用相对路径 `/api`，由同域反向代理转发到 Express；数据库凭证、会话密钥和模型密钥只放在后端环境变量中，不写入仓库、前端或日志。

测试链路使用独立端口与独立配置：

```text
Playwright (:5174 前端) → Vite 代理 → 测试后端 (:3001，启动时注入 Fake Agent) → PostgreSQL diet_test (:55432)
```

### 前端路由

| 路径 | 命名路由 | 页面 / 查询参数 |
|---|---|---|
| `/` | `home` | 今日概览：今日摘要、今日餐饮（按用餐时间滚动的全部今日餐食）、快捷入口 |
| `/meals` | `meals` | 饮食记录列表；`?date=YYYY-MM-DD` 指定查看日期（缺省为今天） |
| `/meals/new` | `meal-new` | 记一餐；`?date=YYYY-MM-DD` 为录入日期，`&mode=photo` 切到拍照识别标签 |
| `/meals/:id/edit` | `meal-edit` | 修改已添加的餐食；不存在或非法 id 显示“餐食不存在” |
| `/activities` | `activities` | 运动记录；`?date=YYYY-MM-DD` 指定日期，`&new=1` 自动打开新增运动抽屉 |
| `/concerns` | `concerns` | 我的困扰列表与添加表单 |
| `/concerns/:id` | `concern-detail` | 困扰详情：编辑/删除、AI 分析、计划入口 |
| `/concerns/:id/plan` | `concern-plan` | 一周计划：生成/编辑/删除草稿单项、采用与查看 |
| `/reports` | `reports` | 周报/月报；`?period=week\|month&anchor=YYYY-MM-DD` |
| `/:pathMatch(.*)*` | — | 未知路径重定向到 `/` |

日期参数缺省或非法时回退为浏览器本地今天（`normalizeDateQuery`）；缺少或非法 `period` 时回退为 `week`。记录页/运动页切换日期、报告页切换周期与基准日期使用 `router.push`（保留后退历史）；录入页内切换日期/模式与运动抽屉关闭时移除 `new=1` 使用 `router.replace`。

## 目录

| 路径 | 职责 |
|---|---|
| `frontend/src/App.vue` | 共享布局：桌面侧边栏 / 手机顶栏与底部五项导航、会话启动占位、`RouterView`、页脚与 toast |
| `frontend/src/main.ts` | 创建 Vue 应用并挂载 router；引入 `vue-echarts/style.css`（v8 自定义元素样式） |
| `frontend/src/router/index.ts` | Vue Router（history 模式）路由表、兜底重定向、滚动行为与页面标题 |
| `frontend/src/views/HomeView.vue` | 今日概览：今日真实统计（未知显示“—”）、未知提示、运动卡估算消耗合计（“估算消耗约 N 千卡（MET，仅参考）”）、今日餐饮（`todayMeals` 按 `eatenAt` 升序；`.today-meals-card` 内 `.today-meals-scroll` 可上下滚动、底部固定 `.home-recent-foot` 显示“今日共 N 餐 · M 条明细”与“按用餐时间从早到晚 · 可上下滚动查看”，无餐时虚线空态）与六个快捷入口；底部两列等高对齐 |
| `frontend/src/views/MealsView.vue` | 饮食记录列表：`?date=` 日期导航、当天列表、进入手动/拍照录入 |
| `frontend/src/views/MealNewView.vue` | 记一餐：`?date=` 默认日期、手动填写 / 拍照识别切换（`?mode=photo`）、保存后返回该日列表 |
| `frontend/src/views/MealEditView.vue` | 修改餐食：`GET /api/meals/:id` 加载并复用 `MealForm` 编辑模式，保存后提示“这一餐已更新”并返回该餐日期的列表；仅 `404 MEAL_NOT_FOUND` 或 422 显示“餐食不存在”；旧版后端返回通用 `404 NOT_FOUND` 时显示“餐食加载失败”与“当前后端服务尚未更新”提示，并提供“重试”与返回链接 |
| `frontend/src/views/ActivitiesView.vue` | 运动记录：`?date=` 日期导航、双栏看板（当天概览含估算消耗合计 + 项目时长占比 `.activity-breakdown`、运动记录）、新增运动抽屉（`?new=1` 自动打开） |
| `frontend/src/views/ConcernsView.vue` | 我的困扰：左侧添加困扰表单（字段/服务端错误回填）与右侧列表等高对齐，空态虚线徽章、状态标签、底部统计页脚，进入详情 |
| `frontend/src/views/ConcernDetailView.vue` | 困扰详情：编辑/删除困扰、分析困扰与重试、已有分析时的计划入口卡片 |
| `frontend/src/views/ConcernPlanView.vue` | 一周计划页：补充条件 + 摘要勾选、生成草稿、单项修改/删除、采用计划与已采用状态 |
| `frontend/src/views/ReportsView.vue` | 报告页：`?period=&anchor=` 由 URL 管理，复用日期导航与联合报告卡片 |
| `frontend/src/state/session.ts` | 匿名会话与食物目录单例启动（`ensureSession` + `getFoods`） |
| `frontend/src/state/toast.ts` | 跨页面保存提示 toast |
| `frontend/src/components/NavIcon.vue` | 侧边栏/底部导航的五个内联 SVG 图标 |
| `frontend/src/components/DateNavigator.vue` | 共享日期导航：日历徽标 + 本地化日期 + 相对日期胶囊；分段前一天/后一天、原生日期输入胶囊、回到今天（今天时禁用）；窄屏两行 |
| `frontend/src/components/MealCard.vue` | 共享单餐卡片（首页今日餐饮滚动列表与饮食列表复用），支持可选 `footer` 插槽（当前首页改为在 `.today-meals-card` 底部固定页脚，未使用插槽），并提供“修改”链接进入 `/meals/:id/edit` |
| `frontend/src/components/MealForm.vue` | 多明细手动记餐/修改餐食表单（可选 `meal` 进入编辑模式）、提交状态、字段错误回填；营养为空时提示由文本 Agent 估算 |
| `frontend/src/components/MealList.vue` | 当天餐次与营养展示（复用 `MealCard`） |
| `frontend/src/components/ActivityForm.vue` | 记运动表单：运动项目、时间、时长、可选强度、字段错误回填、MET 估算口径提示（默认体重 60kg，仅参考）；`compact` 模式用于抽屉 |
| `frontend/src/components/ActivityList.vue` | 当天运动记录展示：标题计数胶囊、图标徽章记录卡（项目、时间、强度、“约 N 千卡（估算）”或“消耗未知”、时长胶囊）、虚线空态（圆形徽章 +「记下第一次运动」）与加载/错误态 |
| `frontend/src/components/ReportPanel.vue` | 受控的饮食运动联合报告卡片：报告头部与时段切换、`ReportDailyCharts`、统计卡片（非空时；活动卡显示“估算消耗：N 千卡（按 MET，仅供参考）”或“消耗：未知（未按 0 计）”）、文字解读/降级提示与免责声明 |
| `frontend/src/components/ReportDailyCharts.vue` | 报告图表容器：整时段无记录时渲染 `.report-empty` 空态与“去记第一餐”；`daily` 缺失/为空时按日回退拉取，缺少 `activityEnergyKcalKnown` 时只为有运动日期补算；加载中/失败（含“重试加载图表”）占位；否则渲染两张 `DailyBarChart` |
| `frontend/src/components/DailyBarChart.vue` | 每日柱状图（`kind: "diet" \| "activity"`）：按需注册 ECharts 6、两图同一日期轴与网格；饮食图未知日虚线框/部分未知琥珀圆点；运动图为“每日运动消耗热量（kcal）”，已估算画柱并标注 MET 估算，有运动但能量未知画虚线框「未知」且不按 0 计；HTML axis tooltip 与图下详情条同步、`convertFromPixel` 选日 + `showTip`、跳转当天饮食/运动记录链接、单卡空数据 CTA |
| `frontend/src/components/PhotoMeal.vue` | 拍照上传、候选份量编辑、确认保存 |
| `frontend/src/api/meals.ts` | 请求封装、类型和错误模型（支持 FormData、`retryable`） |
| `frontend/src/api/activities.ts` | 运动选项/强度枚举、`GET/POST /api/activities` 封装（`estimatedEnergyKcal`/`estimationMethod` 可为 `null`，前端由 `utils/activityEnergy.ts` 兜底估算受支持类型） |
| `frontend/src/api/concerns.ts` | 困扰、分析、一周计划与计划项、采用计划的类型和 API 封装 |
| `frontend/src/api/meal-drafts.ts` | 草稿上传/查询/确认/丢弃 API 封装 |
| `frontend/src/api/reports.ts` | 联合报告类型（含 `ReportDailyPoint`、可选的 `activityEnergyKcalKnown` 与 `ReportResponse.daily`）与 `GET /api/reports` 封装 |
| `frontend/src/utils/activityEnergy.ts` | 前端镜像后端 MET 估算公式（`round2`、`estimateActivityEnergy`、`activityEnergyKcal`），优先服务端估算值，旧后端返回 `null` 时对受支持类型兜底，未知类型保持 `null` |
| `frontend/src/utils/reportDaily.ts` | 旧后端报告回退：`localDatesInRange`（半开区间）、`pointFromDay`、`fetchFullDailyFallback`（缺 `daily` 时逐日并行拉取餐食与运动）、`enrichActivityEnergyForDays`（v7 `daily` 只为有运动日期补算能量） |
| `frontend/e2e/` | Playwright 用例（9 个文件 19 条）：手动记餐回归、首页 → 记一餐 → 保存 → 返回所选日期列表 → 刷新持久化（含文本 Agent 估值、首页统计与今日餐饮）、今日餐饮乱序数据按用餐时间排序与卡片内滚动（`today-meals.spec.ts`）、修改餐食、不存在餐食、旧版后端 404 误报防护、拍照记餐（含未匹配食物营养估算）、记运动抽屉与联合报告（MET 估算消耗文案）、困扰列表 → 详情 → 计划全流程、日期与报告周期 URL 上下文、手机底部五项导航切换、报告页每日图表（`report-charts.spec.ts` 7 条：真实数据周/月与跳转、mock 完整度与运动估算/未知状态、空周 CTA、仅运动 CTA、手机点按、旧后端缺 `daily` 按日回退、v7 `daily` 缺运动能量字段只补算有运动日期） |
| `docs/screenshots/` | 第八版报告页图表的实测截图：`reports-charts-desktop.png`、`reports-charts-desktop-month.png`、`reports-charts-mobile.png`、`reports-charts-mobile-activity.png`（均为测试环境真实造数，运动图显示 MET 估算消耗 kcal，桌面 1440×1000 / 手机 390×844） |
| `frontend/scripts/dev-e2e.mjs` | E2E 前端启动器（`:5174`，代理到 `:3001`） |
| `backend/server.ts` | 进程入口、优雅关闭 |
| `backend/src/app.ts` | Express 中间件、路由与依赖注入 |
| `backend/src/routes/` | `meals`（POST/GET、GET/PATCH `/:id`）、`activities`、`meal-drafts`、`reports`、`concerns`、`weekly-plans`、`foods`、`session`、`health` 路由 |
| `backend/src/services/meal-nutrition.ts` | 共享营养解析 `resolveMealItems`：先算 `food_reference`，再对空营养明细并行调用共享 `TextAgent` 的 `food_nutrition` 任务（只返回每 100g 营养与无克数时的 `estimatedGrams`），由 `calculateNutritionFromAnalysis` 按份量换算，失败/超时映射 502/504，不在本地猜测营养值 |
| `backend/src/services/meals.ts` | 手动记餐、读取与整餐替换修改（事务外解析营养、事务内原位更新保留行 id/拍照元数据、按日查询） |
| `backend/src/services/activities.ts` | 运动记录写入（按 MET 公式估算消耗并持久化能量/方法/MET/体重/计算版本，不调用 Agent）、按本地日查询（历史 NULL 行由 `toActivityDto` 经 `resolveActivityEnergy` 按需解析） |
| `backend/src/services/drafts.ts` | 草稿创建、食物库匹配、确认事务与幂等（确认前在事务外预解析营养，行锁内复核，失败可重试） |
| `backend/src/services/matching.ts` | 候选名称到食物库的别名/精确/包含匹配 |
| `backend/src/services/reports.ts` | 报告区间、饮食/运动分别聚合（运动消耗经 `resolveActivityEnergy` 解析历史 NULL 行）、按本地日补齐的 `daily` 聚合（含 `activityEnergyKcalKnown`）、文字 Agent 调用与降级；提供近 7 天窗口与聚合给计划摘要复用 |
| `backend/src/services/concerns.ts` | 困扰 CRUD、分析调用与落库、计划生成（可选近 7 天摘要）、草稿项改删、行锁幂等采用 |
| `backend/src/services/session.ts` | 令牌生成/摘要、会话恢复与创建 |
| `backend/src/agents/` | `VisionAgent`/`ReportAgent`/共享 `TextAgent` 类型（任务含 `concern_analysis`/`weekly_plan`/`food_nutrition`）、各自独立提示词与 strict 输出契约、Fake 实现（`FakeTextAgent` 含每 100g 营养表）与运行时装配（仅 fake） |
| `backend/src/storage/` | 本地图片存储抽象 |
| `backend/src/domain/` | zod 校验（含运动/草稿/报告/困扰/计划/餐食修改）、时区换算、DTO、Agent 输入输出契约（含 `FoodNutritionAgentInput` 与输出 schema）；`activity.ts` 含 MET 估算常量、`estimateActivityEnergy`、`resolveActivityEnergy` 与 `toActivityDto` |
| `backend/Dockerfile`、`backend/.dockerignore` | Railway 后端镜像：`node:22-bookworm-slim`，`npm ci --include=dev --legacy-peer-deps`、构建期生成 Prisma Client、类型检查、`CMD npm run start`（`tsx server.ts`） |
| `frontend/Dockerfile`、`frontend/.dockerignore` | Railway 前端多阶段镜像：Node 22 构建 `dist`，`nginx:stable-alpine` 托管 |
| `frontend/nginx/default.conf.template` | Nginx 运行时模板：`PORT` / `BACKEND_UPSTREAM` 经官方入口 `envsubst` 渲染；Vue Router `try_files` 回退、`/api/` 原样转发、`/healthz`、缓存与 12m 上传限制 |
| `backend/scripts/start-test-backend.ts` | 启动时注入 Fake Vision/Report/Text Agent 的测试后端 |
| `backend/scripts/check-test-backend.ts` | API 测试前校验测试后端健康与 vision/report/text 三个 Fake Agent 注入 |
| `backend/scripts/prepare-test-db.ts` | 仅操作 `diet_test` 的测试库基线/迁移/演示食物准备（含 003、004） |
| `backend/tests/*.api.test.ts` | HTTP/API 测试（手动、拍照草稿、运动记录与 MET 估算/历史 NULL 解析、联合报告含 `daily` 按日聚合与运动能量合计、困扰与一周计划、未知食物营养估算与餐食修改；5 个文件 55 条） |
| `db/schema.sql` | 完整结构基线（已包含 `activity_logs`、第二版表/列与第四版困扰/计划四张表） |
| `db/migrations/001_create_sessions.sql` | 会话表幂等前向迁移 |
| `db/migrations/002_photo_agent.sql` | 第二版幂等前向迁移 |
| `db/migrations/003_concerns_and_plans.sql` | 第四版幂等前向迁移：困扰、分析、计划、计划项四张表及约束/索引/RLS |
| `db/migrations/004_demo_foods.sql` | 第六版幂等迁移：按固定 UUID 补齐米饭、番茄炒蛋、苹果、鸡胸肉 4 条演示食物（按 `id` 或 `name` 去重） |
| `docs/api.md` | 接口说明（含营养快照规则、`GET/PATCH /api/meals/:id`、运动接口与 `met_estimate_v1` 公式/示例、`GET /api/reports` 的 `daily` 与 `activityEnergyKcalKnown`、前端旧后端回退说明、草稿确认与 Agent 错误码） |
| `docs/architecture.md` | 架构与关键设计决定（含文本 Agent 边界、餐食写入/修改/草稿确认流程与营养规则；运动 MET 估算、报告 `daily` 与旧后端回退流程及第八版实测结果） |
| `docs/phase-2-architecture.md` | 第二版架构、Agent 边界与数据模型 |
| `docs/phase-2-testing.md` | 第二版测试隔离方式、命令、实际执行结果、失败修复与真实模型状态 |
| `docs/phase-3-testing.md` | 第三版运动记录/联合报告的测试范围、命令、实际执行结果与边界证据 |
| `docs/phase-4-testing.md` | 第四版接口清单、迁移、测试范围、命令、实际执行结果、硬边界证据与失败修复记录 |
| `docs/phase-5-navigation.md` | 第五版多页面导航与 UI 打磨：路由/查询参数、共享布局、views/components 拆分、日期导航/首页/困扰/运动页界面实测、响应式与测试实际结果 |
| `docs/railway-deploy.md` | Railway 部署（同仓库 frontend + backend 双服务、Supabase）：镜像与 Nginx、`BACKEND_UPSTREAM` 完整值、Cookie 与图片持久化核对、环境变量表、控制台填写清单、实际构建/联调结果与未执行项 |

## 快速开始

要求 Node.js 22+、PostgreSQL 16+（本地或 Supabase）。

### 1. 后端

```powershell
cd backend
npm install
Copy-Item .env.example .env   # 填入真实 DATABASE_URL 与模型配置（真实模型联调暂未实现）
npm run prisma:generate
npm run db:migrate            # 连接线上库时执行，前向应用尚未记录的迁移（当前含 002、003 与 004_demo_foods.sql）
npm run dev                   # http://127.0.0.1:3000
```

`db:migrate` 是前向迁移执行器：只执行 `db/migrations` 中尚未记录到 `diet._migrations` 的 SQL。已经存在的线上库以实际结构为基线，不需要重复建表。`activity_logs` 在第一版基线中已有，第三版没有新增迁移文件；第四版新增幂等迁移 `003_concerns_and_plans.sql`；第六版新增幂等迁移 `004_demo_foods.sql` 补齐 4 条演示食物，第一至五版已有的库只需前向执行 004（按 `id` 或 `name` 去重，不覆盖已有食物）。`VISION_PROVIDER`、`REPORT_PROVIDER`、`TEXT_PROVIDER` 目前只支持 `fake`（测试/本地默认），真实模型适配器尚未实现；`NODE_ENV=production` 下默认拒绝 fake Agent，演示部署需显式设置 `ALLOW_FAKE_AGENTS_IN_PRODUCTION=true`（见下文“Railway 部署”）。

### 2. 前端

```powershell
cd frontend
npm install
npm run dev                   # http://127.0.0.1:5173
```

Vite 默认把 `/api` 代理到 `http://127.0.0.1:3000`，并监听所有本机网卡。手机与电脑在同一局域网时，可用 `http://<电脑局域网 IP>:5173` 打开页面。如果本机 3000 被占用，可改端口：

```powershell
# 终端 1
$env:PORT='3001'; npm run dev   # backend

# 终端 2
$env:VITE_API_TARGET='http://127.0.0.1:3001'; npm run dev   # frontend
```

### 3. 本地演示食物（可选）

```powershell
psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -f db/seed-demo.sql
```

该脚本只用于本地开发库，可重复执行。

## Railway 部署

同一 GitHub 仓库下用两个 Railway 服务部署前端与后端，数据库继续使用现有 Supabase（schema `diet`）；完整说明、实测记录与故障对照见 [`docs/railway-deploy.md`](docs/railway-deploy.md)。

```text
浏览器（HTTPS 公网域名）
        │  页面与 /api 同源
        ▼
frontend 服务：nginx:stable-alpine（监听 8080，静态 dist + /api 反向代理 + history 回退）
        │  BACKEND_UPSTREAM = http://backend.railway.internal:3000（私有网络，保留 /api 前缀）
        ▼
backend 服务：node:22-bookworm-slim（HOST=0.0.0.0，PORT=3000，npm run start → tsx server.ts）
        │  Prisma Client 在镜像构建阶段生成
        ▼
现有 Supabase PostgreSQL · schema diet
```

- **仓库已有配置**：`backend/Dockerfile`（`npm ci --include=dev --legacy-peer-deps`、构建期 `npm run prisma:generate` 并校验 `generated/prisma/client.ts`、`npm run typecheck`、`CMD ["npm","run","start"]`）、`frontend/Dockerfile`（Node 22 构建 `dist` → `nginx:stable-alpine`）、`frontend/nginx/default.conf.template`。原仓库没有 Dockerfile、Nginx 或 Railway 配置；不提交 `railway.toml`（Railway Config as Code 已标记 deprecated），健康检查与重启策略在控制台填写。
- **两个服务的 Root Directory**：Railway 中分别填 `/backend` 与 `/frontend`（各自目录根下的 `Dockerfile` 会被自动识别），构建上下文为各自目录；`db/migrations` 在仓库根目录，因此镜像内不含迁移，现有 Supabase 库请先在本地按上文 `npm run db:migrate` 执行（不在 Railway 上跑 pre-deploy）。
- **frontend 变量 `BACKEND_UPSTREAM` 的完整值**：`http://${{backend.RAILWAY_PRIVATE_DOMAIN}}:${{backend.PORT}}`；当后端服务名为 `backend`、`PORT=3000` 时解析为 `http://backend.railway.internal:3000`。Nginx 用官方入口脚本按 `NGINX_ENVSUBST_FILTER="^(BACKEND_UPSTREAM|PORT)$"` 在容器启动时渲染模板，`proxy_pass ${BACKEND_UPSTREAM};` 无尾部斜杠与路径，所以 `/api/...` 原样转发；`BACKEND_UPSTREAM` 主机名在 Nginx 启动时解析，因此应先部署 backend 并等其健康，再把 frontend 的重启策略设为 `ALWAYS`。
- **backend 环境变量**（按代码）：`DATABASE_URL`（现有 Supabase 连接串，密钥占位符 `postgresql://postgres.<project-ref>:<password>@<supabase-host>:5432/postgres?sslmode=require`）、`DB_SCHEMA=diet`、`PORT=3000`、`HOST=0.0.0.0`、`NODE_ENV=production`、`COOKIE_SECURE=true`、`VISION_PROVIDER=fake`、`REPORT_PROVIDER=fake`、`TEXT_PROVIDER=fake`、`ALLOW_FAKE_AGENTS_IN_PRODUCTION=true`（真实适配器接入前的显式演示开关，启动日志会打印警告）；`IMAGE_STORAGE_DIR` 默认 `/app/.local-storage/meal-images`，挂 Railway Volume（如 `/data`）时填 `/data/meal-images`。健康检查路径 `/api/health`，监听端口 `3000`。
- **frontend 环境变量**：`PORT=8080`、`BACKEND_UPSTREAM=http://${{backend.RAILWAY_PRIVATE_DOMAIN}}:${{backend.PORT}}`（等价字面值 `http://backend.railway.internal:3000`）；构建期无 `VITE_*` 变量，`NGINX_ENVSUBST_FILTER` 已内置在镜像中。健康检查路径 `/healthz`，监听端口 `8080`，在控制台生成公网域名（HTTPS）。
- **Cookie 与图片核对结论**：生产模式下 `diet_session` 为 `HttpOnly; Secure; SameSite=Lax; Path=/`，Nginx 透传 `Cookie`/`Set-Cookie` 并保留 `X-Forwarded-Proto: https`；浏览器同源请求 `/api`，刷新时 `POST /api/session` 复用会话（`created:false`，同一用户），删除后清 Cookie 并返回 401。拍照上传使用 `multer.memoryStorage()`，不依赖系统临时目录；原图只写入 `IMAGE_STORAGE_DIR`，确认/丢弃后删除，**只有未确认草稿的图片预览需要跨重启持久化**（可选单副本 Volume；不挂卷时已确认餐食不受影响，草稿仍可确认只是预览 404）。已确认餐食、运动、困扰/计划都在 Supabase。
- **实际检查结果（2026-12-20）**：`backend` 的 `npm ci --include=dev --legacy-peer-deps`、`npm run prisma:generate`、`npm run typecheck` 退出码均为 0；`frontend` 的 `npm ci` 与 `npm run build` 退出码为 0（`dist/index.html` 0.64 kB、CSS 46.70 kB、JS 186.90 kB）。生产模式 `NODE_ENV=production` 下未设 `ALLOW_FAKE_AGENTS_IN_PRODUCTION` 会以“生产环境不允许使用 fake Agent…”退出（退出码 1），显式开启后打印警告并启动；在临时 PostgreSQL（`:55432`）与下载到临时目录的 nginx 1.28.0（Windows）上完成了 Cookie、multipart 上传、SPA 回退、`/api` 转发与 `/healthz` 联调；后端 API 回归 `npm run test:api` 5 个文件 40/40 通过。**本机没有 Docker，未执行真实 `docker build`/`docker run`，未实际部署到 Railway，未对真实 Supabase 执行迁移，前端 E2E 未重跑**；详见 [`docs/railway-deploy.md`](docs/railway-deploy.md) 第 8 节。（后续已部署上线：frontend `https://frontend-production-0dbb29f5.up.railway.app`、backend `https://backend-production-7e5ed1d9.up.railway.app`；Nginx 在启动时解析上游 IP，backend 每次重启后需在 Railway 手动 Restart/Redeploy frontend 刷新 `BACKEND_UPSTREAM` IP。第六版 `004_demo_foods.sql` 需在本地对线上库执行 `npm run db:migrate`，模型 provider 仍为 Fake。）
- **2026-12-21 线上核对**：带会话请求线上 `GET https://backend-production-7e5ed1d9.up.railway.app/api/meals/:id` 返回通用 `404 NOT_FOUND`（“接口不存在”），而线上 frontend 已是带 `/meals/:id/edit` 编辑页的新版，说明线上 backend 仍运行旧代码；需在 Railway 查看 backend 最新部署日志并重新部署到最新提交，待 backend 健康后再手动 Restart/Redeploy frontend 刷新 `BACKEND_UPSTREAM` IP。本次修复同时让前端区分 `404 MEAL_NOT_FOUND` 与旧后端的 `404 NOT_FOUND`，旧后端尚未更新时不再误报“餐食不存在”。
- **2026-12-21 第八版部署提示**：第八版后端改动需要重新部署 backend 才能让新保存的运动记录写入估算字段、`/api/activities` 与 `/api/reports` 返回 `estimatedEnergyKcal` / `daily[].activityEnergyKcalKnown`；如果只部署第八版前端而 backend 仍是旧版，前端会按 `utils/reportDaily.ts` 的旧后端回退逻辑自动按日拉取并补算受支持类型的运动消耗，两张图仍能画出。无论哪种情况，backend 重启后都要在 Railway 手动 Restart/Redeploy frontend 刷新 Nginx 解析的 `BACKEND_UPSTREAM` IP。第八版无需新的数据库迁移，沿用已有 `activity_logs` 列与 CHECK 约束。

## 测试

第二至八版测试沿用同一方式：“**真实链路 + 固定 Agent 替身**”：浏览器/Vite/独立 Express 进程/真实 PostgreSQL 全部走真实实现，只在启动测试后端时通过 `VISION_PROVIDER=fake`、`REPORT_PROVIDER=fake`、`TEXT_PROVIDER=fake` 注入固定 Vision/Report/共享 Text Agent，替代外部模型调用。测试库固定为 `diet_test`，测试脚本、前端和日志中不包含真实 API Key；模型失败/超时通过仅 `FakeTextAgent` 读取的 `x-test-text: fail | timeout` 请求头注入。

详细说明、接口清单、触发方式、硬边界证据与失败修复记录见 [`docs/phase-2-testing.md`](docs/phase-2-testing.md)、[`docs/phase-3-testing.md`](docs/phase-3-testing.md)、[`docs/phase-4-testing.md`](docs/phase-4-testing.md) 与 [`docs/phase-5-navigation.md`](docs/phase-5-navigation.md)；第六至八版的实测结果、失败修复与截图说明记录在下文“最近一次实际执行结果”及 [`docs/architecture.md`](docs/architecture.md)。

### 需要先启动的服务

| 服务 | 命令（独立终端/后台） | 地址 |
|---|---|---|
| PostgreSQL 测试库 | `cd backend && npm run test:db:setup` | `127.0.0.1:55432` |
| 测试后端（注入 Fake Agent） | `cd backend && npm run start:test` | `http://127.0.0.1:3001` |
| E2E 前端（代理到 `:3001`） | `cd frontend && npm run dev:test` | `http://localhost:5174` |

- `test:db:setup` 可重复执行：已有测试库只跑幂等迁移（含第四版 `003_concerns_and_plans.sql` 与第六版 `004_demo_foods.sql`），全新库先应用 `db/schema.sql` 再运行迁移并补种演示食物；`prepare-test-db.ts` 拒绝非 `diet_test` 的数据库。
- API/E2E 必须连接带 Fake Agent 的 `:3001` 测试后端，不要用普通 `npm run dev`（`:3000`）替代。`check:test-backend` 会同时校验 `vision`、`report`、`text` 均为 `fake-*`；本轮实测 `/api/health` 返回 `{"status":"ok","database":"up","agents":{"vision":"fake-vision-v1","report":"fake-report-v1","text":"fake-text-v1"}}`。
- 安装依赖时若既有 `@vitest/coverage-v8` 与 `vitest` 的 peer 冲突，可使用 `npm install --legacy-peer-deps`（新增 `multer@2.5.0` 与 `@types/multer`，以及第七版的 `echarts@6.1.0` 与 `vue-echarts@8.4.0` 即如此安装）。
- 第七版 E2E 造数必须使用 `page.request`（或 `context.request`）而不是 Playwright 独立的 `request` fixture：后者 cookie 与页面 context 隔离，会造成“API 造数成功但页面看到空会话”。

### 可用命令

| 位置 | 命令 | 作用 |
|---|---|---|
| backend | `npm run test:db:setup` | 确保测试库存在并应用结构/迁移/演示食物 |
| backend | `npm run start:test` | 以 Fake Agent 启动独立测试后端（`:3001`） |
| backend | `npm run check:test-backend` | 校验 `:3001` 健康且 `vision/report/text` 均为 `fake-*` |
| backend | `npm run test:api` | 先校验测试后端，再执行 `tests/**/*.api.test.ts` |
| frontend | `npm run dev:test` | 启动 E2E 前端（`:5174`，`strictPort`） |
| frontend | `npm run test:e2e` | 运行 `e2e/` 下全部 Playwright 用例 |
| frontend | `npm run test:e2e:photo` | 只运行拍照记餐 E2E |
| frontend | `npx playwright test e2e/activity.spec.ts` | 只运行记运动 E2E |
| frontend | `npx playwright test e2e/concern-plan.spec.ts` | 只运行困扰 → 详情 → 计划 E2E |
| frontend | `npx playwright test e2e/navigation.spec.ts` | 只运行日期/报告周期 URL 上下文与手机五页切换 E2E |
| frontend | `npx playwright test e2e/meal-edit.spec.ts` | 只运行修改餐食与不存在餐食 E2E |
| frontend | `npx playwright test e2e/report-charts.spec.ts` | 只运行报告页每日图表 E2E（周/月、完整度提示、运动估算/未知、空态/仅运动 CTA、手机点按、旧后端缺 `daily` 回退与 v7 补算） |
| frontend | `npm run build` | `vue-tsc -b && vite build` |

可选环境变量：`TEST_DATABASE_URL`、`TEST_API_BASE`（默认 `http://127.0.0.1:3001`）、`E2E_BASE_URL`（默认 `http://localhost:5174/`）、`E2E_FRONTEND_PORT`。

### 执行顺序示例

```powershell
# 1) 准备测试库
cd D:\diet-management\backend
npm run test:db:setup

# 2) 启动测试后端（保持运行）
npm run start:test

# 3) 另开终端启动前端（保持运行）
cd D:\diet-management\frontend
npm run dev:test

# 4) 运行 API 测试
cd D:\diet-management\backend
npm run test:api

# 5) 运行 Playwright E2E
cd D:\diet-management\frontend
npm run test:e2e
```

### 最近一次实际执行结果（2026-12-21，首页「今日餐饮」滚动列表；含第八版功能回归）

- 本轮范围：仅改前端首页 `HomeView.vue`/`style.css`、E2E（新增 `today-meals.spec.ts`，更新 `meal-persistence.spec.ts`、`activity.spec.ts` 注释与定位）及文档；未改后端代码、接口、数据库迁移与 Agent 调用。
- 环境：测试库 `diet_test`（`127.0.0.1:55432`，`npm run test:db:setup` 幂等迁移就绪）；测试后端 `npm run start:test`（`:3001`，注入 Fake Vision/Report/Text Agent，`npm run test:api` 开头校验输出 `[test-backend] ok: http://127.0.0.1:3001 (vision=fake-vision-v1, report=fake-report-v1, text=fake-text-v1)`）；E2E 前端 `npm run dev:test`（`:5174`，代理到 `:3001`）。本轮没有修改任何模型调用，仍全部使用 Fake Agent，未写入真实 API Key；运动消耗估算由前后端同一套确定性 MET 公式完成，不调用 Agent。
- 后端类型检查：`cd backend && npm run typecheck`（`tsc --noEmit`）退出码 0（本轮复跑）。
- 后端 API 测试 `npm run test:api`：本轮复跑实测 **5 个测试文件、55 条测试全部通过**（`Test Files 5 passed (5)`、`Tests 55 passed (55)`，13.63s，其中测试执行 8.80s）：

| 测试文件 | 通过数 | 第八版覆盖要点 |
|---|---:|---|
| `backend/tests/activities.api.test.ts` | 10 / 10 | 快走 30 分钟中等强度 → 129 kcal / `met_estimate_v1` 并持久化；省略强度三条（步行 15 分钟 52.5、快走 25 分钟 107.5、骑行 40 分钟 272）；同一项目相同时长强度越高消耗越大（步行 30 分钟 light 84 / moderate 105 / vigorous 136.5）；历史 NULL 行（骑行 40 分钟、步行 30 分钟）读取解析为 272/105，`activity_code='legacy_unknown'` 保持 `null`，报告合计 377 且 `daily` 当日同为 377；其余时长校验、类型/强度/夹带字段 422、跨日归属、会话时区、会话隔离、日期 422 回归 |
| `backend/tests/nutrition-reports.api.test.ts` | 12 / 12 | 周/月/年 Alice 运动能量合计 457（快走 30 中等 129 + 步行 20 低强度 56 + 骑行 40 中等 272），`daily[0]` 12-07 = 457、无运动日 12-08/12-10 = `null`、空周每天 `activityEnergyKcalKnown: null`；月度每日能量合计与 `activity.activityEnergyKcalKnown` 一致；边界周内 121（12-07 步行 10 分钟 = 35、12-13 快走 20 分钟 = 86）；同日两餐三次运动 457；只有运动（快走 30 分钟中等 = 129，`daily` 12-09 完整对象断言含 `activityEnergyKcalKnown: 129`）；只有饮食/空时段运动能量仍为 `null` |
| `backend/tests/concerns-plans.api.test.ts` | 10 / 10 | 近 7 天摘要显式纳入时 `activity.activityEnergyKcalKnown = 160`（快走 25 分钟中等 107.5 + 步行 15 分钟中等 52.5）；其余困扰、分析、计划、草稿改删、幂等采用、默认不纳入近 7 天摘要等回归 |
| `backend/tests/meals.api.test.ts` | 15 / 15 | 第六版营养估算与修改餐食回归（本轮未改） |
| `backend/tests/recognition-drafts.api.test.ts` | 8 / 8 | 第二版拍照草稿回归（本轮未改） |

- 前端构建：`cd frontend && npm run build`（`vue-tsc -b && vite build`）退出码 0（built in 1.16s），输出 `dist/index.html` 0.64 kB（gzip 0.44 kB）、`dist/assets/index-CEmzuSsg.css` 53.87 kB（gzip 10.63 kB）、`dist/assets/index-DnMy-ksC.js` 733.35 kB（gzip 250.59 kB）。仍有 Vite “Some chunks are larger than 500 kB after minification” 提示，属已知边界。
- 前端 E2E `npx playwright test e2e`：实测 **9 个测试文件、19 条测试全部通过**（`19 passed`，25.1s）：

| 测试文件 | 结果 | 覆盖要点 |
|---|---|---|
| `frontend/e2e/report-charts.spec.ts`（7 条） | 通过 | ① 真实数据：12-08 骑行 40 分钟 272、12-09 步行 30 分钟 105、12-10 步行 20 分钟 70，周合计“估算消耗：447 千卡（按 MET，仅供参考）”；运动图标题“每日运动消耗热量”、单位 `kcal`、图例“估算消耗/消耗未知/无记录留空”，锚点 12-09 `消耗约 105 kcal` + `运动 30 分钟 · 1 次运动` + `按 MET 与默认体重 60kg 估算，仅供参考` + 徽标「已估算」，点选 12-10 `消耗约 70 kcal`，月视图 31 天轴与点选 12-10；② mock 周报告：饮食完整/部分未知/全未知/无记录不变，运动 12-09 `消耗约 238 kcal`、12-07 `消耗约 457 kcal`、12-08 无记录、12-11 有运动但能量 `null` 显示“消耗未知 / 运动 45 分钟 · 2 次运动（未估算消耗，未按 0 计）”且不出现 `kcal`，校验 `.chart-tip-body--activity-unknown`；③ 空周 `.report-empty` 与“去记第一餐”；④ 只有运动：步行 30 分钟 105 kcal，`.report-stat--diet`“暂无饮食记录”、运动图正常画柱；⑤ 手机 390×844 触摸：画布 216px、骑行 35 分钟 238 kcal、步行 20 分钟 70 kcal；⑥ 旧后端缺 `daily`：mock 报告删除 `daily` 且运动合计 `null`、mock `/api/activities` 返回 `estimatedEnergyKcal: null`，断言两张图画布可见、无单卡空态、12-09 `已知 116 kcal，1 条食物明细中 1 条可计算` 与 `消耗约 129 kcal`，周视图回退日期 `12-07..12-13` 共 7 天、切「本月」后回退 `12-01..12-31` 共 31 天（不含右端点 2027-01-01）；⑦ v7 旧后端 `daily` 缺 `activityEnergyKcalKnown`：mock 删除每个点的字段，断言报告只请求 1 次、`/api/activities` 只为有运动的 `["2026-12-09"]` 补算，运动图显示 `消耗约 105 kcal` |
| `frontend/e2e/activity.spec.ts` | 通过 | 记快走 30 分钟（未指定强度）：概览“估算消耗约 129 千卡（MET，仅参考）”、列表“约 129 千卡（估算）”、报告统计卡“估算消耗：129 千卡（按 MET，仅供参考）”、运动图 `消耗约 129 kcal` + `运动 30 分钟 · 1 次运动` + 徽标「已估算」，刷新后仍保留 |
| `frontend/e2e/today-meals.spec.ts` | 通过 | 今日餐饮：mock `/api/meals?date=` 返回乱序 4 餐（晚餐/早餐/加餐/午餐），断言 DOM 顺序按 `eatenAt` 升序为早餐 07:30 → 午餐 12:10 → 加餐 15:00 → 晚餐 18:40；标题「今日餐饮」、旧“最近一餐”文案为 0、保留 `.home-recent` 与「查看今日饮食 →」链接（`/meals?date=<today>`）、页脚「今日共 4 餐 · 4 条明细」与“按用餐时间从早到晚 · 可上下滚动查看”位于滚动区外；可聚焦 `role="region"` 滚动容器 `overflow-y: auto` 且 `scrollHeight > clientHeight`，滚到底后晚餐卡片完整可见且页脚位置不变，键盘 Home/End 可移动滚动位置 |
| `frontend/e2e/meal.spec.ts` | 通过 | 第一版手动记餐回归 |
| `frontend/e2e/meal-persistence.spec.ts` | 通过 | 首页记一餐、刷新持久化与首页统计回归；回首页后校验「今日餐饮」标题、`.home-recent .today-meals-scroll` 内出现新餐、页脚「今日共 …」与滚动提示 |
| `frontend/e2e/meal-edit.spec.ts`（3 条） | 通过 | 修改餐食、不存在餐食、旧版后端 404 误报防护回归 |
| `frontend/e2e/photo-meal.spec.ts` | 通过 | 拍照记餐与未匹配食物文本 Agent 估算回归 |
| `frontend/e2e/navigation.spec.ts`（3 条） | 通过 | 日期上下文、报告周期 URL 与手机底部五项导航回归 |
| `frontend/e2e/concern-plan.spec.ts` | 通过 | 困扰 → 详情 → 计划全流程回归 |

- 截图（`docs/screenshots/`，2026-12-21 重拍；临时脚本用 `page.request` 新建匿名会话并造 2026-12-07 至 12-13 数据：10 餐 18 条明细，其中 12-10“神秘汤”300g 与 12-11“手作浓汤”300g 两条明细的营养字段置 `NULL` 模拟历史未知，7 次运动 200 分钟全部为受支持活动类型并按 MET 估算；脚本已删除，不随仓库提交）：
  - 当周汇总：`diet.mealCount = 10`、`recordedDays = 6`、`completeDays = 1`（12-09 早午晚三餐齐全）、`partialDays = 5`、`itemCount = 18`（16 条已知 / 2 条未知）、`nutritionCoveragePct = 88.9`、`energyKcalKnown = 2413.7`；`activity = { activitySessions: 7, activityMinutes: 200, activityDays: 5, activityEnergyKcalKnown: 965 }`。每日 `daily`：12-07 饮食 611.6 / 运动 185（快走 30 中等 129 + 步行 20 低强度 56，2 次 50 分钟）；12-08 278 / 272（骑行 40）；12-09 739.1（3 餐 5 条全已知）/ 105（步行 30）；12-10 170（部分未知，番茄炒蛋 200g 已知 170 + 神秘汤 300g 未知）/ 70（步行 20）；12-11 饮食 `null`（手作浓汤 300g 全未知）/ 无运动 `null`；12-12 615 / 333（快走 30 中等 129 + 骑行 30 204，2 次 60 分钟）；12-13 饮食 `null` / 无运动 `null`。
  - `reports-charts-desktop.png`：1440×1000 整页，周视图（2026-12-07 至 2026-12-14）锚点 12-10，点选饮食图 12-10；tooltip 与详情条均为「12月10日 周四 / 部分未知 / 已知 170 kcal，2 条食物明细中 1 条可计算 / 另有 1 条食物明细热量未知，未计入合计」，12-11 为全未知虚线框「未知」、12-13 无记录留空。运动图标题「每日运动消耗热量」、单位 `kcal`、图例「估算消耗 / 消耗未知 / 无记录留空」，柱高依次为 185 / 272 / 105 / 70 / 无运动留空 / 333 / 无记录留空；默认选中锚点 12-10，详情条为「12月10日 周四 / 已估算 / 消耗约 70 kcal / 运动 20 分钟 · 1 次运动 / 按 MET 与默认体重 60kg 估算，仅供参考」。统计卡：运动「7 次 / 200 分钟 · 5 个运动日 / 估算消耗：965 千卡（按 MET，仅供参考）」，饮食「10 餐 / 6 天有记录 · 18 条明细 / 已知热量：2413.7 千卡（2 条未计入）」；文字解读标题「本周记录了 10 餐和 7 次运动，累计运动 200 分钟」，包含「其中 1 天早午晚三餐齐全」「运动消耗按活动类型、强度与时长用 MET 估算合计约 965 千卡（默认体重 60kg，仅供参考）」与两条 caveat。
  - `reports-charts-desktop-month.png`：1440×1000 整页，切到「本月」（2026-12-01 至 2027-01-01）的 31 天日期轴，点击 12-10 后饮食 tooltip 与详情条文案同上；运动图在 12-07 至 12-12 位置显示 5 根估算柱，详情条仍停在锚点 12-10 的「消耗约 70 kcal」。
  - `reports-charts-mobile.png`：390×844（dpr 2、`hasTouch`、`isMobile`）视口截图，手机点按饮食图 12-10 后 tooltip 限制在画布内、详情条与整行链接显示部分未知，7 个 `M/D` 标签全部可见；底部可见运动图标题「每日运动消耗热量」与「估算消耗 / 消耗未知 / 无记录留空」图例，底部五项导航固定显示。
  - `reports-charts-mobile-activity.png`：手机视口，锚点 12-12，点按运动图 12-12 后 tooltip 与详情条均为「12月12日 周六 / 已估算 / 消耗约 333 kcal / 运动 60 分钟 · 2 次运动 / 按 MET 与默认体重 60kg 估算，仅供参考」并显示「查看当天运动记录 →」；其下运动统计卡显示「7 次 / 200 分钟 · 5 个运动日 / 估算消耗：965 千卡（按 MET，仅供参考）」。
  - 截图过程记录到的 console error/warning、pageerror 与 requestfailed 均为 `[]`。
  - 重拍时发现的问题：桌面周视图第一次截图前为记录画布坐标调用了 `scrollIntoViewIfNeeded`，页面滚动后 ECharts 的 HTML tooltip 被隐藏；改为先记录画布几何再点选后，tooltip 正常出现在截图里。手机截图仍用视口截图（非整页），运动卡滚动到固定顶部栏下方，避免底部导航遮挡画布或露出上一张卡的半截链接。
- 首页「今日餐饮」布局与交互巡检（Playwright 临时脚本，mock 5 餐 8 明细、无运动，已删除）：1440 / 1280 有记录时 `.today-meals-card` 与 `.quick-grid` 底边一致（均为 749.39px / 733.8px），空态时两列底边也一致；桌面滚动区实测 `clientHeight = 280px`、`scrollHeight = 910px`，手机 390 为 300px / 902px，首条在顶部、最后一条初始在可视区外；滚到底后最后一条完整可见且 `.home-recent-foot` 的 `y` 坐标不变；390×844 手机把整卡滚到固定底栏上方后页脚底边 742px < 底栏顶边 779px，CDP 触摸上滑/下滑使滚动区 `scrollTop` 0 → 297 → 3；1440 / 1280 / 1024 / 390 均无横向溢出，console error/warning、pageerror、requestfailed 均为 `[]`。临时截图位于 `C:\Users\yan'xin'yue\AppData\Local\Temp\opencode\`，未入库。
- 失败修复记录：
  - 本轮新增 `today-meals.spec.ts` 首次运行与全量 19 条运行均一次通过，无失败重跑；临时截图脚本最初只对 `.today-meals-card` 调用 `scrollIntoViewIfNeeded`，页面停在卡片底部被固定底栏遮住的位置，改为继续滚动页面使整卡位于底栏上方后截图（非页面缺陷）。
  - 第八版新增强度用例最初用 `T0${8 + index}:00:00+08:00` 拼出 `T010:00:00`，第三条返回 422；改为 `["08", "09", "10"]` 小时数组后 `activities.api.test.ts` 10/10，完整套件 55/55。
  - `DailyBarChart.vue` 把饮食图未知虚线框抽取为共用的 `unknownMarker` 给运动图复用后，`vue-tsc` 报 `CustomSeriesRenderItem` 返回类型不匹配（`align`/`verticalAlign` 被推断为 `string`）；对字面量加 `as const` 后 `npm run build` 通过。
  - 第八版完整 E2E 首次全量运行即 18/18 通过，无失败重跑；`report-charts.spec.ts` 的两条旧后端回退用例通过页面自身 `fetch`（带同一匿名会话 cookie）发起回退请求，不受 Playwright `request` fixture cookie 隔离影响。
  - 本机无法访问 GitHub，`git push` 需在用户本地执行；按要求本轮不在本地提交 git，首页「今日餐饮」改动保留在工作区，由用户自行提交与推送（第八版功能此前已由用户提交为 `333d718`；本轮提交信息可为 `feat: 首页今日餐饮按用餐时间滚动展示全部今日餐食`）。

### 第七版历史结果（2026-12-21，报告页每日热量与运动图表）

- 环境：测试库 `diet_test`（`127.0.0.1:55432`，端口 55432 的测试 PostgreSQL）；测试后端 `npm run start:test`（`:3001`，注入 Fake Vision/Report/Text Agent，健康检查 `vision=fake-vision-v1, report=fake-report-v1, text=fake-text-v1`）；E2E 前端 `npm run dev:test`（`:5174`，代理到 `:3001`）。本轮没有修改任何模型调用，仍全部使用 Fake Agent，未写入真实 API Key。
- 后端类型检查：`cd backend && npm run typecheck`（`tsc --noEmit`）退出码 0。
- 后端 API 测试 `npm run test:api`：实测 **5 个测试文件、53 条测试全部通过**（`Test Files 5 passed (5)`、`Tests 53 passed (53)`，12.27s；前一次实现完成时 13.59s）：

| 测试文件 | 通过数 | 第七版覆盖要点 |
|---|---:|---|
| `backend/tests/nutrition-reports.api.test.ts` | 12 / 12 | 第二版报告 + 第三版联合报告回归（11 条不变）+ 新增 `daily` 用例：周报 7 条、月报 31 条、空周每天均为 `mealCount=0/itemCount=0/energyKcalKnown=null` 且 `empty=true` 不变，`daily` 合计与 `diet`/`activity` 统计一致 |
| `backend/tests/meals.api.test.ts` | 15 / 15 | 第六版回归（本轮未改） |
| `backend/tests/recognition-drafts.api.test.ts` | 8 / 8 | 第六版回归（本轮未改） |
| `backend/tests/concerns-plans.api.test.ts` | 10 / 10 | 第四版回归（本轮未改） |
| `backend/tests/activities.api.test.ts` | 8 / 8 | 第三版回归（本轮未改） |

- 前端构建：`cd frontend && npm run build`（`vue-tsc -b && vite build`）退出码 0（built in 656ms），输出 `dist/index.html` 0.64 kB（gzip 0.44 kB）、`dist/assets/index-CB6FXFHU.css` 52.34 kB（gzip 10.33 kB）、`dist/assets/index-ltKrKQm8.js` 727.97 kB（gzip 248.84 kB）。Vite 提示“Some chunks are larger than 500 kB after minification”，原因是按需打包后的 ECharts 主包仍较大；构建仍成功，属已知边界（见“已知边界”）。
- 前端 E2E `npx playwright test e2e`：实测 **8 个测试文件、16 条测试全部通过**（`16 passed`，13.1s）：

| 测试文件 | 结果 | 第七版覆盖要点 |
|---|---|---|
| `frontend/e2e/report-charts.spec.ts`（新增 5 条） | 通过（10.7s） | ① 真实数据：建会话并造 12-08/12-09/12-10 的餐食与运动，验证两张画布 x/宽度/高度对齐（240px）、默认选中锚点 12-09、点击饮食图 12-08 与运动图 12-10 后详情条+提示框同步、跳转 `/meals?date=2026-12-08` 与 `/activities?date=2026-12-10`、后退后切「本月」验证 2026-12-01 至 2027-01-01 的 31 天日期轴并点击 12-10 显示“已知 85 kcal，1 条食物明细中 1 条可计算”；② mock 周报告：12-09 部分未知“已知 139 kcal，2 条食物明细中 1 条可计算”+“另有 1 条食物明细热量未知，未计入合计”、12-10 全未知“热量未知 / 2 条食物明细均不可计算，未按 0 计”且不出现 `kcal`、12-08 无记录、12-07 完整 353 kcal，校验 `.chart-tip-body--known/unknown/empty` 与活动图 `--activity/--activity-empty`；③ 空周：`.report-empty` 文案、无 `.daily-chart`/`.report-stats`、`.report-disclaimer` 可见、“去记第一餐”到 `/meals/new?date=2026-12-09` 且表单回填日期；④ 仅运动（走路 30 分钟）：`.report-stat--diet`“暂无饮食记录”、饮食图 `.daily-chart-empty-cta`、运动图正常画柱与详情；⑤ 手机 390×844 触摸：画布高 216、两图尺寸一致、点按饮食图 12-10 与运动图 12-08 显示提示框并跳转当天记录 |
| `frontend/e2e/meal.spec.ts` | 通过 | 第一版手动记餐回归 |
| `frontend/e2e/meal-persistence.spec.ts` | 通过 | 首页记一餐、刷新持久化与首页统计回归 |
| `frontend/e2e/meal-edit.spec.ts`（3 条） | 通过 | 修改餐食、不存在餐食、旧版后端 404 误报防护回归 |
| `frontend/e2e/photo-meal.spec.ts` | 通过 | 拍照记餐与未匹配食物文本 Agent 估算回归 |
| `frontend/e2e/navigation.spec.ts`（3 条） | 通过 | 日期上下文、报告周期 URL 与手机底部五项导航回归 |
| `frontend/e2e/concern-plan.spec.ts` | 通过 | 困扰 → 详情 → 计划全流程回归 |
| `frontend/e2e/activity.spec.ts` | 通过 | 记运动抽屉与联合报告回归（原有“这个时段还没有饮食或运动记录”断言仍通过） |

- 截图（`docs/screenshots/`，临时脚本用 `page.request` 新建匿名会话并造 2026-12-07 至 12-13 数据，再把 12-10“神秘汤”与 12-11“手作浓汤”两条明细的营养字段置 `NULL` 模拟历史未知；脚本已删除，不随仓库提交）：
  - `reports-charts-desktop.png`：1440×1000 整页，周视图锚点 12-09，点选 12-10；tooltip 与详情条均为「12月10日 周四 / 部分未知 / 已知 174 kcal，2 条食物明细中 1 条可计算 / 另有 1 条食物明细热量未知，未计入合计」。当周日热量依次为 12-07 411、12-08 359.5、12-09 906.1、12-10 174（部分未知）、12-11 全未知虚线框「未知」、12-12 463、12-13 无记录留空；运动时长为 60/30/40/30/空/60/空 分钟。
  - `reports-charts-desktop-month.png`：1440×1000 整页，切到「本月」后的 2026-12-01 至 2027-01-01 日期轴，点击 12-10 的 tooltip 文案同上。
  - `reports-charts-mobile.png`：390×844（dpr 2、`hasTouch`、`isMobile`）视口截图，手机点按 12-10 后 tooltip 限制在画布内、详情条与整行链接显示部分未知，7 个 `M/D` 标签全部可见，底部五项导航固定显示。
  - `reports-charts-mobile-activity.png`：手机视口，点按运动图 12-12 显示「运动 60 分钟 / 2 次运动」与「查看当天运动记录 →」。
  - 截图过程记录到的 console error/warning 与 pageerror 均为 `[]`。
- 失败修复记录：
  - 新增 E2E 最初用 Playwright 独立的 `request` fixture 造数，造数返回 201 但页面因 cookie 隔离看到空会话；改为 `async ({ page }) => { const request = page.request; … }` 后解决。
  - 真实数据用例把运动图 12-10 的日期下标误写为 2（实为 12-09），footer 一直停在 12-09；改为第 4 天（下标 3）后通过。
  - 手机周视图最初 7 个 `M/D` 标签被 ECharts 自动隐藏为隔日显示；周视图改为 `interval: 0` + `hideOverlap: false`（月视图仍自动隐藏重叠标签），手机 E2E 断言 7 个标签可见。
  - 手机截图最初用 `fullPage: true`，fixed `.bottom-nav` 压住图表；手机最终截图改为 `fullPage: false` 视口截图并滚动定位，检查确认底部导航不再遮挡画布内容。
  - E2E 文件被 PowerShell `Set-Content -Encoding utf8` 写入 BOM；已用 `UTF8Encoding($false)` 去除，首字节为 `i`（`import`）。
  - 本机无法访问 `github.com:443`，`git push` 需在用户本地执行；上一轮营养 v2 与旧后端 404 修复已由用户提交为 `76e101c`（尚未推送），本轮第七版改动留在工作区，提交信息见本轮交付说明，推送由用户在本地完成。

### 第六版历史结果（2026-12-21，文本 Agent 分析每 100 克营养、后端按份量换算与修改餐食）

- 环境：测试库 `diet_test`（`127.0.0.1:55432`，`npm run test:db:setup` 重建/幂等迁移就绪）；测试后端 `npm run start:test`（`:3001`，注入 Fake Vision/Report/Text Agent）；E2E 前端 `npm run dev:test`（`:5174`，代理到 `:3001`）。
- 后端类型检查：`cd backend && npm run typecheck`（`tsc --noEmit`）退出码 0。
- 后端 API 测试 `npm run test:api`：实测 **5 个测试文件、52 条测试全部通过**（`Test Files 5 passed (5)`、`Tests 52 passed (52)`，8.09s）；开头校验输出 `[test-backend] ok: http://127.0.0.1:3001 (vision=fake-vision-v1, report=fake-report-v1, text=fake-text-v1)`：

| 测试文件 | 通过数 | 第六版覆盖要点 |
|---|---:|---|
| `backend/tests/meals.api.test.ts` | 15 / 15 | 自定义食物由 Fake 文本 Agent 返回每 100g 营养（无克数时估算 100g）、后端按份量换算并标记 `text_agent`（米线 120g → 132 千卡）；食物库引用按每 100g 计算、营养为空的库食物交给文本 Agent；Agent 失败/超时返回可重试 502/504 且不写库；纯食物库引用不调用文本 Agent；`GET /api/meals/:id` 归属与 404/422；`PATCH /api/meals/:id` 整餐替换、按 `id` 或同 `foodId` 原地匹配、校验 422、跨会话 404、Agent 失败/超时不改原餐食 |
| `backend/tests/recognition-drafts.api.test.ts` | 8 / 8 | 第二版草稿回归 + 确认草稿含未匹配食物时由文本 Agent 估算、失败/超时 502/504 不写库且可重试确认、修改拍照确认餐食保持 `source/recognition_draft_id` 与照片元数据、确认请求夹带营养字段 422 |
| `backend/tests/nutrition-reports.api.test.ts` | 11 / 11 | 第二版报告 + 第三版联合报告回归 + 手动构造历史 NULL 明细验证读取保持 `NULL`、报告计入未知不按 0 计 |
| `backend/tests/concerns-plans.api.test.ts` | 10 / 10 | 第四版困扰、分析、一周计划与采用回归（未改） |
| `backend/tests/activities.api.test.ts` | 8 / 8 | 第三版运动接口回归（未改） |

- 前端构建：`cd frontend && npm run build`（`vue-tsc -b && vite build`）通过，输出 `dist/index.html` 0.64 kB（gzip 0.44 kB）、`dist/assets/index-BZB5smsN.css` 46.86 kB（gzip 9.40 kB）、`dist/assets/index-FYa5cJNV.js` 190.67 kB（gzip 64.75 kB）。
- 前端 E2E `npx playwright test e2e`：实测 **7 个测试文件、11 条测试全部通过**（11 passed，8.7s）：

| 测试文件 | 结果 | 第六版覆盖要点 |
|---|---|---|
| `frontend/e2e/meal.spec.ts` | 通过 | 第一版手动记餐回归（保持原交互与文案） |
| `frontend/e2e/meal-persistence.spec.ts` | 通过 | 首页 → 记一餐（自定义 `测试米饭-*` 120g）→ 卡片 `139 千卡` / 蛋白 3.12g、无“热量未知” → 刷新仍在 → 首页已知热量 139 kcal、蛋白质 3.1g、无 `.unknown-note` |
| `frontend/e2e/meal-edit.spec.ts`（新增 3 条） | 通过 | ① 创建 `edit-米线-*` 120g → 132 千卡 → 点“修改”进入 `/meals/:id/edit` 带出原值 → 改晚餐 18:30、改名 `鸡胸肉-*` 200g、新增库食物米饭 100g → PATCH 200 → 返回 `/meals?date=2026-12-17`、toast“这一餐已更新”、整餐 `382 千卡`（鸡胸肉 266 千卡/蛋白 49.2g、米饭 116 千卡）、刷新保留且旧名称消失；② 访问不存在的餐食显示“餐食不存在”，可返回饮食记录；③ `page.route` mock 旧后端对 `GET /api/meals/:id` 返回通用 `404 NOT_FOUND`（“接口不存在”），页面显示“餐食加载失败”与“当前后端服务尚未更新”，不显示“餐食不存在”且无 `#meal-form`，点击“重试”后 GET 请求次数为 2 |
| `frontend/e2e/photo-meal.spec.ts` | 通过 | 上传识别草稿 → 米饭改 120g → 确认未匹配菜品 `小菜-e2e-*` 80g 由 Fake 文本 Agent 估算为 `120 千卡`/蛋白 6.4g，整餐 `259 千卡`，不再“热量未知”；刷新仍在；`mode=photo` 保留 |
| `frontend/e2e/navigation.spec.ts`（3 条） | 通过 | 指定日期上下文保存、报告周期/基准日期 URL 刷新与后退、390px 手机底部五项导航切换 |
| `frontend/e2e/concern-plan.spec.ts` | 通过 | 困扰 → 分析 → 计划 → 修改 → 采用 → 刷新全流程 |
| `frontend/e2e/activity.spec.ts` | 通过 | 记运动抽屉与联合报告回归 |

- 失败修复记录：
  - `backend/tests/meals.api.test.ts` 的“食物库营养为空”用例临时插入的 `无营养资料-*` 食物最初未清理，排序落在“番茄炒蛋”之前，导致 `frontend/e2e/meal.spec.ts` 的食物下拉 label 选择器失配；已为该用例加 `try/finally` 按 `id` 删除临时食物并清理测试库遗留行，重跑 API 52/52 与 E2E 11/11 均通过。
  - 本次营养分工 v2 与旧后端 404 误报修复实测：`backend` `npm run typecheck` 退出码 0；`npm run test:api` 5 个文件 52/52 通过（8.09s）；`frontend` `npm run build` 通过；`npx playwright test e2e` 7 个文件 11/11 通过（8.7s）。
  - 本机无法访问 `github.com:443`，git push 需在用户本地执行；上一轮的 README、`docs/phase-4-testing.md`、`docs/phase-5-navigation.md` 已由用户提交为 `87fbf21` 并推送；v2 营养分工、前端旧后端 404 区分与文档更新随后已提交为 `76e101c`（尚未推送）。

### 第五版历史结果（2026-12-20，多页面导航 + UI 打磨）

- 后端类型检查：`cd backend && npx tsc --noEmit`，退出码 0，无类型错误（本轮仅改前端，后端未改动）。
- 前端构建：`cd frontend && npm run build`，`vue-tsc -b && vite build` 通过（退出码 0，约 0.47s；输出 `dist/index.html` 0.64 kB、`dist/assets/index-DAvzmrf_.css` 46.70 kB（gzip 9.37 kB）、`dist/assets/index-0zWPPkje.js` 186.90 kB（gzip 63.73 kB））。
- 测试后端：`GET /api/health` 返回 `{"status":"ok","database":"up","agents":{"vision":"fake-vision-v1","report":"fake-report-v1","text":"fake-text-v1"}}`；E2E 前端 `:5174` 本轮重启以加载最新视图与样式模块，直访 `/meals?date=2026-12-18`、`/concerns`、`/activities` 等 history 路径均正常（Vite SPA fallback）。
- API 测试 `npm run test:api`：上一轮实测 5 个测试文件、40 条测试，**40/40 通过**（`Test Files 5 passed (5)`、`Tests 40 passed (40)`，约 6.27s；本轮未改后端，未重跑）；开头校验输出 `[test-backend] ok: ... (vision=fake-vision-v1, report=fake-report-v1, text=fake-text-v1)`：

| 测试文件 | 通过数 | 说明 |
|---|---:|---|
| `backend/tests/concerns-plans.api.test.ts` | 10 / 10 | 第四版：未登录 401、困扰 CRUD 与校验、级联删除、两匿名会话隔离、分析/计划失败与超时可重试且不落库、未分析 409、草稿项改删与最后一项 409、重复及并发采用只生效一次、空计划 409、近 7 天摘要默认不纳入 / 显式勾选才纳入、采用后运动记录与报告不变 |
| `backend/tests/nutrition-reports.api.test.ts` | 11 / 11 | 第二版报告 + 第三版联合报告（同日两餐三次运动、只有饮食、只有运动、空时段、Agent 失败降级等） |
| `backend/tests/recognition-drafts.api.test.ts` | 6 / 6 | 第二版拍照草稿回归 |
| `backend/tests/activities.api.test.ts` | 8 / 8 | 第三版运动接口回归 |
| `backend/tests/meals.api.test.ts` | 5 / 5 | 第一版手动记餐回归 |

- 前端 E2E `npm run test:e2e`：实际执行 6 个测试文件、8 条测试，**8/8 通过**（约 4.6s）：

| 测试文件 | 结果 | 说明 |
|---|---|---|
| `frontend/e2e/meal.spec.ts` | 通过（约 1.3s） | 第一版手动记餐回归（改从 `/meals/new` 进入，保留原交互并断言保存后回到 `/meals?date=...` 且有餐食卡片） |
| `frontend/e2e/meal-persistence.spec.ts` | 通过（约 1.6s） | 首页 → 快捷入口「记一餐」→ 保存（POST 201）→ 返回 `/meals?date=<today>` 并显示 `测试米饭-*` 与 `120 克` → 刷新仍可见；再回首页验证今日餐饮列表、未知热量/蛋白质显示“—”及未知提示 |
| `frontend/e2e/navigation.spec.ts`（3 条） | 通过（约 1.6s / 0.75s / 0.77s） | ① 直达 `/meals?date=2026-12-18` →「+ 记一餐」默认该日期并保持侧栏“饮食记录”选中 → 保存回到 `/meals?date=2026-12-18` 显示新记录 →「后一天」写入 `date=2026-12-19` → 后退回 12-18、刷新、前进到 12-19 均保留上下文；② `/reports?period=month&anchor=2026-12-18` 切换本周、后一天、后退两步与刷新，URL、`.report-tab.active` 与日期输入始终一致，直访 `/reports` 默认本周 + 今天；③ 390×844 手机宽度隐藏侧边栏、显示底部五项导航，依次切换首页/饮食/运动/困扰/报告并校验唯一 `.active` 与 `aria-current="page"`，刷新保持选中，进入 `/meals/new` 子页时“饮食”仍选中 |
| `frontend/e2e/photo-meal.spec.ts` | 通过（约 1.8s） | 首页「拍照记餐」→ `/meals/new?date=...&mode=photo` → 上传识别（两条候选）→ 米饭改 120 克 → 保存识别结果（201）→ 返回所选日期列表显示米饭 120 克 / 139 千卡与未知热量菜品 → 刷新仍可见 → 从列表再进拍照记餐，`mode=photo` 刷新后拍照区域仍在 |
| `frontend/e2e/concern-plan.spec.ts` | 通过（约 2.2s） | `/concerns` 新建 → `/concerns/<id>` 分析 → 点 `.concern-next-step` 的「制定一周计划」进入 `/concerns/<id>/plan` → 填条件（摘要默认未勾选）→ 生成草稿（3 项）→ 修改第二项 → 采用 → 刷新计划页唯一 `.status-pill` 为「已采用」→ 点「← 返回困扰详情」确认分析仍在、入口变为「查看一周计划」 |
| `frontend/e2e/activity.spec.ts` | 通过（约 2.3s） | 首页无表单/报告 → 快捷入口「报告」到 `/reports?period=week&anchor=...` 断言空时段提示 → 侧栏「运动记录」→「+ 记运动」打开抽屉，记快走 30 分钟保存（201）→ 抽屉关闭、汇总卡 30 分钟 / 1 次运动、列表“快走 / 30 分钟 / 消耗未知” → 侧栏「报告」断言 1 次 / 30 分钟 / 暂无饮食记录 → 刷新报告仍在 → 回运动页仍可见，直访 `/activities?date=...` 保留记录 |

- 额外布局与交互巡检（Playwright 临时脚本，均放在 `C:\Users\yan'xin'yue\AppData\Local\Temp\opencode\`，未入库）：
  - 全站巡检：在 1440 / 1280 / 1024 / 900 / 899 / 390 / 360 宽度下遍历 9 个页面，确认 `>=900px` 显示侧边栏且隐藏底部导航、`<900px` 相反，所有页面无横向溢出、无 console error/warning、无 pageerror 或失败请求；运动抽屉打开时焦点落在首个字段、Esc 可关闭。
  - 日期导航栏：1280 / 900 / 390 / 360 截图与量测，确认单行或两行排布整齐、无溢出；`后一天`/`前一天` 更新 URL 与输入值；输入 `2026-12-25` 触发 `?date=` 更新；`回到今天` 后 `.date-label em` 为 `.is-today`、`.today-btn` 为 disabled；报告页 label 为「报告基准日期」并联动 `?anchor=`；360px 下 `.date-controls` 三个控件同一行且都在卡内；console 无输出。
  - 首页底部（第五版当时为单张“最近一餐”卡片；后续「今日餐饮」沿用 `.home-recent > .card`、`.home-quick > .quick-grid` 等高规则与 `.home-recent-foot` 页脚，最新量测见“最近一次实际执行结果”）：1440 / 1280 空态与有记录态下 `.home-recent > .card` 与 `.home-quick > .quick-grid` 底边坐标一致（如 1280 有记录时均为 748px，空态两列底边也相同）；有记录时 `.home-recent-foot` 显示「今日共 N 餐 · M 条明细」；1024 / 900 / 390 无横向溢出、无 console 输出。
  - 困扰页：1440 / 1280 / 1024 下 `.concern-create-card` 与 `.concern-index` 底边坐标一致——0 / 1 条困扰时 1440 与 1280 均为 `168-580`、1024 为 `168-599`，3 条困扰时 1440 / 1280 为 `168-692`、1024 为 `168-776`；`<1024px` 单列堆叠正常；360–1440 全部无横向溢出。
  - 运动页：1440 / 1280 / 1024 下 `.stat-card--activity`、`.activity-section`、`.activity-list`（或 `.activity-empty`）底边一致：1440 空态为 `220-505`、1 条运动 `220-371`、2 条 `220-494`、4 条 `220-629`，1280 与 1024 同高；空态 CTA「记下第一次运动」可打开抽屉、Esc 关闭；保存 30 分钟快走后概览为 `30 分钟 / 1 次运动`、列表卡 `.activity-duration` 为 `30 分钟` 且含「消耗未知」，无 console 输出；360px 起无横向溢出。

> 说明：`backend/vitest.config.mts` 是历史默认入口，引用的 `tests/setup/global-setup.ts`、`tests/unit/`、`tests/integration/` 不在当前工作树中，因此旧的 `npm test` 别名不可用；请使用 `npm run test:api`。当前工作树中的接口回归为 `backend/tests/*.api.test.ts`。完整测试记录、硬边界证据与失败修复见 [`docs/phase-4-testing.md`](docs/phase-4-testing.md) 与 [`docs/phase-5-navigation.md`](docs/phase-5-navigation.md)。

### 真实模型联调状态

**未执行。** 当前 `backend/src/agents/index.ts` 的 `createRuntimeDependencies()` 只接受并接入了 `fake` provider（`VISION_PROVIDER=fake`、`REPORT_PROVIDER=fake`、`TEXT_PROVIDER=fake`；`NODE_ENV=production` 下使用 fake 默认直接报错，只有在显式设置 `ALLOW_FAKE_AGENTS_IN_PRODUCTION=true` 的知情演示部署中才允许并打印警告，Railway 演示部署即使用该开关），真实视觉/报告/文字模型适配器尚未实现；本项目所有 API 与 E2E 测试调用的都是固定 `FakeVisionAgent` / `FakeReportAgent` / `FakeTextAgent`，没有调用任何外部模型、没有产生模型调用日志，也没有把任何真实 API Key 写入仓库、前端、测试或输出。`x-test-text` 请求头只被 `FakeTextAgent` 读取，第六版也用于模拟营养估算失败/超时。真实联调需在单独、显式配置的环境中进行，不复用 `scripts/start-test-backend.ts`。

CI 配置见 `.github/workflows/ci.yml`（现为第一版的后端类型检查/测试 + 前端构建；第二至六版测试需按上表启动测试后端与测试库，CI 尚未更新）。

## 验收路径

> 以下路径按第五版多页面导航整理。测试环境为 `http://localhost:5174`（Fake Agent 测试后端 `:3001`），本地开发环境为 `http://127.0.0.1:5173`。桌面宽度（`>=900px`）通过左侧导航切换，手机宽度（`<900px`）通过底部“首页 / 饮食 / 运动 / 困扰 / 报告”切换。

### 界面排版与日期导航（第五版 UI 打磨）

1. **日期导航栏**（饮食记录、运动记录、报告页共用）：打开 `/meals`，顶部日期卡左侧应显示日历徽标、大号日期与相对日期胶囊（今天为实心绿“今天”）；右侧为分段“前一天/后一天”箭头、原生日期输入框与“回到今天”按钮。已是今天时“回到今天”为禁用状态；切到其他日期后按钮恢复可用，点击后 `.date-label` 回到今天、相对胶囊恢复实心绿。输入日期（如 `2026-12-25`）或点击箭头时 URL 的 `?date=` / `?anchor=` 同步更新，浏览器后退可回到之前的日期。
2. **日期导航响应式**：把窗口缩到 720px 以下（如 390px 或 360px），日期卡应换成两行：第一行为徽标、日期与相对胶囊，第二行“前一天 / 日期输入 / 后一天 / 回到今天”占满一行且全部位于卡片内，页面无横向滚动。
3. **首页今日餐饮与底部对齐**：打开 `/`，在 1440 / 1280 桌面宽度下，“今日餐饮”卡片与右侧六个快捷入口网格的底边应在同一水平线（无记录的空态与有记录时都一致）。有记录时卡片内部为可上下滚动的列表，按用餐时间从早到晚显示当天全部餐食（如早餐 → 午餐 → 加餐 → 晚餐，以实际 `eatenAt` 为准），每餐复用餐卡样式并保留左侧餐次色条与“修改”链接；底部固定显示“今日共 N 餐 · M 条明细”与“按用餐时间从早到晚 · 可上下滚动查看”，滚动列表区域时页脚不动。餐食较多时列表区域出现细滚动条，鼠标滚轮/触控板/触摸滑动或聚焦后用方向键/Home/End 可上下滚动，最后一条可完整看到；无餐时为空态虚线卡片 + 圆形徽章 + 居中提示。六张快捷入口统一图标底色与行高，悬停时上浮并显示右上角“→”。
4. **困扰页对齐与空态**：打开 `/concerns`，在桌面宽度下左侧“添加困扰”卡片（操作按钮固定在底部）与右侧列表卡片底边对齐：无困扰时右侧为虚线区域内的圆形 🗒️ 徽章与居中说明；有困扰时列表下方显示“共 N 条困扰 / 内容只属于当前匿名会话，分析与计划仅供参考”。窗口窄于 1024px 后两卡改为上下堆叠，无横向滚动。
5. **运动页看板**：打开 `/activities`，1024px 及以上为左右双栏等高看板——左侧概览卡显示当天总分钟数（44px）与“N 次运动”胶囊，右侧为运动记录列表。空态时右侧为淡青渐变的虚线卡片（🏃 徽章 + 说明 +「记下第一次运动」按钮），左侧底部为虚线提示；点击「记下第一次运动」应打开新增运动抽屉，Esc 或点遮罩可关闭。记录 2 项及以上不同运动后，左侧概览卡底部出现“各项目时长占比”进度条（按项目聚合当天真实分钟数）。窄于 1024px 时改为单栏堆叠，概览卡占满整行并隐藏其内部重复的空态提示，360px 起无横向溢出。

### 报告页每日图表（第七版起，第八版更新运动消耗与旧后端回退）

1. 在测试环境打开 `/reports?period=week&anchor=2026-12-09`（或从首页快捷入口「报告」、侧栏/底部导航「报告」进入）。时段内至少有一餐或一次运动时，联合报告头部下方依次出现「每日已知摄入热量」（绿色柱，单位 `kcal`）与「每日运动消耗热量」（青绿柱，单位 `kcal`）两张卡，两张图的日期轴与网格横向对齐：桌面画布高 240px，`<=720px` 为 216px；周视图 7 个 `M/D` 标签全部显示（手机上也全部可见），切到「本月」后日期轴为自然月 31 天并自动隐藏重叠标签，URL 仍为 `period=month&anchor=<基准日期>`。
2. 默认选中基准日期（`anchor`），底部详情条与画布内提示框显示该日详情；用鼠标点击柱状图某天（或手机点按），详情条、提示框（限制在画布内）与跳转链接同步切换到该日，点击网格外不会改变选择。饮食图：完整日「完整」+「已知 278 kcal，2 条食物明细中 2 条可计算」；部分未知日「部分未知」+「已知 139 kcal，2 条食物明细中 1 条可计算」+「另有 1 条食物明细热量未知，未计入合计」；全部明细未知日画虚线框「未知」（不画 0 柱）+「热量未知」+「2 条食物明细均不可计算，未按 0 计」；没有饮食记录留空 +「无记录」+「这一天还没有饮食记录」。
3. 运动图（第八版）：有估算值时显示「已估算」+「消耗约 105 kcal」+「运动 30 分钟 · 1 次运动」+「按 MET 与默认体重 60kg 估算，仅供参考」，柱高为该日估算 kcal（如骑行 40 分钟 272、步行 30 分钟 105、步行 20 分钟 70，周合计 447）；有运动但无法估算（如历史未知活动类型）画虚线框「未知」并显示「消耗未知」+「运动 45 分钟 · 2 次运动（未估算消耗，未按 0 计）」，不显示 kcal、不按 0 计；没有运动记录留空并显示「无记录」+「这一天还没有运动记录」。图例为「估算消耗 / 消耗未知 / 无记录留空」。报告活动统计卡显示「估算消耗：447 千卡（按 MET，仅供参考）」，无法估算时显示「消耗：未知（未按 0 计）」。
4. 点击饮食图详情条右侧「查看当天饮食记录 →」跳到 `/meals?date=<该日>`，点击运动图「查看当天运动记录 →」跳到 `/activities?date=<该日>`；浏览器后退回到相同的 `period`/`anchor` 报告页并默认重新选中锚点日。
5. 空时段与仅运动：新匿名会话打开 `/reports` 时显示「这个时段还没有饮食或运动记录」与「去记第一餐」（链接 `/meals/new?date=<anchor>`），不渲染图表和统计卡，底部免责声明仍在；只记一次运动（如快走 30 分钟，未指定强度按基础 MET = 129 kcal）后，统计卡显示「暂无饮食记录」与「估算消耗：129 千卡（按 MET，仅供参考）」，运动图正常画柱（`消耗约 129 kcal`），热量图卡内显示「这个时段还没有饮食记录」+「去记第一餐」，运动图不显示该入口。
6. 旧后端兼容（第八版）：若线上 backend 仍是旧版、`/api/reports` 没有 `daily`（但报告非空），报告页先显示「正在按日汇总图表数据…」，随后按 `[range.start, range.end)` 逐日拉取 `/api/meals?date=` 与 `/api/activities?date=` 并画出两张真实柱状图（周 7 天、月 31 天），不会变成两张卡各自的空态按钮；若后端是第七版（`daily` 存在但缺少 `activityEnergyKcalKnown`），前端只为有运动的日期调用 `/api/activities` 补算估算消耗；若 `/api/activities` 的 `estimatedEnergyKcal` 恒为 `null`，受支持的六种活动类型按同一 MET 公式兜底估算，未知类型仍为 `null`。回退请求失败时显示「每日图表暂时加载失败」与「重试加载图表」。
7. 说明：真实 API 新写入的餐食由食物库或文本 Agent 给出营养，不再产生热量未知明细；要查看饮食“部分未知 / 全部未知”需使用历史遗留（`nutrition_source = NULL`）明细；运动“消耗未知”只出现在 `activity_code` 为空或不在支持列表的历史运动记录。E2E 通过 mock 报告覆盖这些状态并模拟旧后端，截图用测试脚本把两条测试明细营养置 `NULL` 模拟。
8. 实测截图：[`docs/screenshots/reports-charts-desktop.png`](docs/screenshots/reports-charts-desktop.png)、[`docs/screenshots/reports-charts-desktop-month.png`](docs/screenshots/reports-charts-desktop-month.png)、[`docs/screenshots/reports-charts-mobile.png`](docs/screenshots/reports-charts-mobile.png)、[`docs/screenshots/reports-charts-mobile-activity.png`](docs/screenshots/reports-charts-mobile-activity.png)。接口字段见 [`docs/api.md`](docs/api.md)“运动”与“报告”小节。

### 手动记餐（第一版）

1. 打开首页 `http://127.0.0.1:5173/`，首次访问自动创建匿名会话；首页只展示今日摘要、今日餐饮和快捷入口。
2. 点击快捷入口“记一餐”（或左侧“饮食记录” → “+ 记一餐”），进入 `/meals/new?date=<今天>`；选择“午餐”，添加一条食物库明细（如米饭 150g）和一条自定义明细（如番茄炒蛋，半份）。
3. 点击“保存这一餐”，提示“这一餐已保存”并返回 `/meals?date=<录入日期>`，列表出现两条明细：米饭显示按克数计算的营养（150g → 174 千卡）；番茄炒蛋无克数按 `portionNote` 交给文本 Agent 估算（当前 Fake Agent 命中关键字按 100g 估算为 85 千卡/蛋白 4.8g），明细带 `nutrition_source = text_agent`，不再显示“热量未知”。
4. 刷新 `/meals?date=<日期>`，URL 中的日期与记录保持不变；回到首页，今日餐饮列表（按用餐时间从早到晚）与今日统计随真实记录更新（文本 Agent 估值计入已知热量与蛋白质；只有历史遗留未知明细时才显示“—”并提示未知条数未按 0 计）。
5. 在饮食记录页切换前一天/后一天，日期写入 `?date=`，只看到对应本地日的记录；浏览器后退可回到之前的日期。
6. **修改已添加的餐食（第六版）**：在饮食记录卡片或首页今日餐饮列表中该餐的餐卡上点击“修改”（列表较长时先在卡片内滚动到对应餐食），进入 `/meals/<餐食 ID>/edit`，表单带出原餐次、时间和明细；修改餐次/时间/食物/克数或增删明细后点击“保存修改”，提示“这一餐已更新”并返回该餐日期的列表 `/meals?date=<原日期>`，卡片显示重新计算的营养（新增自定义食物仍由文本 Agent 估算），刷新后修改保留。访问不存在或非法的餐食 id 时显示“餐食不存在”并可返回饮食记录。
7. 接口示例：`POST /api/meals`，`GET /api/meals?date=YYYY-MM-DD`，`GET /api/meals/:id`，`PATCH /api/meals/:id`（整餐替换，明细可带原 `id`）；未知食物营养估算失败/超时返回可重试的 `502 AGENT_FAILED` / `504 AGENT_TIMEOUT` 且不写库；营养规则与字段限制见 [`docs/api.md`](docs/api.md)。

### 拍照记餐（第二版）

1. 在测试环境中打开 `http://localhost:5174/`（后端为 `:3001` 的 Fake Agent 测试后端），点击首页快捷入口“拍照记餐”（或饮食记录页的“拍照记餐”），进入 `/meals/new?date=<日期>&mode=photo`。
2. 在“拍照记餐”区域选择“照片餐别/拍照时间”，上传一张餐食照片，点击“识别照片”。
3. 等待出现两条识别候选（如“米饭 150 克”“番茄炒蛋 120 克”），此时当天餐次列表不会出现这顿饭。
4. 把米饭重量改成 `120`，点击“保存识别结果”。页面返回 `/meals?date=<所选日期>`，列表出现米饭 `120 克` 和按食物库重算的热量（139 千卡）；未匹配食物库、多匹配按自定义保存或只有文字份量的明细由文本 Agent 估算营养（Fake Agent 下 80g 未匹配菜品为 120 千卡），确认前候选列表提示“营养待估算/营养由文本 Agent 估算”，保存后不再显示“热量未知”。历史遗留的无营养明细仍显示“热量未知”。
5. 刷新列表页，确认后的餐食仍在当天列表中；未确认的草稿不计入报告。再次进入拍照记餐时 `mode=photo` 保留在 URL 中，刷新后仍停留在拍照识别标签。
6. 报告接口示例：`GET /api/reports?period=week&anchor=2026-12-09`（需带会话 Cookie），返回 `diet`、`activity`、`metrics`、`habits`、`narrative`、`range`、`empty`。

### 记运动与联合报告（第三版）

1. 在测试环境中打开 `http://localhost:5174/`（或本地开发环境的 `http://127.0.0.1:5173`）。
2. 进入 `/activities`（左侧“运动记录”或首页快捷入口“记运动”），页面为“当天概览 + 运动记录”双栏看板。点击空态中的「记下第一次运动」或右上角“+ 记运动”打开抽屉（直访 `/activities?new=1` 也会自动打开）；选择“运动项目”（默认快走），填写“运动时长（分钟）”如 `30`，可选强度，点击“保存运动”。
3. 抽屉关闭并提示“这次运动已保存”；左侧概览卡显示 `30 分钟`、“1 次运动”胶囊与“估算消耗约 129 千卡（MET，仅参考）”（快走 4.3 MET × 默认体重 60kg × 0.5 小时，表单未指定强度按基础 MET），右侧运动记录卡片出现快走图标徽章、项目与时间，以及“强度未指定 · 约 129 千卡（估算）”和时长胶囊 `30 分钟`，卡片底边与概览卡齐平。再记录不同运动项目后，概览卡底部会显示按项目聚合的“各项目时长占比”进度条。
4. 刷新页面，记录仍在当天；切换前一天/后一天时 `?date=` 同步变化。首页“运动时长”统计读取当天真实运动记录，并显示“估算消耗约 129 千卡（MET，仅参考）”。
5. 进入 `/reports`（首页快捷入口“报告”会带上 `?period=week&anchor=<日期>`，侧栏“报告”为默认 `week` + 今天），可切换“本周/本月”与基准日期，按所选时段展示：
   - 只有运动：运动统计（次数/分钟数/运动日/“估算消耗：129 千卡（按 MET，仅供参考）”）+ “暂无饮食记录” + 运动图 `消耗约 129 kcal`；无法估算的旧类型显示“消耗：未知（未按 0 计）”；
   - 只有饮食：饮食统计 + “暂无运动记录”；
   - 两者都有：两组统计与联合文字解读（有估算消耗时文字说明按 MET 估算合计约 N 千卡、默认体重 60kg、仅供参考，并附 caveat）；
   - 两者都没有：“这个时段还没有饮食或运动记录”；
   - 文字解读不可用：保留两组统计并提示“文字解读暂时不可用”。
6. 接口示例：`POST /api/activities`（JSON：`activityType`、`startedAt`、`durationMinutes`、可选 `intensity`；成功返回 `estimatedEnergyKcal` 与 `estimationMethod: "met_estimate_v1"`，客户端夹带热量字段返回 422），`GET /api/activities?date=2026-12-20`（历史 NULL 行按同一公式解析，未知活动类型保持 `null`）；报告仍为 `GET /api/reports?period=week|month|year&anchor=YYYY-MM-DD`（第八版起 `activity.activityEnergyKcalKnown` 与 `daily[].activityEnergyKcalKnown` 为 MET 估算合计或 `null`）。公式、常数表与示例见 [`docs/api.md`](docs/api.md)“运动”小节。

### 我的困扰与行动计划（第四版，已接入第五版页面）

1. 在测试环境中打开 `http://localhost:5174/concerns`（或本地开发环境 `http://127.0.0.1:5173/concerns`），填写“困扰标题”“困扰描述”，点击“添加困扰”，自动进入 `/concerns/<困扰 ID>` 详情页；刷新详情页仍停留在同一条困扰，详情页提供“← 返回我的困扰”。
2. 在详情页点击“分析困扰”，等待出现分析摘要、“可能的影响因素”与“可以尝试的行动”；刷新后分析结果仍在。模型失败或超时时页面显示错误与“重试分析”，失败时不留下半成品。
3. 分析完成后详情页出现计划入口卡片（`.concern-next-step`，无计划时链接为“制定一周计划”），点击进入 `/concerns/<困扰 ID>/plan` 计划页；计划页提供“← 返回困扰详情”，没有分析结果时提示“还没有分析结果”并给出“去分析困扰”链接。
4. 在计划页“生成一周计划”中填写“可用时间”“饮食偏好”“活动限制”；复选框“纳入我近 7 天的饮食和运动摘要”**默认不勾选**，只有主动勾选才会把当前匿名会话本人近 7 天的饮食与运动摘要纳入本次计划，生成成功后复选框重置为未勾选。
5. 点击“制定一周计划”生成草稿；每条安排可“修改”（安排类别/标题/说明）或“删除”，至少保留一项。
6. 点击“采用计划”后状态标签变为“已采用”，修改/删除/采用按钮消失；重复或并发点击只保存一次。刷新计划页仍显示修改后的安排与“已采用”状态（整页唯一 `.status-pill`）；返回详情页时分析结果仍在，计划入口变为“查看一周计划”。计划中的运动只是安排，不会出现在当天运动记录或联合报告中。
7. 接口示例：`POST /api/concerns`（JSON：`title`、`description`），`GET /api/concerns/:id`，`PATCH /api/concerns/:id`，`DELETE /api/concerns/:id`，`POST /api/concerns/:id/analyze`（无请求体），`POST /api/concerns/:id/plans`（JSON：可选 `availableTime`、`dietaryPreferences`、`activityLimitations`、`includeRecentSummary`），`GET /api/weekly-plans/:id`，`PATCH/DELETE /api/weekly-plans/:id/items/:itemId`，`POST /api/weekly-plans/:id/adopt`。错误码、请求字段限制与硬边界见 [`docs/phase-4-testing.md`](docs/phase-4-testing.md)。

## 设计要点

- 会话令牌形如 `diet_<32 字节 base64url>`，仅在 Set-Cookie 中出现；数据库保存 64 位十六进制 SHA-256 摘要。
- 创建用户和会话在同一个事务中完成；已有有效 Cookie 时直接恢复，不重复建用户。
- 客户端不能指定 `user_id`；所有查询和写入都使用会话解析出的用户。
- 餐食/运动时间必须带时区偏移或 `Z`，后端存 `timestamptz`，查询按用户时区换算本地日边界；运动的跨日归属按 `started_at` 开始时间计算，与饮食记录同一套时区逻辑；报告的周/月/年区间同样按用户时区计算。
- 营养快照（第六版起）：食物库引用且有克数且至少一项营养非空时本地计算（`nutrition_source = food_reference`）；其余明细（自定义食物、只有份量说明无克数、食物库营养全空）由共享文本 Agent 的 `food_nutrition` 任务分析每 100 克营养（无克数时附带估算克数），后端函数 `calculateNutritionFromAnalysis` 只做份量换算并写入 `nutrition_source = text_agent`。后端不在本地猜测营养值；Agent 失败/超时（502/504，可重试）整次请求不写库。历史遗留的无营养明细读取时保持 `NULL`，不当 0。
- 第二版硬边界：Agent 只提议、后端决定；模型不得生成营养值或直接写库；第二版当时营养只来自食物库，第六版起未知食物营养由文本 Agent 估算（草稿确认仍不会接受客户端提交的营养字段）；草稿不计入报告；一个草稿最多生成一餐；第三版当时缺少可靠依据的运动消耗保持 `NULL`，第八版起改由确定性 MET 公式估算（不调用 Agent），未知活动类型仍保持 `NULL`、不按 0 计。
- 第六版硬边界：未知食物营养必须走现有共享 `TextAgent` 的 `food_nutrition` 任务（v2）：Agent 只输出每 100g 营养（`kcalPer100g` 必填 0–1000，其余可空 0–100）与无克数时的 `estimatedGrams`（0–10000），经 strict zod 校验后由后端 `calculateNutritionFromAnalysis` 按份量换算，Agent 实现不做份量缩放；当前只接入 Fake 实现；Agent 调用在写事务之外，失败/超时（8 秒）映射为可重试 502/504 且不落库，不产生半成品或本地兜底；`PATCH /api/meals/:id` 为整餐替换，明细 `id` 必须属于该餐且不重复，跨会话/不存在返回 404 `MEAL_NOT_FOUND`，原地更新保留行 `id` 与拍照元数据，`source`/`recognition_draft_id` 不变；历史遗留营养 `NULL` 明细保持未知、不按 0 计。
- 第七版起 / 第八版图表边界：报告页两张图优先读取后端 `GET /api/reports` 返回的 `daily`（`ReportDailyPoint`）；`daily` 按会话用户时区从 `range.start` 逐日补齐到 `range.end`，无记录（`mealCount = 0`）、有餐但全部明细热量未知（`itemsWithKnownEnergy = 0` 且 `energyKcalKnown = null`）与部分已知（`energyKcalKnown` 只合计已知明细）严格区分，运动同理区分无运动、有运动但 `activityEnergyKcalKnown = null` 与可估算，未知热量/未知消耗永不当 0 画柱。第八版起旧后端响应缺少 `daily`（或为空数组）且报告非空时，前端按半开区间 `[range.start, range.end)` 的每个本地日并行调用 `GET /api/meals?date=` 与 `GET /api/activities?date=` 在浏览器聚合成同样的 `ReportDailyPoint[]`；v7 的 `daily` 缺少 `activityEnergyKcalKnown` 时只为有运动日期调用 `/api/activities` 补算；前端估算公式与后端镜像在 `frontend/src/utils/activityEnergy.ts` 与 `backend/src/domain/activity.ts`，两端需保持同步，未知/旧版活动类型仍为 `null`。文字 Agent 不接收 `daily`，仍只拿后端算好的聚合统计与 `metricKeys`；选中某天只用于展示完整度/估算消耗与跳转到 `/meals?date=…` / `/activities?date=…`，不修改任何数据；ECharts 通过 `use()` 按需注册 `CanvasRenderer`、`BarChart`、`CustomChart`、`GridComponent`、`TooltipComponent`、`AriaComponent`，没有整包引入。
- 第三版硬边界（第八版更新运动消耗）：运动记录同样只信任会话用户；运动时长只接受 1..1440 的整数分钟；运动消耗由后端按固定公式 `MET × 默认体重 60kg × durationMinutes / 60` 确定性估算并持久化（`estimation_method = "met_estimate_v1"`、`met_value`、`weight_kg = 60`、`calculation_version = "met-v1"`），不调用任何 Agent；客户端不能提交热量字段（strict zod 422）。历史 NULL 行读取时仅对受支持的六种 `activity_code` 按同一公式解析（`estimationMethod = "met_estimate_v1"`），`activity_code` 为空或不在支持列表时 `estimatedEnergyKcal` 与 `estimationMethod` 保持 `null`，不按 0 计；报告 `activity.activityEnergyKcalKnown`、`metrics.activityEnergyKcalKnown` 与 `daily[].activityEnergyKcalKnown` 使用同一 `resolveActivityEnergy`，无运动或全部无法估算时为 `null`。估算值只作参考（目前没有用户体重字段，统一按 60kg）；联合报告的饮食与运动分别按用户和时间区间聚合，不通过会重复计数的 join 合并。
- 第四版硬边界：困扰、分析、计划、计划项的归属全部由服务端从匿名会话取得，跨会话与跨计划访问一律 404；文字 Agent 只做分析与计划草案生成，输出必须通过 strict zod 校验后后端才落库，失败/超时不写半成品且可重试；近 7 天饮食/运动摘要默认不纳入，只有用户显式勾选（`includeRecentSummary === true`）才计算本人窗口统计，未勾选时数据库保持 SQL `NULL` 并由 CHECK 约束强制成对一致；计划中的运动只存在于 `weekly_plan_items`，不写入 `activity_logs`、不改变实际运动记录与报告；草稿至少保留一项，采用后在事务内行锁下只生效一次，重复/并发采用不产生第二次写入，采用后草稿改删被拒绝。
- 首页「今日餐饮」（第八版后迭代）：不新增后端接口或数据库迁移，只在前端对 `GET /api/meals?date=<今天>` 返回的当天餐食按 `eatenAt` 升序重排（同一时间按 `createdAt`、`id` 兜底），从早到晚全部复用 `MealCard` 渲染进 `.today-meals-scroll`；滚动区有界（桌面 `max-height: 280px`、`<=640px` 为 `300px`）且为可聚焦 `role="region"`，`.home-recent-foot` 固定在滚动区外显示餐次/明细汇总与滚动提示。内嵌 `.meal-card` 只覆盖外框样式，不改变 `MealCard.vue` 的明细、热量或“修改”操作；无餐时保留空态，不渲染滚动区。
- 确认请求 strict zod 拒绝客户端夹带营养字段；草稿候选原始 `candidates` 不被确认覆盖；确认后的餐食 `source='photo'`，手动餐食 `source='manual'`。
- 数据库同时有 CHECK 约束和应用层 zod 校验；RLS 已开启，服务端角色因没有 policy 而绕过，匿名密钥无法直接读写。

## 已知边界

- 第一版只支持同一浏览器的匿名身份；清除 Cookie 等于换新用户，尚不支持账号绑定或跨设备同步。
- 第六版起自定义食物与营养为空的库食物会在保存/修改/草稿确认时由共享文本 Agent 分析每 100g 营养、后端按份量换算并写入快照；当前 `TextAgent` 只接入 `FakeTextAgent`（关键字每 100g 表，无克数时估算 100g），真实文本模型适配器尚未实现，因此估值仅用于演示/测试，不代表真实营养数据。历史遗留（第六版之前写入或非 API 写入）的无营养明细保持未知、不按 0 计；修改一条餐食会重新调用 Agent 分析全部未知明细，不保留旧估值版本。
- 第二版已实现拍照记餐草稿/确认链路和报告聚合/降级，但**真实视觉模型与报告模型适配器尚未实现、真实模型联调未执行**；测试使用 Fake Agent。
- 图片目前用本地 `LocalImageStore`（默认 `backend/.local-storage/meal-images`，镜像内 `/app/.local-storage/meal-images`）保存，尚未接入 Supabase 私有存储、限流、真实图片重编码/去 EXIF/最长边压缩。Railway 上容器文件系统是临时的：只有未确认草稿的图片预览需要跨重启保留（可挂单副本 Volume 到 `/data` 并设 `IMAGE_STORAGE_DIR=/data/meal-images`）；不挂卷时已确认餐食不受影响、草稿仍可用数据库候选确认，只是预览图 404。长期多副本方案需把 `ImageStore` 换成 Supabase 私有存储（见 [`docs/railway-deploy.md`](docs/railway-deploy.md)）。
- 第八版起运动消耗改为按活动类型、强度与时长用确定性 MET 公式估算并随记录持久化；目前没有用户体重字段，统一使用默认参考体重 60kg，且没有个体差异、心率/配速等校正，估算值仅作参考、不代表实测消耗。第三版及更早写入的历史记录能量列为 `NULL`，读取时对仍受支持的六种活动类型按同一公式解析，`activity_code` 为空或不在支持列表（旧版未知类型）时 `activityEnergyKcalKnown` / `estimatedEnergyKcal` 保持 `null` 并明确标注“未知、未按 0 计”。
- 首页「今日餐饮」只展示当前会话时区的“今天”餐食，按 `eatenAt` 从早到晚全部渲染在固定高度的滚动区域（桌面 280px、手机 300px）内；列表不会自动滚动到当前时间，也不做虚拟滚动或分页，同一天餐食很多时需在列表区域内上下滚动查看（触摸滑动、鼠标滚轮或聚焦后方向键/Home/End 均可），页面其它区域不随之滚动；无餐时仍是空态卡片。
- 报告已独立为 `/reports` 页面，前端提供“本周/本月”切换并通过 `?anchor=` 锚定基准日期；`year` 周期接口已支持并有 API 测试，但页面暂未提供“本年”切换按钮，也没有按月/按年的历史报告浏览列表（只能通过基准日期或 URL 查看对应时段）。
- 报告图表固定展示按本地日数据：周视图 7 列、月视图 28–31 列，年周期接口返回的 `daily`（365/366 条）暂未在图表中展示。饮食柱只代表“已知热量”合计，部分未知日的柱高不含未知明细；运动柱只代表“按 MET 估算的消耗”合计，有运动但无法估算的日期画“未知”虚线框；图表不会把未知热量或未知消耗画成 0。第八版起旧后端响应缺少 `daily` 时前端按 `[range.start, range.end)` 逐日回退拉取 `GET /api/meals` 与 `GET /api/activities` 并在浏览器聚合（周 7 天 / 月 31 天各一次并行请求），v7 的 `daily` 缺少 `activityEnergyKcalKnown` 时只为有运动的日期调用 `/api/activities` 补算；回退数据与新版后端 `daily` 同构，但每月回退最多会多发 62 个请求，建议 backend 仍部署到第八版。为接入 ECharts，`echarts@6.1.0` + `vue-echarts@8.4.0` 按需打包后当前主包约 733 kB（gzip 约 250 kB），`vite build` 会提示单个 chunk 超过 500 kB，后续可考虑把报告页图表改为路由级懒加载以减小首屏体积。
- 第五版前端使用 history 路由：Vite 开发/测试服务器已自动回退到 `index.html`；生产环境静态托管若未配置“非静态资源请求回退到 `index.html`”，刷新或直达 `/meals/new`、`/concerns/:id/plan` 等子路径会 404。Railway 部署已提供 `frontend/nginx/default.conf.template`（`try_files $uri $uri/ /index.html` 回退 + `/api/` 同源转发）满足这两项要求；改用其他托管方式时仍需自行配置 fallback 与 `/api` 转发。
- 真实文字模型适配器尚未实现，`TEXT_PROVIDER` 目前仅支持 `fake`（第六版新增的营养估算任务同样只有 `FakeTextAgent` 实现）；真实视觉/报告/文字模型联调均未执行。
- 困扰的编辑/删除与分析与困扰计划已拆分为 `/concerns/:id` 与 `/concerns/:id/plan` 两个页面，但每个页面仍只展示最新一条分析与最新创建的一份计划：同一困扰可多次分析或生成计划，暂不支持切换到历史分析/旧计划，也不支持取消采用、删除整份计划或编辑/删除分析结果；困扰列表暂无分页、搜索或状态筛选。
- 时区在会话创建/更新时写入用户记录；跨时区旅行后重新打开页面会按浏览器时区更新。
