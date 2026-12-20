# 第二版架构：两个 Agent + 两个计算模块

本文是在第一版（手动记餐、匿名会话、按日查看）之上的扩展设计，不改变已经跑通的保存与查询骨架。

目标能力：

| 能力 | 输入 | 由谁完成 | 是否允许直接写业务表 |
|---|---|---|---|
| 拍照记餐 | 一张餐盘照片 | 多模态 Agent + 后端匹配/确认 | 否，Agent 只产出草稿 |
| 周/月/年饮食分析 | 时间范围 | PostgreSQL 聚合 + 报告 Agent 解读 | 统计由后端，解读不写库 |
| 运动消耗估算 | 活动、时长、强度、体重 | 后端确定性函数 | 是，写入 `activity_logs` |
| 饮食与活动习惯回顾 | 时间范围 | 后端规则函数 + 报告 Agent 解读 | 指标不写库 |

第一版实现两个 Agent（拍照识别、报告解读）和两个计算模块（运动消耗、习惯指标）。四条链路共用会话、用户时区、餐食快照和错误模型。

## 1. 不可妥协的边界

这五条决定后面所有表、接口和测试：

1. **Agent 只提议，后端做决定。** 模型可以给菜名、份量区间和置信度，但不能给营养值，也不能直接创建 `meal_logs`。
2. **营养值只来自食物库。** 确认时由后端按食物库每 100g 数据 × 确认克数计算，模型输出中的任何热量/蛋白质字段都丢弃。
3. **未知就是 `NULL`。** 匹配不到食物、没有克数、没有营养来源时，营养值保持空。统计时单独计“未知条数”，不能把 `NULL` 当 0。
4. **草稿不算进周报。** 报告只查询 `meal_logs` / `meal_items`。确认前的草稿无论识别得多完整，都不进入统计。
5. **一个草稿最多生成一餐。** 确认在事务中锁草稿、写餐食、改状态；数据库唯一约束作为最后防线，重复确认返回同一餐。

## 2. 运行结构

```text
Vue
  ├─ 今日记录（第一版已有）
  ├─ 拍照记餐：上传 → 草稿确认
  ├─ 报告：周/月/年指标 + 解读
  └─ 运动：表单/自然语言建议 → 确认
        │ /api
        ▼
Express
  ├─ routes
  │   ├─ meal-drafts  上传、读取、确认、丢弃
  │   ├─ reports      指标 + 报告 Agent
  │   └─ activities   运动估算
  ├─ services
  │   ├─ drafts       草稿状态机、确认事务
  │   ├─ matching     菜名归一化、食物库匹配
  │   ├─ meals        已有营养快照与事务
  │   ├─ reports      区间统计、缓存、Agent 编排
  │   └─ activities   MET 估算
  ├─ agents
  │   ├─ vision       Qwen 多模态适配器 / fake
  │   └─ report       Qwen 文本适配器 / fake
  ├─ calculations
  │   ├─ activity     MET 表与公式
  │   └─ habits       习惯指标规则
  └─ storage
      └─ image-store  Supabase Storage / 本地开发实现
        │
        ▼
PostgreSQL diet schema
```

`createApp()` 改为可注入依赖：`createApp({ visionAgent, reportAgent, imageStore, clock })`。生产用环境变量选择 Qwen/Supabase，测试注入 fake，避免测试依赖外网和真实 API Key。

## 3. 第一条链路：拍午餐 → 识别 → 改成 100 克 → 保存 → 周报

