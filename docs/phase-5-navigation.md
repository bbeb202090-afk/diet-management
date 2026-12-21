# 第五版多页面导航与 UI 打磨说明及最近一次执行记录

执行日期：2026-12-20。以下命令、文件与结果均为本仓库实际执行所得；所有改动（含第一至四版）保持未提交。本文件对应 README 的“第五版（前端多页面导航）”小节，记录 Vue Router 多页面重构与随后的界面统一打磨。

## 1. 范围与结论

- **只改前端**：后端接口、路由、服务、数据库结构、匿名会话与第一至四版硬边界均未改动；`vue-router@^4.6.5` 加入 `frontend/package.json` 依赖。
- **从单页仪表盘 + 极简 hash 路由迁到 history 多页面**：`frontend/src/router/index.ts` 使用 `createWebHistory`，9 条路由（含兜底重定向）覆盖首页、饮食列表、记一餐、运动、困扰列表、困扰详情、一周计划、报告；刷新、浏览器后退/前进与直达子路径均可用。
- **页面与公共逻辑拆分**：`App.vue` 只保留共享布局、启动占位、`RouterView`、页脚与 toast；8 个 `views/*.vue` 各管一个页面；匿名会话/食物目录与 toast 抽为 `state/session.ts`、`state/toast.ts` 单例；`DateNavigator.vue`、`MealCard.vue`、`NavIcon.vue` 为共享组件，`MealList.vue` 复用 `MealCard`，`ActivityForm.vue` 增加 `compact` 供抽屉使用。
- **UI 统一打磨**：日期导航栏重做；首页底部两列等高对齐与快捷入口美化；困扰页左右卡片等高对齐与空态重做；运动页重做为“当天概览 + 运动记录”双栏看板。
- **兼容性**：第一至四版既有测试依赖的类名与精确文案保持一致（见第 7 节）；后端 API 5 个文件 40 条未受影响；前端 E2E 扩展为 6 个文件 8 条并全部通过。
- **未执行真实模型联调**，测试仍只注入 `FakeVisionAgent` / `FakeReportAgent` / `FakeTextAgent`；仓库内无临时 QA 脚本或截图入库。

## 2. 路由、标题与滚动行为

`frontend/src/router/index.ts`：

| 路径 | 命名路由 | `meta.title`（页面标题后缀 `· 饮食管理`） | 查询参数与用途 |
|---|---|---|---|
| `/` | `home` | 今日概览 | 今日摘要、今日餐饮（按用餐时间滚动的全部今日餐食）、六个快捷入口 |
| `/meals` | `meals` | 饮食记录 | `?date=YYYY-MM-DD` 指定查看日期，缺省为今天 |
| `/meals/new` | `meal-new` | 记一餐 | `?date=YYYY-MM-DD` 录入日期；`&mode=photo` 切到拍照识别标签 |
| `/activities` | `activities` | 运动记录 | `?date=YYYY-MM-DD` 指定日期；`&new=1` 自动打开新增运动抽屉 |
| `/concerns` | `concerns` | 我的困扰 | 添加困扰表单与列表 |
| `/concerns/:id` | `concern-detail` | 困扰详情 | 编辑/删除困扰、AI 分析与重试、计划入口卡片 |
| `/concerns/:id/plan` | `concern-plan` | 一周计划 | 条件表单、生成草稿、单项修改/删除、采用与查看 |
| `/reports` | `reports` | 报告 | `?period=week\|month&anchor=YYYY-MM-DD` |
| `/:pathMatch(.*)*` | — | — | 未知路径重定向到 `/` |

- **查询参数规范化**：日期缺省或非法时回退为浏览器本地今天（`normalizeDateQuery`）；`period` 缺省或非法时回退为 `week`。日期与周期保存在 URL 中，刷新与后退/前进后页面状态一致。
- **历史记录策略**：记录页/运动页切换日期、报告页切换周期与基准日期使用 `router.push`（保留后退历史）；录入页内切换日期/模式与关闭运动抽屉移除 `new=1` 使用 `router.replace`。
- **页面标题**：`router.afterEach` 读取 `to.meta.title` 写入 `document.title`（无标题时为 `饮食管理`）。
- **滚动行为 `scrollBehavior`**：
  1. 有 `savedPosition`（浏览器后退/前进）时恢复原位置；
  2. 目标带 `hash` 时滚动到对应锚点（`top: 16`）；
  3. 同一页面仅查询参数变化（`to.path === from.path && to.name === from.name`）时返回 `false`，保持滚动位置；
  4. 其余情况回到页面顶部 `{ top: 0 }`。

