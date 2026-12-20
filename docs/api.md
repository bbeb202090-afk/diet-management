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

### `POST /api/meals`

需要有效会话。一餐的所有明细在同一个事务中写入；任意一条不合法则整餐不保存。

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
- 禁止客户端字段（如 `userId`）会被拒绝。
- 有 `foodId` 且食物存在、同时有克数时，按食物每 100g 营养计算并四舍五入到两位小数。
- 自定义食物、缺少营养来源、只有份量说明时，营养字段保持 `null`。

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
    }
  ]
}
```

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
| 413 | `PAYLOAD_TOO_LARGE` | 请求体超过 64KB |
| 422 | `VALIDATION_ERROR` | 字段校验失败，`fields` 给出定位 |
| 500 | `INTERNAL_ERROR` | 未预期错误，日志带同一个 `requestId` |

响应头 `X-Request-Id` 与错误体中的 `requestId` 一致，便于排查。

## 健康检查

`GET /api/health` 返回：

```json
{ "status": "ok", "database": "up" }
```

数据库不可达时返回 `503` 和 `{ "status": "degraded", "database": "down" }`。