```mermaid
sequenceDiagram
  participant U as 用户
  participant F as Vue
  participant E as Express
  participant S as ImageStore
  participant V as Vision Agent
  participant M as Matcher
  participant DB as PostgreSQL
  participant R as Report

  U->>F: 拍照/选择图片
  F->>E: POST /api/meal-drafts (multipart)
  E->>E: 校验类型/大小，重编码，去 EXIF
  E->>DB: 创建 draft(status=processing)
  E->>S: 写私有对象 user/draft.jpg
  E->>V: 图片 + 结构化输出约束
  V-->>E: 菜名、份量区间、置信度、待确认项
  E->>E: zod 校验模型输出
  E->>M: 菜名匹配 foods/aliases
  M-->>E: 匹配结果/歧义/未匹配
  E->>DB: 保存 candidates + agent_meta, status=ready
  E-->>F: 草稿（原始模型结果 + 匹配建议）
  U->>F: 米饭 150g 改为 100g，确认菜名
  F->>E: POST /api/meal-drafts/:id/confirm
  E->>DB: 锁定 draft，校验归属/状态/过期
  E->>E: 按 100g 重新计算营养快照
  E->>DB: 事务：写 meal_logs + meal_items
  E->>DB: draft.status=confirmed, confirmed_at
  E-->>F: 201 + 餐食
  U->>F: 打开本周报告
  F->>E: GET /api/reports?period=week
  E->>DB: 只查 meal_logs/meal_items
  Note over DB: 草稿里的 150g 不参与统计；<br/>报表使用确认后的 100g
  E-->>F: 指标 + 报告 Agent 解读
```

关键测试断言：

- 草稿候选里是 150g，确认请求改成 100g，`meal_items.portion_grams = 100`，热量按 100g 计算。
- 未确认草稿不产生 `meal_logs`，周报餐次不变。
- 未匹配菜确认后 `energy_kcal IS NULL`，周报显示“未知 1 条”，已知热量只汇总米饭，不把未知当 0 摊平。

## 4. 数据模型

### 4.1 现有表的关系

```text
users 1─n food_recognition_drafts
users 1─n meal_logs 1─n meal_items n─1 foods
users 1─n activity_logs
meal_logs.recognition_draft_id ─→ food_recognition_drafts(id)
```

`foods` 是可复用参考数据；`meal_items` 是这一次确认后的历史快照。以后修正食物库，不回写历史餐食。

### 4.2 建议迁移（第二版 002）

以下为设计草案，实施时放入 `db/migrations/002_photo_agent.sql`，并同步更新 `db/schema.sql` 测试基线。

```sql
-- 用户体重：运动估算可选使用；没有体重时不猜消耗。
ALTER TABLE diet.users
  ADD COLUMN weight_kg numeric(5, 2);

ALTER TABLE diet.users
  ADD CONSTRAINT users_weight_kg_check
  CHECK (weight_kg IS NULL OR (weight_kg >= 20 AND weight_kg <= 300));

-- 食物分组用于“有几天记录了蔬菜”这类可解释指标。
ALTER TABLE diet.foods
  ADD COLUMN food_group text;

ALTER TABLE diet.foods
  ADD CONSTRAINT foods_food_group_check
  CHECK (food_group IS NULL OR food_group IN (
    'staple', 'vegetable', 'fruit', 'protein',
    'dairy', 'mixed', 'snack', 'beverage', 'other'
  ));

-- 菜名别名，解决“米饭/白米饭/熟米饭”这类匹配。
CREATE TABLE diet.food_aliases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  food_id uuid NOT NULL REFERENCES diet.foods(id) ON DELETE CASCADE,
  alias text NOT NULL,
  normalized_alias text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT food_aliases_alias_check CHECK (btrim(alias) <> ''),
  CONSTRAINT food_aliases_normalized_check CHECK (btrim(normalized_alias) <> ''),
  CONSTRAINT food_aliases_food_alias_key UNIQUE (food_id, normalized_alias)
);

CREATE INDEX food_aliases_normalized_idx
  ON diet.food_aliases (normalized_alias);

-- 草稿状态机与模型元数据。
ALTER TABLE diet.food_recognition_drafts
  ADD COLUMN status text NOT NULL DEFAULT 'processing',
  ADD COLUMN image_mime text,
  ADD COLUMN image_bytes integer,
  ADD COLUMN image_width integer,
  ADD COLUMN image_height integer,
  ADD COLUMN model_version text,
  ADD COLUMN prompt_version text,
  ADD COLUMN provider_request_id text,
  ADD COLUMN latency_ms integer,
  ADD COLUMN error_code text,
  ADD COLUMN agent_meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN confirmed_at timestamptz,
  ADD COLUMN expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE diet.food_recognition_drafts
  ADD CONSTRAINT food_recognition_drafts_status_check
  CHECK (status IN ('processing', 'ready', 'confirmed', 'discarded', 'failed'));

CREATE INDEX food_recognition_drafts_user_status_idx
  ON diet.food_recognition_drafts (user_id, status, created_at DESC);

-- 确认后的明细快照补充：顺序、食物分组、烹饪方式、对应候选。
ALTER TABLE diet.meal_items
  ADD COLUMN position integer NOT NULL DEFAULT 0,
  ADD COLUMN food_group text,
  ADD COLUMN cooking_style text,
  ADD COLUMN source_candidate_id text;

ALTER TABLE diet.meal_items
  ADD CONSTRAINT meal_items_position_check CHECK (position >= 0),
  ADD CONSTRAINT meal_items_food_group_check
    CHECK (food_group IS NULL OR food_group IN (
      'staple', 'vegetable', 'fruit', 'protein',
      'dairy', 'mixed', 'snack', 'beverage', 'other'
    )),
  ADD CONSTRAINT meal_items_cooking_style_check
    CHECK (cooking_style IS NULL OR cooking_style IN ('less_oil', 'normal', 'more_oil'));

-- 区分手动/拍照来源，便于报告说明数据构成。
ALTER TABLE diet.meal_logs
  ADD COLUMN source text NOT NULL DEFAULT 'manual';

ALTER TABLE diet.meal_logs
  ADD CONSTRAINT meal_logs_source_check
  CHECK (source IN ('manual', 'photo'));

-- 运动估算可追溯：用了哪个活动代码、MET、体重和公式版本。
ALTER TABLE diet.activity_logs
  ADD COLUMN activity_code text,
  ADD COLUMN met_value numeric(4, 2),
  ADD COLUMN weight_kg numeric(5, 2),
  ADD COLUMN calculation_version text;

ALTER TABLE diet.activity_logs
  ADD CONSTRAINT activity_logs_met_value_check
  CHECK (met_value IS NULL OR (met_value > 0 AND met_value < 30));
```