## 3. 共享布局与会话

`frontend/src/App.vue`：

- **桌面（`>=900px`）**：左侧固定侧边栏 `.sidebar`（品牌、五个入口、提示与隐私说明、会话时区标签），隐藏移动顶栏与底部导航。
- **手机（`<900px`）**：隐藏侧边栏，显示移动顶栏 `.mobile-topbar` 与底部五项导航 `.bottom-nav`（首页 / 饮食 / 运动 / 困扰 / 报告）。
- **选中规则**：导航项由 `isSectionActive(path)` 显式判断——`/` 仅精确匹配；其他栏目路径等于自身或以 `path + "/"` 开头时选中，因此 `/meals/new` 保持“饮食记录”选中、`/concerns/:id` 与 `/concerns/:id/plan` 保持“我的困扰”选中。选中项带 `.active` 与 `aria-current="page"`；`RouterLink` 使用 `custom` + `v-slot` 渲染真实 `<a href>`。
- **启动占位**：`onMounted` 调用 `bootstrap()`；加载中显示“正在准备会话…”，失败显示“无法连接后端”与“重新加载”按钮，成功后才渲染 `RouterView`。
- **全局提示**：`state/toast.ts` 保存跨页面保存提示，由共享布局展示；`onBeforeUnmount` 清理。

`frontend/src/state/session.ts` 与 `frontend/src/state/toast.ts`：

- `useAppSession()` 单例启动：`bootstrap(force?)` 恢复或创建匿名会话并加载食物目录，多个页面共用同一份 `user` / 食物数据与 `loading` / `bootError` 状态，避免切页重复请求。
- `useToast()` / `clearToast()` 管理跨路由保存成功提示（例如“这一餐已保存”“这次运动已保存”）。

## 4. views 与 components 拆分

| 文件 | 职责 |
|---|---|
| `views/HomeView.vue` | 今日真实统计（未知显示“—”与未知提示）、今日餐饮（当前为 `.today-meals-card` 内 `.today-meals-scroll` 按 `eatenAt` 升序滚动复用 `MealCard`，底部固定 `.home-recent-foot`；第五版当时为单张最近一餐卡片 + `footer` 插槽）、六个快捷入口 |
| `views/MealsView.vue` | `?date=` 日期导航、当天餐次列表、进入手动/拍照录入 |
| `views/MealNewView.vue` | 手动填写 / 拍照识别标签切换、录入日期、返回列表链接；保存后跳回所选日期列表 |
| `views/ActivitiesView.vue` | `?date=` 日期导航、双栏看板、新增运动抽屉、`?new=1` 自动打开 |
| `views/ConcernsView.vue` | 添加困扰表单（字段/服务端错误回填）与列表，进入详情 |
| `views/ConcernDetailView.vue` | 困扰编辑/删除、AI 分析与重试、`.concern-next-step` 计划入口 |
| `views/ConcernPlanView.vue` | 计划表单（摘要默认不勾选）、草稿生成、单项修改/删除、采用与已采用状态 |
| `views/ReportsView.vue` | `DateNavigator`（label “报告基准日期”）与受控 `ReportPanel`，周期/基准日期由 URL 管理 |
| `components/DateNavigator.vue` | 共享日期导航（本轮重写） |
| `components/MealCard.vue` | 单餐卡片，新增可选 `footer` 插槽（当前首页改为外层固定页脚，不再使用插槽） |
| `components/MealList.vue` | 当天餐次列表，复用 `MealCard`，支持可选 `emptyHint` |
| `components/ActivityList.vue` | 当天运动记录列表（本轮重写），新增 `create` 事件 |
| `components/ActivityForm.vue` | 记运动表单，新增 `compact` 供抽屉使用 |
| `components/NavIcon.vue` | 侧边栏/底部导航的五个内联 SVG 图标 |
| `components/ReportPanel.vue`、`PhotoMeal.vue`、`MealForm.vue` | 沿用原有交互与文案 |

