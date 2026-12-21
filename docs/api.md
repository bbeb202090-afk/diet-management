# 接口说明

所有接口位于 `/api`，请求和响应均为 UTF-8 JSON。身份通过 HttpOnly Cookie `diet_session` 传递。

## 会话

### `POST /api/session`

创建匿名会话，或在 Cookie 有效时恢复现有会话。请求体可省略。

```json
{ "timeZone": "Asia/Shanghai" }
```

- `timeZone` 必须是合法 IANA 时区；省略时新用户默认 `Asia/Shanghai`。
- 新会话返回 `201`，已有会话返回 `200`。
- 响应 JSON 不包含令牌；令牌只出现在 `Set-Cookie` 中。
- Cookie 属性：`HttpOnly`、`SameSite=Lax`、`Path=/`、30 天过期；HTTPS 环境使用 `Secure`。

```json
{
  "created": true,
  "user": {
    "id": "8f4c2f7e-7f0e-4d5a-9a62-1f0c7d1f3b21",
    "displayName": "匿名用户",
    "timeZone": "Asia/Shanghai"
  },
  "expiresAt": "2027-01-19T06:38:31.930Z"
}
```

### `GET /api/session`

返回当前会话用户；没有有效 Cookie 时 `401 UNAUTHORIZED`。

```json
{
  "user": {
    "id": "8f4c2f7e-7f0e-4d5a-9a62-1f0c7d1f3b21",
    "displayName": "匿名用户",
    "timeZone": "Asia/Shanghai"
  },
  "expiresAt": "2027-01-19T06:38:31.930Z"
}
```

### `DELETE /api/session`

删除当前会话并清除 Cookie，返回 `204`。

## 食物

### `GET /api/foods`

返回最多 50 条食物，按名称排序。该接口保持已有的 snake_case 结构。

```json
[
  {
    "id": "56a971dd-1b74-45fc-94b5-2d3011096976",
    "name": "米饭",
    "source_name": "演示食物库",
    "source_reference": null,
    "kcal_per_100g": 116,
    "protein_g_per_100g": 2.6,
    "carbs_g_per_100g": 25.9,
    "fat_g_per_100g": 0.3,
    "created_at": "2026-12-20T06:30:00.000Z"
  }
]
```

营养字段可能为 `null`，表示来源没有提供该数据。

## 餐食

### 营养快照规则

`POST /api/meals`、`PATCH /api/meals/:id` 与草稿确认都使用同一套营养解析（`backend/src/services/meal-nutrition.ts`）：

- **食物库引用**（`nutritionSource = "food_reference"`）：明细带 `foodId`、食物存在、带 `portionGrams`，且该食物至少有一项营养非 `null` 时，本地按 `每 100g 值 × 克数 / 100` 计算并四舍五入到两位小数。食物库缺少的某一项营养保持 `null`。
- **文本 Agent 分析 + 后端按份量计算**（`nutritionSource = "text_agent"`）：其余明细——自定义食物（只有 `name`）、食物库引用但只有 `portionNote` 没有克数、或食物库营养四项全为 `null`——逐条调用共享 `TextAgent`（`task: "food_nutrition"`，提示词版本 `food-nutrition/v2`，输入 `schemaVersion/locale/foodName/portionGrams/portionNote`）。Agent 只负责分析食物：返回**每 100 克**的 `kcalPer100g`（必填 0–1000）、`proteinGPer100g/carbsGPer100g/fatGPer100g`（可空 0–100），以及没有克数时按份量说明估算的 `estimatedGrams`（0–10000）；有 `portionGrams` 时后端只使用输入克数。输出必须通过 strict zod 校验；没有克数且 `estimatedGrams` 为 `null` 视为非法输出。后端函数 `calculateNutritionFromAnalysis` 只做份量换算：`每 100 克值 × 克数 / 100`（无克数时用 `estimatedGrams`），并四舍五入到两位小数；`portionGrams` 仍按输入原样保存为 `null`。
- 后端**不在本地猜测营养**：所有明细的营养先在写事务之外解析完成；任意一条需要 Agent 的明细失败（8 秒超时或返回非法输出）时整次请求失败，返回可重试的 `502 AGENT_FAILED`（“营养估算暂时不可用，请稍后重试”）或 `504 AGENT_TIMEOUT`（“营养估算暂时超时，请稍后重试”），数据库不写入任何半成品。
- 历史记录中可能仍有 `nutritionSource = null` 且四项营养全为 `null` 的明细（旧版写入）；读取与报告聚合时保持 `null`，不按 0 计。新写入的 API 餐食不再产生这种“未知”明细。