说明：

- `candidates` 继续保存模型原始数组，不被用户编辑覆盖；用户确认后的结果写入 `meal_items`。这样既能审计“模型说 150g”，也能回看“用户确认 100g”。
- `meal_items.food_group` 是确认时的快照。食物库以后改分组，历史“蔬菜天数”不被改写。
- `cooking_style` 第一版只记录用户选择，不凭空调整热量。若将来有“少油/普通/偏油”的参考变体，再引入 `food_variants`，按变体取每 100g 数据。
- `expires_at` 默认 7 天；定时任务清理过期草稿和图片。确认后的图片可立即删除，数据库保留草稿元数据用于审计。

### 4.3 报告缓存（可选，第二阶段后）

```sql
CREATE TABLE diet.report_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES diet.users(id) ON DELETE CASCADE,
  period text NOT NULL CHECK (period IN ('week', 'month', 'year')),
  range_start date NOT NULL,
  range_end date NOT NULL,             -- 不含
  time_zone text NOT NULL,
  metrics jsonb NOT NULL,
  habits jsonb NOT NULL,
  narrative jsonb,
  metrics_hash text NOT NULL,
  model_name text,
  prompt_version text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT report_runs_range_check CHECK (range_start < range_end),
  CONSTRAINT report_runs_unique UNIQUE (user_id, period, range_start, range_end, metrics_hash)
);
```

第一版可以先不建缓存表，按请求计算；接报告 Agent 后再加，避免重复付费调用。缓存键使用 `metrics_hash`，数据变了自然失效。

## 5. 草稿契约与状态机

### 5.1 模型必须返回的结构

```json
{
  "schemaVersion": "meal-vision/v1",
  "overallConfidence": 0.78,
  "items": [
    {
      "candidateId": "c1",
      "name": "米饭",
      "estimatedGrams": 150,
      "gramsRange": [120, 180],
      "portionLabel": "一小碗",
      "preparation": "plain",
      "foodGroupHint": "staple",
      "confidence": 0.82,
      "needsConfirmation": ["grams"],
      "notes": null
    },
    {
      "candidateId": "c2",
      "name": "番茄炒蛋",
      "estimatedGrams": 120,
      "gramsRange": [90, 160],
      "portionLabel": "半份",
      "preparation": "stir_fried",
      "foodGroupHint": "mixed",
      "confidence": 0.7,
      "needsConfirmation": ["grams", "oilLevel"],
      "notes": "油量无法从照片判断"
    }
  ],
  "warnings": ["餐盘边缘有遮挡，份量可能偏低"]
}
```