原 `components/ConcernList.vue` 与 `components/ConcernDetail.vue` 已删除，逻辑迁入对应 views。

## 5. 本轮 UI 打磨

### 5.1 日期导航栏（`components/DateNavigator.vue` + `style.css`）

结构：

- 左侧 `.date-main`：绿色渐变日历徽标 `.date-badge`（内含日历图形）、`.date-caption`（`label` 属性，默认“选择日期”，报告页为“报告基准日期”）、大号 `.date-label` 与相对日期胶囊 `.date-label em`（今天为 `.is-today` 实心绿，昨天/明天为浅绿胶囊）。
- 右侧 `.date-controls`：
  - `.date-nav` 分段步进按钮（前一天/后一天），使用 SVG 箭头，`aria-label` 仍为“前一天”/“后一天”；
  - `.date-picker` 带边框胶囊，内部包裹原生 `.date-input`；焦点由 `.date-picker:focus-within` 呈现，`.date-picker .date-input:focus-visible { outline: none }`；
  - `.today-btn` 圆角按钮“回到今天”，已是今天时 `disabled` 并呈柔和态。
- 保留 `.date-card`、`.date-arrow`、`.date-input`、`.date-label`、`.today-btn` 选择器与既有交互。

响应式：

- `<=720px`：`.date-card` 换行，`.date-controls` 占满一整行且 `.date-picker` 弹性伸展；
- `<=640px` 与 `<=380px`：进一步收紧间距与控件尺寸，360px 下三个控件仍在同一行且全部位于卡片内。

实测（Playwright 临时脚本，1280 / 900 / 390 / 360 宽度）：单行或两行排布整齐、无横向溢出；点击“后一天/前一天”更新 URL 查询参数与输入值；输入 `2026-12-25` 触发 `?date=` 更新；点击“回到今天”后 `.date-label em` 带 `.is-today`、`.today-btn` 为 disabled；报告页 label 为“报告基准日期”并联动 `?anchor=`；console 无输出。

### 5.2 首页底部两列对齐与快捷入口（`views/HomeView.vue`、`components/MealCard.vue`、`style.css`）

- `.home-grid { align-items: stretch }`；`.home-recent` 与 `.home-quick` 均为纵向 flex；`.home-recent > .card` 与 `.home-quick > .quick-grid` 设 `flex: 1 1 auto`，两列底边落在同一水平线。
- 左列空态：虚线卡片 + 圆形渐变徽章 + 居中提示。
- 左列有记录（第五版当时）：`MealCard.vue` 新增 `<slot name="footer" />`，`HomeView` 传入 `.home-recent-foot`（`margin-top: auto`），显示“今日共 N 餐 · M 条明细”与“仅显示最近一餐，完整记录在「饮食」页”。后续「今日餐饮」迭代已移除“最近一餐”单卡：`.home-recent.today-meals` 内改为 `.card.today-meals-card` + `.today-meals-scroll` 滚动列表（标题「今日餐饮」，全部今日餐食按 `eatenAt` 升序；`.today-meals-scroll .meal-card` 去掉外框与阴影、保留左侧餐次色条和虚线分隔），`.home-recent-foot` 固定在滚动区外，文案为“今日共 N 餐 · M 条明细”与“按用餐时间从早到晚 · 可上下滚动查看”；`.home-recent .meal-items { margin-bottom: 8px }`、`.home-recent .meal-foot { margin-top: 8px }`，桌面滚动区 `max-height: 280px`、`<=640px` 为 `300px`。详见 README“首页「今日餐饮」滚动列表（第八版后迭代）”。
- 右列 `.quick-grid { grid-auto-rows: minmax(104px, 1fr) }`，六张 `.quick-card` 行高统一（约 114px/卡），修饰类 `quick-card--photo / move / meals / activity / report / primary` 统一 36px `.quick-icon` 柔和底色与各自色调；`::after` 在右上角显示“→”悬停提示，悬停上浮并加深阴影；`--primary`（记一餐）为深绿渐变主按钮。
- 快捷入口仍包含“记一餐”“拍照记餐”“报告”等精确文案。