### `POST /api/meals`

需要有效会话。一餐的所有明细在同一个事务中写入；任意一条不合法或营养估算失败则整餐不保存。

```json
{
  "mealType": "lunch",
  "eatenAt": "2026-12-20T12:15:00+08:00",
  "items": [
    { "foodId": "56a971dd-1b74-45fc-94b5-2d3011096976", "portionGrams": 150 },
    { "name": "番茄炒蛋", "portionNote": "半份" }
  ]
}
```

规则：

- `mealType`：`breakfast` | `lunch` | `dinner` | `snack`。
- `eatenAt`：必须带偏移或 `Z` 的 ISO 8601 时间；不能只传日期。
- `items`：1–50 条。
- 每条明细必须有 `foodId` 或 `name` 之一。
- 每条明细必须有 `portionGrams` 或 `portionNote` 之一；克数需大于 0 且不超过 10000。
- 禁止客户端字段（如 `userId`、`energyKcal`、`nutritionSource`）会被 422 拒绝。
- 营养按上文“营养快照规则”生成；第二条自定义明细由文本 Agent 分析每 100 克营养并由后端按份量换算。
- 服务端先校验并取回食物库引用，再解析营养（可能调用文本 Agent），最后才开启写事务插入 `meal_logs` 与 `meal_items`。

成功返回 `201`，结构为 camelCase：

```json
{
  "id": "f8bf0fa0-7649-4862-9ce4-9769b4cd7500",
  "mealType": "lunch",
  "eatenAt": "2026-12-20T04:15:00.000Z",
  "createdAt": "2026-12-20T06:38:32.068Z",
  "items": [
    {
      "id": "80d04283-87f7-4693-b72d-5b937671bafa",
      "foodId": "56a971dd-1b74-45fc-94b5-2d3011096976",
      "foodName": "米饭",
      "portionGrams": 150,
      "portionNote": null,
      "nutritionSource": "food_reference",
      "energyKcal": 174,
      "proteinG": 3.9,
      "carbsG": 38.9,
      "fatG": 0.45
    },
    {
      "id": "0e7b0e7f-1a71-4f0d-8f15-8e6f2a2f7a11",
      "foodId": null,
      "foodName": "番茄炒蛋",
      "portionGrams": null,
      "portionNote": "半份",
      "nutritionSource": "text_agent",
      "energyKcal": 85,
      "proteinG": 4.8,
      "carbsG": 3.9,
      "fatG": 5.6
    }
  ]
}
```

> 上例中自定义明细的数值来自测试用 `FakeTextAgent`：命中“番茄炒蛋”关键字返回每 100g 85 kcal/4.8g 蛋白/3.9g 碳水/5.6g 脂肪，无克数时估算 100g，再由后端按 `100 / 100` 换算；真实模型适配器尚未接入。

### `GET /api/meals?date=YYYY-MM-DD`

需要有效会话。`date` 必填，按**会话用户的时区**解释为本地日，查询半开区间 `[本地 00:00, 次日 00:00)`，只返回当前用户记录，按用餐时间升序。

```json
[
  {
    "id": "f8bf0fa0-7649-4862-9ce4-9769b4cd7500",
    "mealType": "lunch",
    "eatenAt": "2026-12-20T04:15:00.000Z",
    "createdAt": "2026-12-20T06:38:32.068Z",
    "items": []
  }
]
```

没有记录时返回 `[]`。

### `GET /api/meals/:id`

需要有效会话。返回当前用户的一条餐食快照（结构同上）；`id` 不是合法 UUID 返回 `422 VALIDATION_ERROR`（字段 `id`）；餐食不存在或属于其他会话返回 `404 MEAL_NOT_FOUND`（“餐食不存在”）。