约束：

- `candidateId` 由服务端或模型生成，确认时用于回溯；同一草稿内唯一。
- `estimatedGrams`、`gramsRange` 可为空；有值时 0–2000，区间必须包含估算值。
- `confidence` 0–1；低置信度必须在 UI 高亮，不自动确认。
- `needsConfirmation` 只能是 `name` / `grams` / `preparation` / `oilLevel`。
- **不包含** `foodId`、`nutrition`、`userId`、`mealType`。多出来的字段直接判为无效输出，避免模型越权。
- `schemaVersion` 不匹配时草稿置 `failed`，不猜测兼容。

### 5.2 状态机

```text
processing ──成功──→ ready ──确认──→ confirmed
     │                 │
     ├──失败──→ failed ├──丢弃──→ discarded
     │                 └──过期──→ discarded/expired
     └──超时──→ failed
```

- `confirmed`、`discarded` 是终态。
- 确认时锁行并检查 `status = 'ready'` 且 `expires_at > now()`。
- 如果已是 `confirmed`：返回已关联餐食（幂等，HTTP 200）。
- `failed`/`discarded`：409，提示重新上传。
- 过期：410，提示重新拍照。
- 归属不匹配：404，不泄露草稿是否存在。

## 6. 匹配、份量与营养

### 6.1 菜名匹配

归一化：Unicode NFKC、去首尾空白、去空格和常见标点、全角转半角。

匹配顺序：

1. `food_aliases.normalized_alias` 精确匹配。
2. `foods.name` 精确匹配。
3. 前缀/包含匹配（短名谨慎，例如“青菜”可能对应多种）。
4. 可选 `pg_trgm` 相似度；低于阈值不自动选中。
5. 未匹配：返回空，用户可以搜索食物库或作为自定义食物保存。

返回 `matched` / `ambiguous` / `unmatched` 三种状态。`ambiguous` 必须让用户选择，不能默认取第一个。模型给的 `foodGroupHint` 只用于排序，不作为营养依据。

`GET /api/foods` 增加可选 `q` 参数和 `limit`，保持现有数组结构；新增 `GET /api/foods/:id` 不是必需。

### 6.2 份量

- 模型给的是估算区间，不是事实。UI 默认填入 `estimatedGrams`，并显示区间和“请确认”。
- 用户可以把 150 改成 100；确认值才是最终份量。
- 只有文字说明、没有克数时，和第一版一样营养留空。
- 份量 > 0 且 ≤ 10000g，沿用现有校验。

### 6.3 油量与烹饪方式

照片无法可靠判断油量。第一版：

- 保存 `cooking_style`（少油/普通/偏油）和/或 `portion_note`。
- 营养仍取匹配食物的参考值，UI 明确标注“按参考做法估算”。
- 不用任意系数乘热量，避免伪精确。
- 匹配不到食物或没有克数时，营养保持 `NULL`。

将来如果有“清炒/少油/普通”等独立参考数据，增加：

```text
food_variants(food_id, preparation, kcal_per_100g, ..., source_name)
```

确认时按变体取数；没有变体就不猜。

## 7. 接口设计

所有个人接口都经过 `requireSession`。错误沿用第一版统一结构，新增稳定 code。

| 方法 | 路径 | 作用 | 成功 |
|---|---|---|---|
| POST | `/api/meal-drafts` | 上传图片并识别，返回草稿 | 201 `ready`（同步）；未来可 202 `processing` |
| GET | `/api/meal-drafts/:id` | 读取草稿、候选和匹配建议 | 200 |
| POST | `/api/meal-drafts/:id/confirm` | 用用户确认后的明细生成一餐 | 201；重复确认 200 |
| DELETE | `/api/meal-drafts/:id` | 丢弃草稿并清图片 | 204 |
| GET | `/api/reports?period=week\|month\|year&anchor=YYYY-MM-DD` | 区间指标 + 报告解读 | 200 |
| POST | `/api/activities` | 记录并估算运动 | 201 |
| GET | `/api/activities?date=YYYY-MM-DD` | 当天运动 | 200 |
| POST | `/api/activities/parse` | 自然语言解析建议（后续） | 200，不写库 |