实测（第五版当时）：1440 / 1280 宽度下空态与有记录态 `.home-recent > .card` 与 `.home-quick > .quick-grid` 底边坐标一致（1280 有记录时均为 748px）；有记录时 `.home-recent-foot` 文案正确；1024 / 900 / 390 无横向溢出、无 console 输出。后续“今日餐饮”迭代实测（1440 / 1280 / 1024 / 390）：有记录时 `.today-meals-card` 与 `.quick-grid` 底边一致（749.39px / 733.8px），滚动区桌面 280px/手机 300px、`scrollHeight > clientHeight`，滚到底页脚位置不变，手机触摸上下滑动可滚动，无横向溢出与 console 输出（详见 README“最近一次实际执行结果”）。

### 5.3 困扰页双栏对齐与空态（`views/ConcernsView.vue` + `style.css`）

- `.concerns-layout { align-items: stretch }`；`.concern-create-card` 与 `.concern-index` 均为纵向 flex。
- 左侧表单卡：`form` 纵向 flex，`.form-actions { margin-top: auto }` 固定在卡片底部，与右侧底边对齐。
- 右侧列表卡：`.concern-cards { margin: 14px 0 }`；空态/加载/错误区域 `.concern-list-state` 设 `flex: 1 1 auto; align-content: center; justify-items: center`，置于虚线圆角框（`#cbdcd0`）内并叠加顶部径向淡绿渐变；空态带 64px 圆形 emoji 徽章（🗒️）、`.empty-title`（深色 17px）与 `.muted`（最大 400px）说明；错误态 `.concern-list-error` 使用浅红边/底。
- 有困扰时底部新增 `.concern-index-foot`（`margin-top: auto` + 虚线顶边），显示“共 N 条困扰 / 内容只属于当前匿名会话，分析与计划仅供参考”。

实测（1440 / 1280 / 1024）：

| 场景 | 1440 | 1280 | 1024 |
|---|---|---|---|
| 0 / 1 条困扰，两卡顶/底边 | `168-580` | `168-580` | `168-599` |
| 3 条困扰，两卡顶/底边 | `168-692` | `168-692` | `168-776` |

`<1024px` 单栏堆叠正常；360–1440 全部无横向溢出。空态与有困扰态切换时 `.concern-next-step`（详情页）、`.analysis-result`、`.plan-card`、`.status-pill`、`.adopted-note` 等第四版选择器不变。

### 5.4 运动页双栏看板（`views/ActivitiesView.vue`、`components/ActivityList.vue` + `style.css`）

`ActivitiesView.vue`：

- 新增 `.activities-board` 包裹 `.activity-summary` 与 `ActivityList`；`>=1024px` 两列 `minmax(280px, 0.62fr) minmax(0, 1.38fr)`、`gap: 22px`、`align-items: stretch`；删除旧的 `@media (min-width: 900px) .activity-summary { max-width: 360px }`。
- 左概览卡 `.stat-card--activity`：径向渐变底、圆角 18px、`padding: 20px 20px 18px`、`height: 100%`、装饰 `::after` 光斑；`.stat-label` 绿色、`.stat-value` 44px `#1c4b39`、`.stat-unit` 15px、`.stat-icon--activity` 46px 白底、`.stat-footer strong` 白底胶囊。
- 新增 computed `breakdown`：按 `activityName` 聚合当天运动的分钟数，占比为 `Math.max(1, Math.round(minutes / total * 100))`，按分钟降序；仅由当天真实记录计算，不估算热量。
- `breakdown.length > 1` 时显示 `.activity-breakdown`：caption“各项目时长占比”，每行名称、`X 分钟 · Y%` 与进度条 `.breakdown-track` / `.breakdown-fill`，`margin-top: auto` 贴底。
- 空态时概览卡底部显示 `.activity-summary-empty` 虚线提示“记录运动后，这里会展示各项目时长占比。”，并在 `@media (max-width: 1023px)` 下 `display: none`（单栏时由右栏空态承担提示）。

`ActivityList.vue`：

