# 饮食记录 · 第一版

按日记录每一餐的最小可用系统：匿名会话、手动记餐、营养快照、按用户时区查看当天记录。

目标是先把“在手机上记一顿饭，刷新后还能看到”这条链路做可靠。照片识别、运动记录和报表留在后续版本。

## 已实现

- 匿名会话：HttpOnly Cookie 携带随机令牌，数据库只保存 SHA-256 摘要和过期时间。
- 记餐接口：一餐多条明细，支持食物库引用或自定义名称；克数与份量说明至少填一项。
- 营养快照：有食物引用且有克数时按每 100g 数据计算；拿不到数据时保持 `NULL`，不猜。
- 按日查询：以用户时区的本地日计算半开区间 `[当天 00:00, 次日 00:00)`。
- 写入事务：一餐和全部明细在同一事务内提交，任一条失败整体回滚。
- 前端：日期切换、当天汇总、餐次列表、可增删明细的记餐表单、失败保留输入。
- 测试：40 个单元测试 + 38 个集成测试，使用独立 PostgreSQL 测试库，不依赖 mock 或 SQLite。
- 线上迁移：`db/migrations` 前向迁移，`diet._migrations` 记录已执行文件。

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

部署时前端仍使用相对路径 `/api`，由同域反向代理转发到 Express；数据库凭证和会话密钥只放在后端环境变量中。

## 目录

| 路径 | 职责 |
|---|---|
| `frontend/src/App.vue` | 页面入口：日期、汇总、列表、表单 |
| `frontend/src/components/MealForm.vue` | 多明细记餐表单、提交状态、字段错误回填 |
| `frontend/src/components/MealList.vue` | 当天餐次与营养展示 |
| `frontend/src/api/meals.ts` | 请求封装、类型和错误模型 |
| `backend/server.ts` | 进程入口、优雅关闭 |
| `backend/src/app.ts` | Express 中间件和路由 |
| `backend/src/routes/meals.ts` | 会话身份、参数解析、HTTP 响应 |
| `backend/src/services/meals.ts` | 事务写入、营养快照、按日查询 |
| `backend/src/services/session.ts` | 令牌生成/摘要、会话恢复与创建 |
| `backend/src/domain/` | zod 校验、时区换算、DTO |
| `backend/tests/unit/` | 业务规则单元测试 |
| `backend/tests/integration/` | API、事务、边界、用户隔离集成测试 |
| `db/schema.sql` | 测试库/全新环境的完整结构基线 |
| `db/migrations/` | 线上前向迁移 |
| `docs/api.md` | 接口说明 |
| `docs/architecture.md` | 关键设计决定 |

## 快速开始

要求 Node.js 22+、PostgreSQL 16+（本地或 Supabase）。

### 1. 后端

```powershell
cd backend
npm install
Copy-Item .env.example .env   # 填入真实 DATABASE_URL
npm run prisma:generate
npm run db:migrate            # 首次连接线上库时执行
npm run dev                   # http://127.0.0.1:3000
```

`db:migrate` 是前向迁移执行器：只执行 `db/migrations` 中尚未记录到 `diet._migrations` 的 SQL。已经存在的线上库以实际结构为基线，不需要重复建表。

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

## 测试

集成测试需要一个独立 PostgreSQL 数据库，默认地址为 `postgresql://postgres@127.0.0.1:55432/diet_test`。不要在线上库上运行。

```powershell
cd backend
npm run test:db:start   # 首次会 initdb 到 ../.pg-test 并在 55432 启动
npm test                # pretest 确保测试库可用；78 个测试
npm run test:unit
npm run test:integration
```

测试的全局初始化会删除并重建测试库的 `diet` schema，再应用 `db/schema.sql`。因此每次运行都从干净结构开始。

也可以指向已存在的测试库：

```powershell
$env:TEST_DATABASE_URL='postgresql://user:pass@127.0.0.1:5432/diet_test'
npm test
```

前端构建与类型检查：

```powershell
cd frontend
npm run build
```

CI 配置见 `.github/workflows/ci.yml`：PostgreSQL 16 服务 + 后端类型检查/测试 + 前端构建。

## 验收路径

1. 打开 `http://127.0.0.1:5173`，首次访问自动创建匿名会话。
2. 选择“午餐”，添加一条食物库明细（如米饭 150g）和一条自定义明细（如番茄炒蛋，半份）。
3. 点击“保存这一餐”，列表立即出现两条明细，米饭显示按克数计算的营养，番茄炒蛋显示“热量未知”。
4. 刷新页面，日期和记录保持不变。
5. 切换前一天/后一天，只看到对应本地日的记录。

## 设计要点

- 会话令牌形如 `diet_<32 字节 base64url>`，仅在 Set-Cookie 中出现；数据库保存 64 位十六进制 SHA-256 摘要。
- 创建用户和会话在同一个事务中完成；已有有效 Cookie 时直接恢复，不重复建用户。
- 客户端不能指定 `user_id`；所有查询和写入都使用会话解析出的用户。
- 餐食时间必须带时区偏移或 `Z`，后端存 `timestamptz`，查询按用户时区换算本地日边界。
- 营养只在“有食物引用 + 有克数”时计算；没有数据就保留 `NULL`，同时不写 `nutrition_source`。
- 数据库同时有 CHECK 约束和应用层 zod 校验；RLS 已开启，服务端角色因没有 policy 而绕过，匿名密钥无法直接读写。

## 已知边界

- 第一版只支持同一浏览器的匿名身份；清除 Cookie 等于换新用户，尚不支持账号绑定或跨设备同步。
- 自定义食物没有营养来源，只记录名称、克数和份量说明。
- 照片识别、运动记录、报表尚未接入，但表结构和保存入口已为照片草稿预留。
- 时区在会话创建/更新时写入用户记录；跨时区旅行后重新打开页面会按浏览器时区更新。