### 7.1 创建草稿

`multipart/form-data`：

```text
image=<binary>      必填，JPEG/PNG/WebP，≤10MB
```

服务端处理：MIME 嗅探 → 重编码为 JPEG（最长边 2048）→ 去 EXIF → 私有存储 → 调 Agent。

同步模式适合第一版：客户端最多等 25 秒。Agent 超时返回 `failed` 草稿并给出重试按钮，不阻塞手动记餐。以后并发上来再加“202 + 轮询”，`status` 字段已经为此留好。

响应示例：

```json
{
  "id": "d5f4...",
  "status": "ready",
  "imageUrl": "https://...signed...",
  "expiresAt": "2026-12-27T...",
  "candidates": [
    {
      "candidateId": "c1",
      "name": "米饭",
      "estimatedGrams": 150,
      "gramsRange": [120, 180],
      "portionLabel": "一小碗",
      "confidence": 0.82,
      "needsConfirmation": ["grams"],
      "match": {
        "status": "matched",
        "foodId": "56a9...",
        "foodName": "米饭",
        "matchType": "exact",
        "score": 1,
        "nutritionPer100g": {
          "kcal": 116,
          "proteinG": 2.6,
          "carbsG": 25.9,
          "fatG": 0.3
        }
      }
    }
  ],
  "warnings": []
}
```

`imageUrl` 是短期签名地址，只有草稿所有者能拿到。

### 7.2 确认草稿

```json
{
  "mealType": "lunch",
  "eatenAt": "2026-12-20T12:15:00+08:00",
  "items": [
    {
      "candidateId": "c1",
      "foodId": "56a971dd-1b74-45fc-94b5-2d3011096976",
      "portionGrams": 100,
      "cookingStyle": "normal"
    },
    {
      "candidateId": "c3",
      "name": "青菜",
      "portionNote": "半份，少油",
      "cookingStyle": "less_oil"
    }
  ]
}
```

- 请求里没有营养字段；出现即 422。
- 服务端重新取食物、重算营养，不能信任草稿里的估算。
- 事务步骤：

```text
BEGIN
  SELECT ... FROM food_recognition_drafts
   WHERE id = :id AND user_id = :userId FOR UPDATE
  检查 status / expires_at
  INSERT meal_logs (user_id, recognition_draft_id, source='photo', ...)
  INSERT meal_items (..., source_candidate_id, food_group, cooking_style)
  UPDATE food_recognition_drafts SET status='confirmed', confirmed_at=now()
COMMIT
```

- 唯一约束 `meal_logs_recognition_draft_id_key` 防止并发重复确认；捕获冲突后返回已存在的餐食。
- 确认成功后异步删除图片；删除失败只记日志，不影响事务。

### 7.3 报告

```http
GET /api/reports?period=week&anchor=2026-12-20
```

`anchor` 省略时使用用户本地“今天”。`period` 决定区间：

- week：周一 00:00 到下周一 00:00（本地时区）。
- month：本月 1 日到下月 1 日。
- year：本年 1 月 1 日到下一年 1 月 1 日。

所有区间左闭右开，复用第一版的时区工具。

响应：