- 新增 `create` emit（空态 CTA 触发 `ActivitiesView` 的 `openForm`）。
- `.activity-section` 纵向 flex；`.section-head` 计数为淡青胶囊“N 次”。
- 新记录卡结构 `.activity-head > .activity-leading (.activity-mark 图标徽章 40px + .activity-copy (.meal-title + .activity-meta)) + .activity-duration`；卡片左侧 `::before` 渐变条、悬停上浮；`.activity-meta span + span::before` 为“·”分隔。
- `.activity-list { flex: 1 1 auto; grid-auto-rows: 1fr }` 撑满列高，使最后一张卡底边与左侧概览卡齐平；保留 `article.activity-card`、`.activity-duration` 文本（如 `30 分钟`）与“消耗未知”精确文本。
- 空态 `.card.empty-state.activity-empty`：虚线边框 + 顶部淡青径向渐变 + 62px 圆形 🏃 徽章 + 标题 + 说明“从一次散步、骑行或拉伸开始，只记时长也可以。” + `.ghost.small.activity-empty-cta` 按钮“记下第一次运动”。
- 错误卡 `.activity-error`；空/错/骨架状态 `flex: 1 1 auto; align-content: center`。
- `<=640px`：卡片 `padding: 14px 13px 14px 18px`、`.activity-mark` 36px、`.activity-duration` 胶囊缩小。

实测（1440，空态与 1 / 2 / 4 条运动；1280 / 1024 同样底边对齐）：

| 场景 | `.stat-card--activity` / `.activity-section` / `.activity-list`（或 `.activity-empty`）顶/底边 |
|---|---|
| 空态 | `220-505` |
| 1 条运动 | `220-371` |
| 2 条运动 | `220-494` |
| 4 条运动 | `220-629` |

交互与溢出：空态 CTA“记下第一次运动”打开抽屉、Esc 可关闭；保存 30 分钟快走后概览为 `30 分钟 / 1 次运动`，列表卡 `.activity-duration` 为 `30 分钟` 且含“消耗未知”；360–1440 无横向溢出、console 无输出。

## 6. 最近一次实际执行结果（2026-12-20）

| 项目 | 命令 | 结果 |
|---|---|---|
| 前端构建 | `cd frontend && npm run build`（`vue-tsc -b && vite build`） | 通过（退出码 0，约 0.47s）；`dist/index.html` 0.64 kB、`dist/assets/index-DAvzmrf_.css` 46.70 kB（gzip 9.37 kB）、`dist/assets/index-0zWPPkje.js` 186.90 kB（gzip 63.73 kB） |
| 前端 E2E | `cd frontend && npm run test:e2e` | **6 个文件、8 条用例全部通过（8/8，约 4.6s）** |
| 后端类型检查 | `cd backend && npx tsc --noEmit` | 上一轮实测退出码 0；本轮仅改前端，后端未改动、未重跑 |
| 后端 API 测试 | `cd backend && npm run test:api` | 上一轮实测 5 个文件、40 条全部通过（约 6.27s）；本轮未改后端、未重跑 |
| 测试环境 | `GET /api/health` | `{"status":"ok","database":"up","agents":{"vision":"fake-vision-v1","report":"fake-report-v1","text":"fake-text-v1"}}`；前端 `:5174` 本轮重启加载最新视图与样式，直访 `/meals?date=2026-12-18`、`/concerns`、`/activities` 等 history 路径正常（Vite SPA fallback） |

E2E 分项（`frontend/e2e/`，均使用真实 PostgreSQL `diet_test` + Express `:3001` + Vite `:5174` + Playwright Chromium，仅模型调用为 Fake）：