### `PATCH /api/meals/:id`

需要有效会话。**整餐替换**：请求体结构与 `POST /api/meals` 相同，`items` 为修改后的完整明细列表（1–50 条），每条明细还可以带可选 `id`（该餐已有明细的 UUID）。

```json
{
  "mealType": "dinner",
  "eatenAt": "2026-12-20T18:40:00+08:00",
  "items": [
    { "id": "80d04283-87f7-4693-b72d-5b937671bafa", "foodId": "56a971dd-1b74-45fc-94b5-2d3011096976", "portionGrams": 150 },
    { "name": "番茄炒蛋", "portionGrams": 200 }
  ]
}
```

规则与语义：

- `mealType`、`eatenAt`、`items` 校验规则同 `POST`；夹带营养字段等未知字段返回 422。`id` 不是合法 UUID 返回 422（字段 `id`）。
- 明细 `id` 必须属于该餐食且不能重复，否则返回 422（字段 `items.N.id`：“明细不存在”/“明细 id 不能重复”）。
- **原地更新**：带 `id` 的明细按该 id 更新原行；未带 `id` 的明细按相同 `foodId` 匹配该餐中第一条尚未占用的旧明细并原地更新；匹配不到则新增。未出现在请求里的旧明细被删除。
- 原地更新保留明细行 `id` 及拍照确认时写入的 `food_group`、`cooking_style`、`source_candidate_id`；`meal_logs.source` 与 `recognition_draft_id` 保持不变（拍照确认的餐食修改后仍是 `source='photo'` 并关联原草稿）。
- 所有明细的营养在事务之外按“营养快照规则”重新解析（改克数、改食物或改为自定义都会重算）；文本 Agent 失败/超时返回可重试的 `502 AGENT_FAILED` / `504 AGENT_TIMEOUT`，原餐食保持不变。
- 校验失败或 Agent 失败不修改任何数据。
- 成功返回 `200` 与更新后的完整餐食 DTO（明细按请求顺序，`position` 从 0 重新编号）。
- 餐食不存在或属于其他会话返回 `404 MEAL_NOT_FOUND`（“餐食不存在”）。

## 报告

### `GET /api/reports?period=week|month|year&anchor=YYYY-MM-DD`

需要有效会话。返回当前会话用户在指定时段的饮食运动联合报告。

- `period` 必填：`week`（周一起始 7 天）、`month`（自然月）、`year`（自然年）；其他值返回 422（字段 `period`）。
- `anchor` 可选：时段内的任意本地日期，格式 `YYYY-MM-DD`；缺省为会话用户时区的今天，格式非法返回 422（字段 `anchor`）。
- 区间按会话用户的 `timeZone` 计算；响应 `range.start` / `range.end` 为半开区间 `[start, end)` 的本地日期字符串（例如周报 2026-12-07 至 2026-12-14）。
- `empty` 为 `true` 表示整个时段既没有已确认餐食也没有运动记录；此时 `narrative.status = "empty"`，不调用报告文字 Agent。草稿永远不会被计入。
- `diet` / `activity` 为分开聚合的两组统计；`metrics` 是合并后的扁平视图（保留旧字段兼容，字段为 `diet` 的全部字段加 `activitySessions`、`activityMinutes`、`activityDays`、`activityEnergyKcalKnown`）；`habits` 含 `evidence` 日期数组。
- `narrative` 是报告文字解读，`status` 为 `ok | unavailable | empty`；Agent 失败或超时时仍返回 200 和全部统计，只把 `status` 置为 `unavailable`。
- `daily` 为区间内**每个本地日**按时间升序的按日聚合（周 7 条、月 28–31 条、年 365/366 条）；没有记录或只有运动的日期也会以零值/`null` 出现，供前端两张图表共用同一条日期轴。
- `daily` 不改变 `diet`、`activity`、`metrics`、`habits`，也不传给报告文字 Agent（`ReportAgentInput` 未改）。

`daily` 每项字段（`ReportDailyPoint`）：