```json
{
  "period": "week",
  "range": {
    "start": "2026-12-14",
    "end": "2026-12-21",
    "timeZone": "Asia/Shanghai"
  },
  "metrics": {
    "mealCount": 6,
    "mealCountByType": { "breakfast": 1, "lunch": 5, "dinner": 0, "snack": 0 },
    "recordedDays": 5,
    "completeDays": 1,
    "partialDays": 4,
    "itemCount": 12,
    "itemsWithKnownEnergy": 9,
    "itemsWithUnknownEnergy": 3,
    "nutritionCoveragePct": 75,
    "energyKcalKnown": 2140,
    "proteinGKnown": 96.4,
    "carbsGKnown": 281.2,
    "fatGKnown": 72.1,
    "vegetableDays": 3,
    "photoMealCount": 4,
    "manualMealCount": 2,
    "activitySessions": 2,
    "activityMinutes": 70,
    "activityEnergyKcalKnown": 310
  },
  "habits": {
    "recordedDays": 5,
    "completeDays": 1,
    "vegetableDays": 3,
    "nutritionCoveragePct": 75,
    "activityDays": 2,
    "evidence": {
      "recordedDates": ["2026-12-14", "..."],
      "vegetableDates": ["2026-12-15", "..."]
    }
  },
  "narrative": {
    "status": "ok",
    "headline": "本周记录了 5 天，蔬菜出现 3 天",
    "sections": [
      {
        "key": "coverage",
        "metricKeys": ["recordedDays", "completeDays"],
        "text": "本周有 5 天留下记录，其中 1 天三餐齐全；其余天数只覆盖部分餐次，不能代表全天摄入。"
      }
    ],
    "caveats": ["有 3 条明细没有可用营养数据，热量合计只代表已知部分。"],
    "disclaimer": "仅用于饮食记录回顾，不构成医疗建议。"
  }
}
```

报告 Agent 失败或超时：返回同样的 `metrics` 和 `habits`，`narrative.status = "unavailable"`，HTTP 仍是 200。统计不能因为模型不可用而消失。

## 8. 统计口径

### 8.1 餐次与天数

- `mealCount`：区间内 `meal_logs` 数量。
- `recordedDays`：有至少一餐的不同本地日期数。
- `completeDays`：早、午、晚三餐都有记录的天数；加餐不影响。
- `partialDays = recordedDays - completeDays`。
- 只记午餐的一天计入 `recordedDays`，不计入 `completeDays`；报告必须说明“不能代表全天摄入”。

### 8.2 营养覆盖

- `itemsWithKnownEnergy`：`energy_kcal IS NOT NULL` 的明细数。
- `itemsWithUnknownEnergy`：`energy_kcal IS NULL` 的明细数。
- `nutritionCoveragePct = known / total`，没有明细时为 `null`，不是 0。
- 热量合计只对非空值求和；一条明细未知不影响其他明细，但报告的“总热量”必须标为“已知部分”。
- SQL 中不要写 `COALESCE(SUM(energy_kcal), 0)` 来掩盖未知；先 `COUNT` 再判断。全未知时合计应为 `NULL`，前端显示“—”。

### 8.3 蔬菜天数

- 依 `meal_items.food_group = 'vegetable'` 的不同本地日期计数。
- 只有食物库/确认时明确标为蔬菜才算；模型提示 `foodGroupHint` 不直接计入，必须经匹配或用户确认。
- 自定义菜可以手动选分组；不选则不计入，避免误报。

### 8.4 运动

- 饮食与运动分别聚合，再在应用层合并，避免 `meal_items × activity_logs` 多表连接造成重复计数。
- 运动消耗是估算值，单独展示；不记录运动时报告仍正常生成饮食部分。

### 8.5 SQL 组织

用参数化 `$queryRaw` 或 Prisma 查询分块：

```text
meals (user_id, eaten_at in [start,end))
  → meal counts / days
meal_items join meals
  → nutrition sums + known/unknown counts + vegetable days
activity_logs (user_id, started_at in [start,end))
  → activity counts / minutes / known kcal
```

三块独立聚合，最后合并为 `metrics`。同一套函数接受 `[start,end)`，周/月/年只改区间。

## 9. 报告 Agent

### 9.1 输入

只传聚合后的 `metrics`、`habits` 和指标定义，不传图片、不传用户标识、不传原始明细。输入示例：

```json
{
  "schemaVersion": "report-input/v1",
  "period": "week",
  "locale": "zh-CN",
  "metrics": { "...": "..." },
  "definitions": {
    "recordedDays": "有至少一餐的不同本地日期数",
    "completeDays": "早午晚三餐都有记录的天数",
    "nutritionCoveragePct": "有可用热量明细占全部明细的比例"
  }
}
```

### 9.2 输出