| 测试文件 | 结果 | 覆盖要点 |
|---|---|---|
| `meal.spec.ts` | 通过（约 1.3s） | 第一版手动记餐回归：从 `/meals/new` 进入，保存后回到 `/meals?date=...` 并出现餐食卡片 |
| `meal-persistence.spec.ts` | 通过（约 1.6s） | 首页快捷入口“记一餐” → 保存（201）→ 返回当天列表显示 `120 克` → 刷新仍可见；回首页验证今日餐饮滚动列表、未知热量/蛋白质显示“—”及未知提示 |
| `today-meals.spec.ts`（后续首页迭代新增） | 通过 | mock 乱序 4 餐：`.today-meals-scroll` 内按 `eatenAt` 升序（07:30 早餐 → 12:10 午餐 → 15:00 加餐 → 18:40 晚餐）、标题「今日餐饮」、页脚固定在滚动区外、滚动容器 `scrollHeight > clientHeight` 且滚到底最后一条完整可见、键盘 Home/End 可滚动 |
| `navigation.spec.ts`（3 条） | 通过（约 1.6s / 0.75s / 0.77s） | ① `/meals?date=2026-12-18` 直达 →“+ 记一餐”默认该日期 → 保存回该日列表 →“后一天”写入 `date=2026-12-19` → 后退/刷新/前进保留上下文；② `/reports?period=month&anchor=2026-12-18` 切换本周、后一天、后退与刷新，URL、`.report-tab.active` 与日期输入一致，直访 `/reports` 默认本周 + 今天；③ 390×844 隐藏侧边栏、显示底部五项导航，逐项切换校验唯一 `.active` 与 `aria-current="page"`，刷新保持，进入 `/meals/new` 时“饮食”仍选中 |
| `photo-meal.spec.ts` | 通过（约 1.8s） | 首页“拍照记餐” → `/meals/new?date=...&mode=photo` → 上传识别（两条候选）→ 米饭改 120 克 → 保存（201）→ 返回所选日期列表并刷新仍可见；`mode=photo` 刷新后仍停留在拍照标签 |
| `concern-plan.spec.ts` | 通过（约 2.2s） | `/concerns` 新建 → `/concerns/<id>` 分析 → `.concern-next-step`“制定一周计划” → `/concerns/<id>/plan` 填条件（摘要默认未勾选）→ 生成草稿（3 项）→ 修改第二项 → 采用 → 刷新后唯一 `.status-pill` 为“已采用” → 返回详情确认分析仍在、入口变为“查看一周计划” |
| `activity.spec.ts` | 通过（约 2.3s） | 首页无表单/报告 → 快捷入口“报告”到 `/reports?period=week&anchor=...` 断言空时段提示 → 侧栏“运动记录” →“+ 记运动”打开抽屉，记快走 30 分钟保存（201）→ 抽屉关闭、概览 30 分钟 / 1 次运动、列表“快走 / 30 分钟 / 消耗未知” → 报告显示 1 次 / 30 分钟 / 暂无饮食记录 → 刷新报告仍在 → 回运动页与直访 `/activities?date=...` 仍可见 |

布局与交互巡检（Playwright 临时脚本，全部放在 `C:\Users\yan'xin'yue\AppData\Local\Temp\opencode\`，**未入库**）：

- 全站：1440 / 1280 / 1024 / 900 / 899 / 390 / 360 宽度遍历 9 个页面，`>=900px` 显示侧边栏且隐藏底部导航、`<900px` 相反；所有页面无横向溢出、无 console error/warning、无 pageerror 或失败请求；抽屉打开时焦点落在首个字段、Esc 可关闭。
- 日期导航栏、首页底部、困扰页、运动页的量测数据见 5.1–5.4。

## 7. 兼容性与部署边界

### 7.1 保留的测试选择器与文案

旧 E2E 与新增 E2E 依赖以下选择器/文案，本轮打磨未改名、未改精确文案：

- 布局：`.sidebar`、`.bottom-nav`、`.active`、`aria-current="page"`；
- 日期导航：`.date-card`、`.date-arrow`（`aria-label` 为“前一天/后一天”）、`.date-input`、`.date-label`、`.today-btn`；
- 首页：`.stat-card--activity .stat-value`、`.home-page .stats-grid`、`.home-recent`（首页迭代后追加 `.today-meals`，并新增 `#today-meals-title`、`.today-meals-card`、`.today-meals-scroll`、`.home-recent-foot-count`/`.home-recent-foot-note`）、`.unknown-note`、`.quick-card`（含“记一餐”“拍照记餐”“报告”）；
- 运动：`article.activity-card`、`.activity-duration`（文本 `30 分钟`）、“消耗未知”精确文本；
- 困扰与计划：`.concern-next-step`、`.analysis-result`、`.plan-card`、`.plan-item`、`.status-pill`、`.adopted-note`，以及第四版表单标签与按钮文案（“困扰标题”“添加困扰”“分析困扰”“制定一周计划”“采用计划”“已采用”等）。

### 7.2 history 路由与静态托管