| 字段 | 说明 |
|---|---|
| `date` | 本地日期 `YYYY-MM-DD` |
| `mealCount` | 当天已确认餐次数；`0` 表示当天没有饮食记录 |
| `itemCount` | 当天全部食物明细条数 |
| `itemsWithKnownEnergy` | 当天 `energy_kcal` 非空的明细条数 |
| `itemsWithUnknownEnergy` | 当天 `energy_kcal` 为空的明细条数（历史遗留未知明细） |
| `energyKcalKnown` | 仅已知明细的热量合计（四舍五入两位小数）；`null` 表示没有可计算的明细（当天无餐或全部明细热量未知），**不按 0 计** |
| `activitySessions` | 当天运动次数 |
| `activityMinutes` | 当天运动累计分钟数 |

三种“没有热量”的情况可用 `mealCount` / `itemCount` / `itemsWithKnownEnergy` / `itemsWithUnknownEnergy` 区分：

- **没有饮食记录**：`mealCount = 0`、`itemCount = 0`、`energyKcalKnown = null`（运动图仍可能有柱）。
- **有餐但全部明细热量未知**：`mealCount > 0`、`itemCount > 0`、`itemsWithKnownEnergy = 0`、`itemsWithUnknownEnergy = itemCount`、`energyKcalKnown = null`。
- **有餐且部分明细已知**：`itemsWithKnownEnergy > 0`、`itemsWithUnknownEnergy > 0`、`energyKcalKnown` 只合计已知明细的热量。

示例（`GET /api/reports?period=week&anchor=2026-12-09`，`Asia/Shanghai`；文字解读为示意）：

```json
{
  "period": "week",
  "range": { "start": "2026-12-07", "end": "2026-12-14", "timeZone": "Asia/Shanghai" },
  "empty": false,
  "diet": {
    "mealCount": 5,
    "mealCountByType": { "breakfast": 2, "lunch": 2, "dinner": 1, "snack": 0 },
    "recordedDays": 4,
    "completeDays": 0,
    "partialDays": 4,
    "itemCount": 7,
    "itemsWithKnownEnergy": 4,
    "itemsWithUnknownEnergy": 3,
    "nutritionCoveragePct": 57.1,
    "energyKcalKnown": 912,
    "proteinGKnown": 38.6,
    "carbsGKnown": 88.5,
    "fatGKnown": 24.2,
    "vegetableDays": 0,
    "photoMealCount": 0,
    "manualMealCount": 5
  },
  "activity": {
    "activitySessions": 6,
    "activityMinutes": 170,
    "activityDays": 3,
    "activityEnergyKcalKnown": null
  },
  "metrics": {
    "mealCount": 5,
    "mealCountByType": { "breakfast": 2, "lunch": 2, "dinner": 1, "snack": 0 },
    "recordedDays": 4,
    "completeDays": 0,
    "partialDays": 4,
    "itemCount": 7,
    "itemsWithKnownEnergy": 4,
    "itemsWithUnknownEnergy": 3,
    "nutritionCoveragePct": 57.1,
    "energyKcalKnown": 912,
    "proteinGKnown": 38.6,
    "carbsGKnown": 88.5,
    "fatGKnown": 24.2,
    "vegetableDays": 0,
    "photoMealCount": 0,
    "manualMealCount": 5,
    "activitySessions": 6,
    "activityMinutes": 170,
    "activityDays": 3,
    "activityEnergyKcalKnown": null
  },
  "habits": {
    "recordedDays": 4,
    "completeDays": 0,
    "vegetableDays": 0,
    "nutritionCoveragePct": 57.1,
    "activityDays": 3,
    "evidence": {
      "recordedDates": ["2026-12-07", "2026-12-09", "2026-12-10", "2026-12-11"],
      "vegetableDates": [],
      "activityDates": ["2026-12-07", "2026-12-09", "2026-12-11"]
    }
  },
  "daily": [
    { "date": "2026-12-07", "mealCount": 1, "itemCount": 1, "itemsWithKnownEnergy": 1, "itemsWithUnknownEnergy": 0, "energyKcalKnown": 353, "activitySessions": 3, "activityMinutes": 90 },
    { "date": "2026-12-08", "mealCount": 0, "itemCount": 0, "itemsWithKnownEnergy": 0, "itemsWithUnknownEnergy": 0, "energyKcalKnown": null, "activitySessions": 0, "activityMinutes": 0 },
    { "date": "2026-12-09", "mealCount": 1, "itemCount": 2, "itemsWithKnownEnergy": 1, "itemsWithUnknownEnergy": 1, "energyKcalKnown": 139, "activitySessions": 1, "activityMinutes": 35 },
    { "date": "2026-12-10", "mealCount": 1, "itemCount": 2, "itemsWithKnownEnergy": 0, "itemsWithUnknownEnergy": 2, "energyKcalKnown": null, "activitySessions": 0, "activityMinutes": 0 },
    { "date": "2026-12-11", "mealCount": 2, "itemCount": 2, "itemsWithKnownEnergy": 2, "itemsWithUnknownEnergy": 0, "energyKcalKnown": 420, "activitySessions": 2, "activityMinutes": 45 },
    { "date": "2026-12-12", "mealCount": 0, "itemCount": 0, "itemsWithKnownEnergy": 0, "itemsWithUnknownEnergy": 0, "energyKcalKnown": null, "activitySessions": 0, "activityMinutes": 0 },
    { "date": "2026-12-13", "mealCount": 0, "itemCount": 0, "itemsWithKnownEnergy": 0, "itemsWithUnknownEnergy": 0, "energyKcalKnown": null, "activitySessions": 0, "activityMinutes": 0 }
  ],
  "narrative": {
    "status": "ok",
    "headline": "本周记录了 5 餐和 6 次运动，累计运动 170 分钟",
    "sections": [
      { "key": "diet", "metricKeys": ["mealCount", "energyKcalKnown", "itemsWithUnknownEnergy"], "text": "……" }
    ],
    "caveats": ["有 3 条明细没有可用热量数据，热量合计只代表已知部分。"],
    "disclaimer": "仅用于饮食记录回顾，不构成医疗建议。"
  }
}
```