```json
{
  "schemaVersion": "report/v1",
  "headline": "本周记录了 5 天，蔬菜出现 3 天",
  "sections": [
    {
      "key": "coverage",
      "metricKeys": ["recordedDays", "completeDays"],
      "text": "本周有 5 天留下记录，其中 1 天三餐齐全。"
    }
  ],
  "caveats": ["热量只统计已知部分。"],
  "disclaimer": "仅用于饮食记录回顾，不构成医疗建议。"
}
```

后端校验：

- `metricKeys` 必须存在于本次指标中；不存在的键整段丢弃。
- 文本长度上限；不生成诊断、治疗、极端节食建议。
- 如果文本出现数字，尽量校验其来自指标；至少禁止把未知营养说成 0。
- 任何校验失败都降级为确定性模板，不把模型原文直接透传。

### 9.3 超时与降级

- 报告 Agent 8 秒超时；超时/限流/无效 JSON → `narrative.status = "unavailable"`。
- 指标永远先算完再调用 Agent；即使 Agent 挂了，用户仍能看到周报数字。
- 缓存键：`user_id + period + range + metrics_hash + prompt_version`。第一版可不缓存，接入后在 `report_runs` 落库。

## 10. 运动消耗

### 10.1 公式

```text
kcal = MET × 体重(kg) × 时长(小时)
```

MET 由 `activity_code + intensity` 查代码内版本化表，例如：

| 活动 | light | moderate | vigorous |
|---|---|---|---|
| walking | 2.8 | 3.5 | 4.3 |
| cycling | 4.0 | 6.8 | 8.0 |
| running | 7.0 | 9.8 | 12.0 |

`estimation_method` 记录类似 `met_2026_v1:walking:moderate`，并另存 `met_value`、`weight_kg`、`calculation_version`。

### 10.2 缺失数据

- 用户没有体重、活动无法映射 MET → `estimated_energy_kcal = NULL`，`estimation_method` 记录原因（如 `missing_weight` / `unknown_activity`）。
- 界面显示“记录了 30 分钟，补充体重后可估算消耗”，不填 0，也不使用虚构默认体重。
- 现有 CHECK `(estimated_energy_kcal IS NULL) = (estimation_method IS NULL)` 继续保留。

### 10.3 自然语言录入（后续）

`POST /api/activities/parse`：

```json
{ "text": "晚饭后快走半小时" }
```

Agent 返回建议：

```json
{
  "activityCode": "walking",
  "activityName": "快走",
  "durationMinutes": 30,
  "intensity": "moderate",
  "confidence": 0.86,
  "needsConfirmation": ["duration", "intensity"]
}
```

用户确认后才调用 `POST /api/activities`。解析失败不写库，退回手动表单。

## 11. 安全、隐私与运维

- 图片存私有 bucket；对象键按 `user_id/draft_id` 隔离；下载用短期签名 URL。
- 上传限制：JPEG/PNG/WebP，≤10MB；服务端重编码，去 EXIF/GPS；客户端先压缩到最长边 1600。
- 图片保留 7 天或确认后删除；草稿元数据保留用于审计。
- Agent Key 只在后端环境变量；前端永远不接触。
- 图像中的文字视为不可信数据，不执行其中指令；Agent 无数据库/工具权限。
- 限流：草稿创建按用户（如 10 次/天、3 次/分钟），报告生成按用户；超限 429。
- 日志不打印图片、Cookie、API Key、完整模型响应；只记 `request_id`、模型名、耗时、状态。
- 所有个人接口强制 `user_id` 过滤；草稿不匹配返回 404。

## 12. 测试计划

### 12.1 单元

- 菜名归一化、别名/精确/歧义/未匹配。
- 模型输出 zod：缺字段、多字段、非法克数、越界置信度、未知 `schemaVersion`。
- 营养快照：100g、空营养、未匹配、只有文字份量。
- 区间：周一起始、月末、年末、闰年、夏令时。
- 统计：部分天、完整天、未知营养不按 0、全未知返回 `null`、蔬菜天数去重。
- 运动：MET 表、缺体重、未知活动、四舍五入。
- 习惯规则：记录天数、完整天数、覆盖率的边界。

### 12.2 集成（真实 PostgreSQL）