- 开发/测试环境：Vite 对非静态资源路径默认回退到 `index.html`，`npm run dev:test`（`:5174`）直访 `/meals?date=...`、`/concerns`、`/activities`、`/concerns/:id/plan` 均返回 200。
- 生产环境：静态托管需配置“非静态资源请求回退到 `index.html`”，并继续把 `/api` 转发到 Express；否则刷新或直达 `/meals/new`、`/concerns/:id/plan` 等子路径会 404。
- 旧的 `#/concerns`、`#/concerns/<uuid>` 深链不再作为路由入口；若浏览器仍带旧 hash 访问，路径部分为 `/`，会落在首页（可按需重新进入“我的困扰”）。这是第五版有意迁移，不保留旧的 hash 解析。

### 7.3 响应式断点小结

| 断点 | 变化 |
|---|---|
| `>=1024px` | 运动页双栏看板、困扰页双栏（`.concerns-layout` 在更窄处单栏）、首页两列底部对齐 |
| `>=900px` | 桌面左侧边栏；隐藏移动顶栏与底部导航 |
| `<900px` | 隐藏侧边栏；显示移动顶栏与底部五项导航；困扰页单栏堆叠 |
| `<=720px` | 日期导航 `.date-card` 换行，`.date-controls` 占满一行且 `.date-picker` 伸展 |
| `<1024px` | 运动页单栏堆叠，概览卡占满整行并隐藏其内部 `.activity-summary-empty` |
| `<=640px` | 日期导航收紧；运动记录卡 padding、图标徽章与时长胶囊缩小 |
| `<=380px` | 日期导航进一步紧凑，360px 下三个控件仍在同一行 |

## 8. 失败与修复记录

本轮最终构建与 E2E **没有失败用例**；打磨过程中处理并验证的事项：

1. **Vite 开发服务器返回旧模块/旧 CSS**：快速连续编辑后，`:5174` 的模块图一度残留旧版本——请求 `http://localhost:5174/src/views/ActivitiesView.vue` 得到的转译结果缺少 `activities-board`，同时 `/src/style.css` 中同时存在已删除与新增的规则，导致截图与新源码不一致。停止并重新运行 `npm run dev:test` 后恢复。排查方式：分别请求上述两个地址确认转译/样式内容包含最新标记；后续改代码后若截图与源码不符先重启前端。
2. **E2E 前端需重启加载 `vue-router` 新依赖**：加入 `vue-router` 后旧的 Vite 进程无法直接识别新依赖，重启 `:5174` 后 navigation 用例通过。测试后端 `:3001` 未改动。
3. **报告页与详情/计划页拆分后的回归**：`concern-plan.spec.ts` 改为从 `/concerns` 新建后经详情页 `.concern-next-step` 进入 `/concerns/:id/plan`，刷新后断言计划页仍为同一路径与唯一 `.status-pill`；`meal.spec.ts` 改为从 `/meals/new` 进入并断言保存后回到 `/meals?date=...`。保留原有类名/文案后 6 个文件 8 条全部通过。
4. **首页/困扰页/运动页等高对齐**：不固定像素高度，而是用拉伸（`align-items: stretch`）+ 纵向 flex + 列表区 `flex: 1 1 auto` / `grid-auto-rows: 1fr` + 底部元素 `margin-top: auto`，使两列在空态、不同记录条数与不同宽度下都自然齐平；实测数值见第 5 节。
5. **窄屏控件换行**：日期导航在 `<=720px` 让 `.date-controls` 独立占满一行；运动概览卡在 `<1024px` 隐藏内部 `.activity-summary-empty` 避免与右栏空态重复提示。

## 9. 已知边界与后续事项

- 真实视觉/报告/文字模型适配器尚未实现（`VISION_PROVIDER`、`REPORT_PROVIDER`、`TEXT_PROVIDER` 目前只支持 `fake`），真实模型联调未执行。
- 报告页只提供“本周/本月”切换；`year` 周期接口已支持并有 API 测试，但页面暂无“本年”按钮与历史报告列表。
- 困扰列表暂无分页、搜索或状态筛选；详情/计划页只展示最新一条分析与最新创建的一份计划，不支持取消采用、删除整份计划或编辑/删除分析结果。
- 生产静态托管必须配置 history fallback；若部署在子路径下需同步设置 Vite `base` 与托管前缀。
- 第五版未改后端与数据库，无需新增迁移；CI 仍为第一版配置，第二至五版测试需按 README 启动测试库与 Fake 后端后手动运行。