> 说明：新写入的 API 餐食会由食物库或文本 Agent 给出营养，不再产生热量未知的明细；上例中 12-09 的部分未知与 12-10 的全未知用于展示历史遗留（`nutrition_source = NULL`）明细的区分方式。`diet` 统计里的 `energyKcalKnown = 912` 为 353 + 139 + 420 之和，`nutritionCoveragePct = 57.1` 为 4 / 7。

## 错误格式

所有错误统一为：

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "输入不合法",
    "requestId": "6f1f62b4-4f5a-4d4e-8f0f-0e3f0a4b2f5c",
    "fields": {
      "items.0.portionGrams": "克数和份量说明至少填写一项"
    }
  }
}
```

| 状态 | code | 场景 |
|---|---|---|
| 400 | `INVALID_JSON` | 请求体不是合法 JSON |
| 401 | `UNAUTHORIZED` | 缺少、过期或已撤销的会话 |
| 404 | `NOT_FOUND` | 接口不存在 |
| 404 | `MEAL_NOT_FOUND` | 餐食不存在或不属于当前会话（`GET/PATCH /api/meals/:id`） |
| 404 | `DRAFT_NOT_FOUND` | 识别草稿不存在或不属于当前会话 |
| 409 | `DRAFT_NOT_READY` / `DRAFT_NOT_AVAILABLE` | 草稿仍在识别中或已失效/不可确认 |
| 410 | `DRAFT_EXPIRED` | 识别草稿已过期 |
| 413 | `PAYLOAD_TOO_LARGE` | 请求体超过 64KB |
| 422 | `VALIDATION_ERROR` | 字段校验失败，`fields` 给出定位 |
| 502 | `AGENT_FAILED` | 文本 Agent 调用失败或返回非法输出；`retryable: true`，不写库 |
| 504 | `AGENT_TIMEOUT` | 文本 Agent 超时（营养估算 8 秒）；`retryable: true`，不写库 |
| 500 | `INTERNAL_ERROR` | 未预期错误，日志带同一个 `requestId` |

响应头 `X-Request-Id` 与错误体中的 `requestId` 一致，便于排查。

## 健康检查

`GET /api/health` 返回：

```json
{ "status": "ok", "database": "up" }
```

数据库不可达时返回 `503` 和 `{ "status": "degraded", "database": "down" }`。