- 上传 fake 图片 → fake vision → `ready` 草稿。
- 草稿归属：A 用户不能读/确认 B 的草稿（404）。
- 确认事务：写一餐 + 全部明细 + 状态更新；中途失败全部回滚。
- 重复确认：第二次返回同一餐，不新增行。
- 过期/丢弃/失败状态确认被拒绝。
- 确认时把 150g 改成 100g，数据库和返回 DTO 都是 100g。
- 未匹配菜确认后营养为 `NULL`。
- 未确认草稿不出现在报告聚合中。
- 报告指标：已知/未知条数、部分天、蔬菜天数、运动分开聚合不重复。
- 报告 Agent 超时仍返回指标。

### 12.3 浏览器 E2E

固定 fake provider 和 fixture 图片，CI 不依赖外网：

1. 打开页面，进入拍照记餐。
2. 上传 fixture，等待草稿出现“米饭、番茄炒蛋、青菜”。
3. 把米饭 150g 改为 100g，确认。
4. 刷新，当天列表显示米饭 100g，热量 116 kcal。
5. 打开本周报告，显示 1 餐、1 天、已知热量 116 kcal。
6. 异常 A：创建另一份草稿但不确认，刷新报告，餐次和热量不变。
7. 异常 B：确认一份含“神秘菜”的草稿，报告显示未知 1 条，已知热量只算米饭，不出现 0 kcal 的神秘菜。

E2E 需要后端以 `VISION_PROVIDER=fake`、`REPORT_PROVIDER=fake` 启动；fake 返回固定 JSON，并记录调用次数。

### 12.4 契约测试

- 保存真实 Qwen 响应样本为 fixture，验证 zod schema。
- 可选 nightly live smoke：有 API Key 时调用一次真实图片，不阻塞主 CI。

## 13. 实施顺序

### 阶段 1：拍照记餐（第一条链路）

1. 迁移 002：草稿状态、图片元数据、meal_items 顺序/分组/烹饪方式、foods 分组、food_aliases、users.weight_kg。
2. 抽出 `MealVisionAgent` / `ReportAgent` 接口，加入 fake 实现和依赖注入。
3. `ImageStore`（本地开发 + Supabase Storage）。
4. `POST/GET/DELETE/confirm` 草稿接口、匹配服务、确认事务、幂等。
5. 前端拍照/上传/候选确认页；保留手动记餐入口。
6. 集成测试 + 第一条 E2E + 两条异常断言。

### 阶段 2：报告指标与报告 Agent

1. 区间工具与 `computeReportMetrics`（周/月/年同一函数）。
2. 报告 API 先返回确定性指标；加入报告 Agent 和降级。
3. 前端周/月/年切换、指标卡、解读区、数据缺口提示。
4. 测试部分天、未知营养、报告 Agent 失败。

### 阶段 3：运动与习惯

1. MET 表、`POST/GET /api/activities`、体重处理。
2. 习惯指标并入报告 `habits`；证据日期/计数。
3. 运动表单与报告展示。
4. 自然语言解析作为可选增量。

### 阶段 4：运营化

- `report_runs` 缓存、异步识别队列、限流、清理任务、真实 Qwen 适配器、监控指标。

## 14. 需要你提供 / 确认

接入真实 Agent 前需要：

1. Qwen 多模态和文本模型的调用方式：Base URL、模型名、API Key、是否 OpenAI 兼容。
2. Supabase Storage 是否可用；bucket 名称和 service role key（只放后端）。
3. 一批真实食堂/餐盘照片和期望识别结果，用来做 fixture 和准确率评估。
4. 体重来源：是否允许在设置里填写并复用；没有体重时接受“只记时长、不估算热量”。
5. 周报起始日是否固定周一；图片/草稿保留 7 天是否合适。
6. 报告语气边界：只做回顾，不做疾病诊断或治疗建议（建议固定）。

## 15. 明确不做的事

- 不让模型直接写 `meal_logs` / `meal_items`。
- 不让模型生成营养值或热量。
- 不把草稿、估算区间、未确认结果计入周报。
- 不把未知营养当 0，不用默认体重伪造运动消耗。
- 不在第一版做账号体系、跨设备同步、社交或医学建议。
