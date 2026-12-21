# Railway 部署说明（frontend + backend 双服务，数据库沿用现有 Supabase）

> 编写与实测日期：2026-12-20。本文档对应当前工作树中**尚未提交**的 Railway 适配改动；所有命令与结果均为本轮本机实际执行所得。本机没有 Docker 与 Railway CLI，因此**未执行真实 `docker build` / `docker run`，也未实际部署到 Railway**；可运行的构建步骤、生产模式后端、真实 Nginx 1.28.0（Windows 版）与本机临时 PostgreSQL 的联调结果见第 9 节。

## 1. 部署结构

同一个 GitHub 仓库创建两个 Railway 服务，数据库继续使用现有 Supabase PostgreSQL（schema `diet`）：

```text
浏览器（HTTPS，公网域名）
        │  页面与 /api 同源
        ▼
frontend 服务：nginx:stable-alpine（监听 Railway PORT，默认 8080）
        │  ├── 静态产物 /usr/share/nginx/html（Vue Router history fallback）
        │  └── /api/... 原样转发（BACKEND_UPSTREAM，无尾部斜杠）
        ▼
backend 服务：node:22-bookworm-slim（HOST=0.0.0.0，PORT 默认 3000）
        │  npm run start → tsx server.ts → Express + 单例 PrismaClient（PrismaPg 适配器）
        ▼
Supabase PostgreSQL · schema diet（DB_SCHEMA=diet）
```

- 两个服务各自以自己的目录为构建上下文：`/backend`、`/frontend`（Railway Root Directory），Railway 会自动识别各自目录根下的 `Dockerfile`。
- 浏览器只访问 frontend 的公网域名；`/api` 由同源 Nginx 转发到 Railway 私有网络，不经过公网，也不需要 CORS。
- 原仓库没有 Dockerfile、Nginx 配置或 Railway 配置，本轮全部新建。没有提交 `railway.toml` / `railway.json`：Railway 的 Config as Code 文档已标记 deprecated（旧文件可用至 2027-01-01），健康检查、重启策略等在控制台填写即可。

### 仓库改动清单

| 文件 | 状态 | 作用 |
|---|---|---|
| `backend/Dockerfile` | 新增 | 后端单阶段镜像：安装依赖、构建期生成 Prisma Client、类型检查、生产模式启动 `npm run start` |
| `backend/.dockerignore` | 新增 | 排除 `node_modules`、`generated`、`.env`、`tests`、`.local-storage` 等，保证镜像内重新生成 Prisma Client 且不泄露本地文件 |
| `frontend/Dockerfile` | 新增 | 前端多阶段镜像：`node:22-bookworm-slim` 构建 `dist`，`nginx:stable-alpine` 托管 |
| `frontend/.dockerignore` | 新增 | 排除 `node_modules`、`dist`、`e2e`、`scripts`、`.env*` 等 |
| `frontend/nginx/default.conf.template` | 新增 | Nginx 运行时模板：`PORT` / `BACKEND_UPSTREAM` 由官方入口脚本 `envsubst` 渲染；SPA fallback、`/api/` 转发、`/healthz`、缓存头与上传大小限制 |
| `backend/src/agents/index.ts` | 修改 | 新增显式知情开关 `ALLOW_FAKE_AGENTS_IN_PRODUCTION=true`：生产环境默认仍拒绝 fake Agent，只有显式开启才允许并打印警告 |
| `backend/.env.example` | 修改 | 补充 `VISION_PROVIDER`、`REPORT_PROVIDER`、`TEXT_PROVIDER`、`ALLOW_FAKE_AGENTS_IN_PRODUCTION`、`IMAGE_STORAGE_DIR` 与 `HOST=0.0.0.0` 说明 |
| `docs/railway-deploy.md` | 新增 | 本文档 |
| `README.md` | 修改 | 增加 Railway 部署小节、目录行，并同步真实模型状态与已知边界措辞 |

复用的既有配置：`backend/package.json` 的 `start` / `prisma:generate` / `typecheck` / `db:migrate` 脚本、`backend/prisma/schema.prisma` 的生成器配置、`backend/prisma7.config.ts`、`frontend/package.json` 的 `build`（`vue-tsc -b && vite build`）、Vue Router history 路由，以及前端的相对 `/api` 请求封装。

## 2. 后端镜像与生产启动

### 2.1 启动入口、端口与监听地址

- `backend/package.json` 的实际生产入口是 `"start": "tsx server.ts"`（不是 `node dist/...`，项目没有输出编译产物的脚本）。
- `backend/server.ts` 调用 `app.listen(config.port, config.host)`；`backend/src/config.ts` 读取 `PORT`（缺省 `3000`，非 1..65535 的整数会抛错）与 `HOST`（缺省 `127.0.0.1`）。
- 因此容器内必须设置 `HOST=0.0.0.0`，否则 Railway 的平台代理与私有网络无法访问；`PORT` 由 Railway 注入，`Dockerfile` 与本文档仍显式给出 `PORT=3000` 以避免端口漂移。
- `Dockerfile` 镜像为单阶段 `node:22-bookworm-slim`：
  1. `COPY package.json package-lock.json` 后执行 `npm ci --include=dev --legacy-peer-deps`。必须包含 devDependencies，因为 `tsx`、`prisma`、`typescript` 都在 `devDependencies`，而运行时入口 `npm run start` 需要 `tsx`。`--legacy-peer-deps` 与仓库既有约定一致：`@vitest/coverage-v8@^4.1.12` 与 `vitest@^3.2.7` 存在 peer 冲突，README 中已注明安装依赖时需要该参数；不加时 `npm ci` 会以 `ERESOLVE` 失败（本轮 dry-run 已复现，见第 9 节）。
  2. `COPY prisma ./prisma`、`COPY prisma7.config.ts tsconfig.json ./` 后执行 `npm run prisma:generate && test -f generated/prisma/client.ts`，生成失败或入口缺失会让镜像构建立即失败。
  3. `COPY server.ts ./`、`COPY src ./src` 后执行 `npm run typecheck`。
  4. 再设置 `ENV NODE_ENV=production`；创建 `$IMAGE_STORAGE_DIR` 目录；`EXPOSE 3000`；`CMD ["npm", "run", "start"]`。
- 容器以 root 运行，避免挂载 Railway Volume 时出现目录权限问题。

### 2.2 Prisma Client：构建期生成与运行时访问

- `backend/prisma/schema.prisma` 的生成器为 `provider = "prisma-client"`、`output = "../generated/prisma"`；`backend/src/db.ts` 直接从 `../generated/prisma/client` 导入 `PrismaClient.ts`（由 `tsx` 运行），并用 `PrismaPg` 适配器连接 `DATABASE_URL`、schema 取 `DB_SCHEMA`。
- `.dockerignore` 排除了本机的 `generated`，镜像内 `generated/prisma` 完全由构建阶段的 `npm run prisma:generate` 产生，且 `COPY src` / `CMD` 运行时都位于同一 `/app` 目录，`../generated/prisma` 相对路径可访问。
- `prisma7.config.ts` 中有 `import "dotenv/config"`，但 `prisma generate` 不需要真实数据库连接；在模拟容器文件集（无 `.env`、清空 `DATABASE_URL`）中已验证生成成功。
- `DATABASE_URL` 只在运行时（`src/config.ts`）读取，用于 `PrismaPg` 连接池。

### 2.3 生产环境与 Fake Agent 开关

- `backend/src/agents/index.ts` 的 `createRuntimeDependencies()` 目前只实现并接受 `fake` provider（`VISION_PROVIDER`、`REPORT_PROVIDER`、`TEXT_PROVIDER`，缺省均为 `fake`），真实视觉/报告/文字模型适配器尚未实现。
- 改动前：`NODE_ENV=production` 下使用 fake 会直接抛错退出。改动后：
  - 默认行为不变：`NODE_ENV=production` 且使用 fake、未设置 `ALLOW_FAKE_AGENTS_IN_PRODUCTION=true` 时，启动即抛出 `生产环境不允许使用 fake Agent（真实模型适配器尚未实现；如为明确知情的演示部署，请设置 ALLOW_FAKE_AGENTS_IN_PRODUCTION=true）`，进程退出码 1。
  - 显式设置 `ALLOW_FAKE_AGENTS_IN_PRODUCTION=true` 后正常启动，并打印警告：`[agents] 生产环境正在使用 fake Agent（ALLOW_FAKE_AGENTS_IN_PRODUCTION=true）：拍照识别、报告解读、困扰分析与计划均为固定演示结果，真实模型适配器尚未接入。`
- 该开关只用于当前演示部署；接入真实模型适配器后应移除该变量并使用真实 provider。当前不需要、也不存在任何真实模型 API Key 变量。

### 2.4 数据库迁移边界

- `backend/scripts/migrate.ts` 的 `db:migrate` 从 `path.resolve(process.cwd(), "../db/migrations")` 读取 SQL，即仓库根目录的 `db/migrations`（`002_photo_agent.sql`、`003_concerns_and_plans.sql`）。
- Railway 服务 Root Directory 为 `/backend` 时，构建上下文只有 `backend/`，镜像内**没有** `db/migrations`。因此本方案不在镜像内或 pre-deploy 中执行迁移；现有 Supabase 库应先按 README 在仓库本地执行 `cd backend && npm run db:migrate`（`.env` 指向 Supabase，已有表以实际结构为基线，只前向执行未记录的迁移）。本轮没有对真实 Supabase 库执行任何迁移。

## 3. 前端镜像与 Nginx 运行时配置

### 3.1 镜像结构

- 构建阶段 `node:22-bookworm-slim`：`npm ci`（lockfile 无 peer 冲突，本轮实测通过）→ `COPY . .` → `npm run build`（`vue-tsc -b && vite build`，Vite 输出到 `/app/dist`）。生产构建不需要任何 `VITE_*` 变量：前端所有请求都是相对路径 `/api/...`（`VITE_API_TARGET` 只在开发/测试服务器代理时使用）。
- 运行阶段 `nginx:stable-alpine`：把模板复制到 `/etc/nginx/templates/default.conf.template`，把构建产物复制到 `/usr/share/nginx/html`；`EXPOSE 8080`。

### 3.2 运行时变量渲染

- 官方 Nginx 镜像入口脚本 `/docker-entrypoint.d/20-envsubst-on-templates.sh` 会在容器启动时把 `/etc/nginx/templates/*.template` 渲染到 `/etc/nginx/conf.d/`。
- 镜像内置 `NGINX_ENVSUBST_FILTER="^(BACKEND_UPSTREAM|PORT)$"`，脚本据此构造 `envsubst` 的变量白名单，只替换 `${PORT}` 与 `${BACKEND_UPSTREAM}`；`$host`、`$uri`、`$remote_addr`、`$scheme`、`$server_port`、`$proxy_add_x_forwarded_for`、`$http_x_forwarded_proto` 等 Nginx 运行时变量保持原样。本轮已下载官方脚本核对逻辑，并用等价过滤脚本渲染模板，确认无残留 `${...}`。

### 3.3 `BACKEND_UPSTREAM` 在 Railway 中的完整值

在 frontend 服务的 Variables 中填写：

```text
BACKEND_UPSTREAM=http://${{backend.RAILWAY_PRIVATE_DOMAIN}}:${{backend.PORT}}
```

- 当后端服务名为 `backend`、`PORT=3000` 时，Railway 会把该引用解析为**等价字面值**：

```text
http://backend.railway.internal:3000
```

- 变量值必须带 `http://`、私有域名与端口，**末尾不能有斜杠，也不能带 `/api`**——这样 `location /api/` 中的 `proxy_pass ${BACKEND_UPSTREAM};` 会把原始 `/api/...` URI 原样转发给后端。
- `frontend/Dockerfile` 内置默认值 `BACKEND_UPSTREAM=http://backend.railway.internal:3000`，只作为兜底；仍建议在 Railway 控制台显式填写上面的引用式写法。若给后端服务改了名（不是 `backend`），必须同步修改 `${{backend....}}` 引用与默认值，并重新部署前端。

### 3.4 Nginx 行为

| 位置 | 行为 |
|---|---|
| `listen ${PORT};` | 监听运行时 `PORT`（默认 `8080`）。 |
| `location = /healthz` | 直接返回 `200` 与纯文本 `ok`，作为 frontend 服务健康检查路径，不依赖后端。 |
| `location /api/` | `proxy_pass ${BACKEND_UPSTREAM};`（无尾部斜杠/路径，保留 `/api` 前缀）；透传 `Host`、`X-Real-IP`、`X-Forwarded-For`、`X-Forwarded-Proto`、`X-Forwarded-Host`、`X-Forwarded-Port`；连接超时 10s、发送/读取超时 60s。 |
| `X-Forwarded-Proto` | 通过 `map $http_x_forwarded_proto $upstream_forwarded_proto` 保留 Railway 边缘传入的 `https`，缺失时回退为 Nginx 自身的 `$scheme`。 |
| `client_max_body_size 12m` | 后端限制照片 10MB，Nginx 留出 multipart 余量并让后端自身返回 JSON 413。 |
| `location /assets/` | `try_files $uri =404`；带内容哈希的静态资源加 `Cache-Control: public, max-age=31536000, immutable`；缺失资源返回 404，不回退到 `index.html`。 |
| `location = /index.html` | `Cache-Control: no-cache`，新部署后浏览器立即拿到新的入口 HTML。 |
| `location /` | `try_files $uri $uri/ /index.html;`：Vue Router history 模式下刷新或直达 `/meals/new`、`/concerns/:id`、`/concerns/:id/plan`、`/reports?period=...` 等子路径都会返回 `index.html`；`/api/...` 由更长的前缀 `location /api/` 优先匹配。 |
| gzip | 对文本、CSS、JS、JSON、SVG 开启 gzip。 |

### 3.5 启动期 DNS 解析与部署顺序

- 渲染后的配置是静态 `proxy_pass http://backend.railway.internal:3000;`（运行时已无变量），Nginx 在**启动解析配置时**就解析后端主机名；未采用动态 `resolver` / `NGINX_LOCAL_RESOLVERS`（官方镜像的 `15-local-resolvers.envsh` 只有在设置 `NGINX_ENTRYPOINT_LOCAL_RESOLVERS` 时才导出变量，本方案未启用）。
- 因此：**先部署 backend 并等它健康（Active）后再部署 frontend**。如果 backend 尚未创建/未启动，frontend 的 Nginx 会以 `host not found in upstream "backend.railway.internal"` 启动失败；把 frontend 的重启策略设为 `ALWAYS`，backend 就绪后 Railway 重试即可恢复。若以后删除重建 backend 导致私有域名变化，需要重启/重新部署 frontend。

## 4. 匿名会话 Cookie 核对（HTTPS + 反向代理）

### 4.1 代码路径

| 位置 | 行为 |
|---|---|
| `backend/src/config.ts` | `cookieSecure = COOKIE_SECURE === "true" || NODE_ENV === "production"`；Cookie 名 `diet_session`，会话 TTL 30 天。生产环境即使不写 `COOKIE_SECURE` 也会启用 `Secure`。 |
| `backend/src/http/cookie.ts` | 统一属性：`httpOnly: true`、`sameSite: "lax"`、`secure: config.cookieSecure`、`path: "/"`；清除 Cookie 复用同一函数，保证属性一致。 |
| `backend/src/routes/session.ts` | `POST /api/session` 读取已有 `diet_session`，`startSession()` 复用未过期会话（包括过期会话的清理/重建）并写入新的 `Set-Cookie`（带剩余 `maxAge`，`Expires` 保持原过期时间）；新会话返回 201 `created:true`，复用返回 200 `created:false`。`GET /api/session` 用 Cookie 恢复用户，无效返回 401。`DELETE /api/session` 删除会话并按相同属性清除 Cookie。 |
| `backend/src/app.ts` | `app.set("trust proxy", 1)`，并依次挂载 `requestId`、安全响应头、`express.json`、`cookieParser`。 |
| `frontend/src/api/meals.ts` | `request()` 使用相对路径（如 `/api/session`）并设置 `credentials: "same-origin"`；不硬编码后端地址、无跨域请求。 |
| `frontend/src/state/session.ts` | 页面每次加载（包括刷新与直达子页面）执行 `bootstrap()` → `ensureSession(browserTimeZone())` → `POST /api/session`，浏览器自动带上同源 Cookie；会话恢复后 `created:false` 且 `user.id` 不变，随后加载食物目录。 |
| `frontend/nginx/default.conf.template` | Nginx 反向代理不改写 `Set-Cookie` / `Cookie` 头，并把 `X-Forwarded-Proto` 保留为 `https` 给后端。 |

### 4.2 为什么在 HTTPS 与反向代理下可用

- 浏览器看到的是 frontend 的 HTTPS 公网域名；页面与 `/api` 同源，Cookie 写入的是该公网域名的 host-only Cookie（没有 `Domain` 属性），属于第一方 Cookie，`SameSite=Lax` 足够，不需要 `SameSite=None`、CORS 或跨域凭证。
- 生产模式 Cookie 带 `Secure`，浏览器只在 HTTPS 下保存并在 HTTPS 请求中回传；Railway 公网域名默认提供 HTTPS 证书。
- `HttpOnly` 使前端脚本无法读取令牌；令牌只在 `Set-Cookie` 中出现，数据库只保存 SHA-256 摘要。
- 会话恢复依赖同名 Cookie 经 Nginx 原样转发到后端 `GET/POST /api/session`，与后端收到的 `X-Forwarded-Proto` 值无直接关系（`Secure` 属性由配置决定），因此即使代理链多一层也不会丢 Cookie。

### 4.3 本轮实测结果

测试条件：`NODE_ENV=production HOST=0.0.0.0 PORT=3999 COOKIE_SECURE=true DB_SCHEMA=diet VISION_PROVIDER=fake REPORT_PROVIDER=fake TEXT_PROVIDER=fake ALLOW_FAKE_AGENTS_IN_PRODUCTION=true`，数据库为本机临时测试 PostgreSQL `127.0.0.1:55432/diet_test`；分别在直连后端与经本地 Nginx 1.28.0（`8088` 端口、`X-Forwarded-Proto: https` 模拟 Railway HTTPS 边缘）下执行，结果一致：

| 步骤 | 结果 |
|---|---|
| `POST /api/session`（无 Cookie，`X-Forwarded-Proto: https`） | `201 Created`；`Set-Cookie: diet_session=diet_...; Max-Age=2591999; Path=/; Expires=Tue, 19 Jan 2027 ...; HttpOnly; Secure; SameSite=Lax`；响应 `{"created":true,"user":{...},"expiresAt":"2027-01-19T...Z"}` |
| 带该 Cookie `GET /api/session`（模拟刷新恢复） | `200`，返回同一 `user.id` 与 `expiresAt` |
| 带该 Cookie 再次 `POST /api/session`（模拟刷新时 `ensureSession`） | `200`，`{"created":false,...}`，同一 `user.id`、同一令牌，重新下发带相同属性的 `Set-Cookie` |
| 带 Cookie `DELETE /api/session` | `204`，`Set-Cookie: diet_session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Lax` |
| 删除后再带旧 Cookie `GET /api/session` | `401`，`{"error":{"code":"UNAUTHORIZED","message":"请先建立会话",...}}` |
| 不带 `X-Forwarded-Proto` 直连后端 `POST /api/session` | 仍返回 `Secure` 的 `Set-Cookie`（生产模式由配置决定，不依赖代理头） |
| 经本地 Nginx 执行上述会话流程 | 状态码与 `Set-Cookie` 属性完全相同（Nginx 不改写 Cookie 头） |

结论：匿名会话 Cookie 在生产 HTTPS 与 Nginx 反向代理下可以写入；刷新页面通过 `POST /api/session` 携带 Cookie 能恢复同一匿名用户；删除会话后旧 Cookie 立即失效。注意：若把站点挂到未启用 HTTPS 的自定义域名，浏览器会拒绝保存/回传 `Secure` Cookie，表现为刷新后变成新用户——这是预期的安全行为。

## 5. 拍照上传与图片持久化

### 5.1 是否依赖本地临时目录

- **不依赖系统临时目录。** `backend/src/routes/meal-drafts.ts` 使用 `multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, ... } })`：上传文件直接进入内存 `Buffer`，不会写到 `os.tmpdir()`。
- 识别候选由视觉 Agent（当前为 Fake）返回后写入数据库；原图由 `LocalImageStore`（`backend/src/storage/image-store.ts`）写到 `IMAGE_STORAGE_DIR`（未设置时为进程 `cwd` 下的 `.local-storage/meal-images`，`Dockerfile` 显式设为 `/app/.local-storage/meal-images`），键为 `<用户 ID>/<草稿 ID>.png`，同时写入同名的 `.content-type` 文件。
- 前端 `PhotoMeal.vue` 只在浏览器内用 `URL.createObjectURL` 预览本地选中文件，不依赖本机上传目录。

### 5.2 图片生命周期与哪些需要持久保存

依据 `backend/src/services/drafts.ts`：

- 草稿处于 `processing` / `ready` / `failed` 状态时保留原图，用于 `GET /api/meal-drafts/:id/image` 预览；草稿 TTL 为 7 天。
- `POST /api/meal-drafts/:id/confirm` 在事务提交成功后删除原图；`DELETE /api/meal-drafts/:id`（丢弃草稿）也会删除原图。
- 失败或过期草稿目前**没有后台定时清理任务**，其图片文件会留在本地存储中（使用持久卷时需注意孤儿文件累积）。
- **确认后的餐食不保存原图**：餐食明细只保存名称、份量、食物引用与后端重算的营养等，数据库 `food_recognition_drafts.candidates` 列保留候选 JSON。
- 草稿确认并不读取图片文件，只依赖数据库中的草稿/候选数据。因此若图片文件丢失（例如容器重启且没有挂载卷），`GET /api/meal-drafts/:id` 仍返回 `ready` 与候选列表，确认仍可成功；只有 `GET /api/meal-drafts/:id/image` 返回 404 `IMAGE_NOT_FOUND`（图片预览失效）。

**需要跨重启/重部署持久保存的只有：未确认草稿（`processing/ready/failed`）的原图预览。** 已确认餐食、手动餐食、运动记录、困扰/分析/计划、食物目录都在 Supabase，不需要文件系统持久化。

### 5.3 本轮实测结果

- 直连生产模式后端上传 `backend/tests/fixtures/meal.png`（70 字节）→ `201`，`status=ready`，2 条候选；`IMAGE_STORAGE_DIR` 下出现 `<userId>/<draftId>.png`（70 字节）与 `<draftId>.png.content-type`（9 字节）。
- `GET /api/meal-drafts/:id/image` → `200`，`Content-Type: image/png`，70 字节；`DELETE /api/meal-drafts/:id` → `204`，随后存储目录为空。
- 经本地 Nginx 执行 multipart 上传、取图、丢弃同样成功（`201` / `200` / `204`，文件同样落盘并在丢弃后删除）。
- 模拟“容器重启 + 临时文件系统清空”：上传并生成草稿后手动删除 `IMAGE_STORAGE_DIR` 下所有文件（保留数据库记录），随后 `GET /api/meal-drafts/:id` → `200`、`status=ready`、候选 `["米饭","番茄炒蛋"]` 完整；`GET /api/meal-drafts/:id/image` → `404 {"error":{"code":"IMAGE_NOT_FOUND","message":"图片不存在或已清理",...}}`；`POST /api/meal-drafts/:id/confirm` → `201` 成功生成餐食。

### 5.4 Railway 上的持久化选项

- Railway 容器文件系统是临时的，每次重新部署/重启都会回到镜像初始状态。
- **可选：单副本 + Railway Volume（演示用）**：在 backend 服务挂载 Volume（例如 mount path `/data`），并设置 `IMAGE_STORAGE_DIR=/data/meal-images`（或直接把 Volume 挂到 `/app/.local-storage/meal-images` 并保持默认值）。这样未确认草稿图片可在重启/重部署后继续预览；Volume 只能挂一个服务，且该服务应保持单副本（多副本不会共享同一卷）。
- **不挂 Volume 也可运行**：所有记录、确认草稿等功能正常；只是重启后在途草稿的图片预览丢失（确认仍可完成）。
- **多副本 / 长期方案**：实现一个基于 Supabase Storage 私有桶的 `ImageStore`（接口 `put/get/remove` 已抽象在 `backend/src/storage/image-store.ts`），图片不再写本地磁盘。本轮未实现。

## 6. 环境变量与监听端口（按代码）

代码中所有生产环境读取的环境变量如下；测试/脚本专用变量（`TEST_API_BASE`、`TEST_DATABASE_URL`、`TEST_PG_PORT`、`PG_BIN`、`E2E_*`、`VITE_API_TARGET`）不用于 Railway 生产服务。密钥一律使用占位符，本文档不包含真实值。

### 6.1 backend 服务

| 变量 | 代码中的读取与默认值 | Railway 填写值 | 说明 |
|---|---|---|---|
| `DATABASE_URL` | `src/config.ts` `required("DATABASE_URL")`，缺失抛错；`src/db.ts` 传给 `PrismaPg` | `postgresql://postgres.<project-ref>:<password>@<supabase-host>:5432/postgres?sslmode=require`（**换成现有 Supabase 连接串**，密码为密钥占位符） | 必填。直接使用本地 `backend/.env` 中现有的 Supabase 连接串（不要提交或贴进仓库/日志）。 |
| `DB_SCHEMA` | `process.env.DB_SCHEMA ?? "diet"` | `diet` | PrismaPg 使用的 PostgreSQL schema。 |
| `PORT` | `Number(process.env.PORT ?? 3000)`，校验为 1..65535 整数 | `3000` | Railway 会注入 `PORT`；显式写 3000 与 `EXPOSE 3000`、`${{backend.PORT}}` 保持一致。 |
| `HOST` | `process.env.HOST ?? "127.0.0.1"` | `0.0.0.0` | 必须监听所有网卡才能被 Railway 代理/私有网络访问；Dockerfile 已内置 `ENV HOST=0.0.0.0`。 |
| `NODE_ENV` | `src/config.ts`、`src/db.ts`、`src/agents/index.ts` | `production` | Dockerfile 已内置 `ENV NODE_ENV=production`；生产下 Cookie 默认 `Secure`、且默认拒绝 fake Agent。 |
| `COOKIE_SECURE` | `COOKIE_SECURE === "true" \|\| NODE_ENV === "production"` | `true` | Dockerfile 已内置；显式写出便于审查。 |
| `VISION_PROVIDER` | 缺省 `fake`；非 `fake` 直接抛错 | `fake` | 真实视觉适配器尚未实现。 |
| `REPORT_PROVIDER` | 缺省 `fake`；非 `fake` 直接抛错 | `fake` | 真实报告适配器尚未实现。 |
| `TEXT_PROVIDER` | 缺省 `fake`；非 `fake` 直接抛错 | `fake` | 真实文字适配器尚未实现。 |
| `ALLOW_FAKE_AGENTS_IN_PRODUCTION` | `=== "true"` 才生效；缺省拒绝 | `true` | 仅用于当前演示部署的显式知情开关，启动时打印警告；接入真实适配器后删除。 |
| `IMAGE_STORAGE_DIR` | `process.env.IMAGE_STORAGE_DIR ?? <cwd>/.local-storage/meal-images` | 默认不填（镜像内为 `/app/.local-storage/meal-images`）；挂 Volume 时填 `/data/meal-images` | 未确认草稿原图目录；见第 5 节。 |

- 监听端口：容器内 `3000`（`EXPOSE 3000`，`PORT=3000`）。
- 不存在的变量：代码没有读取任何 `*_API_KEY`、`OPENAI_*`、`SUPABASE_*` 等真实模型或存储密钥变量，无需填写。

### 6.2 frontend 服务

| 变量 | 代码/镜像中的读取与默认值 | Railway 填写值 | 说明 |
|---|---|---|---|
| `PORT` | `frontend/nginx/default.conf.template` 的 `listen ${PORT};`；Dockerfile 默认 `8080` | `8080` | Railway 注入 `PORT` 时也建议显式设为 8080，避免端口变化导致与 Target Port 不一致。 |
| `BACKEND_UPSTREAM` | 模板 `proxy_pass ${BACKEND_UPSTREAM};`；Dockerfile 默认 `http://backend.railway.internal:3000` | `http://${{backend.RAILWAY_PRIVATE_DOMAIN}}:${{backend.PORT}}`（后端名为 `backend`、PORT 3000 时解析为 `http://backend.railway.internal:3000`） | 必须带 `http://` 与端口，无尾部斜杠、无 `/api`。 |
| `NGINX_ENVSUBST_FILTER` | 官方入口脚本读取；Dockerfile 内置 `^(BACKEND_UPSTREAM\|PORT)$` | 不需要填写 | 控制 `envsubst` 只替换 `PORT` 与 `BACKEND_UPSTREAM`，保留 Nginx 运行时变量。 |

- 构建期变量：无。`VITE_API_TARGET` 只在 Vite 开发/测试服务器代理时使用；`import.meta.env.BASE_URL` 是 Vite 内置值（默认 `/`），无需配置。
- 监听端口：容器内 `8080`（`EXPOSE 8080`，`PORT=8080`）。

## 7. Railway 控制台填写清单

### 0. 前提

1. 当前 railway 适配改动尚未提交，需要先 commit 并 push 到 GitHub（Railway 只构建 GitHub 上的提交）；推送前确认 `backend/.env`、`backend/.local-storage`、`frontend/dist` 等均被忽略（现有 `.gitignore` 已覆盖）。
2. 确认现有 Supabase 库已按 README 在本地执行过 `cd backend && npm run db:migrate`（应用 `002_photo_agent.sql` 与 `003_concerns_and_plans.sql`）；本方案不在 Railway 上跑迁移。
3. 在 Railway 创建 Empty Project，然后在同一项目下新建两个服务，分别命名 **`backend`** 与 **`frontend`**（`backend` 这个名字用于 `${{backend....}}` 引用）。

### 1. backend 服务

| 控制台位置 | 填写/操作 |
|---|---|
| Settings → Source | 连接同一个 GitHub 仓库，选择要部署的分支（如 `main`）。 |
| Root Directory（Settings → Build / Source 中） | `/backend`。Railway 会在该目录根自动识别 `Dockerfile`（部署日志出现 `Using detected Dockerfile!`）；若未识别可设变量 `RAILWAY_DOCKERFILE_PATH=Dockerfile`。 |
| Variables | 按 6.1 表逐项填写：`DATABASE_URL`（现有 Supabase 连接串，密钥占位符）、`DB_SCHEMA=diet`、`PORT=3000`、`HOST=0.0.0.0`、`NODE_ENV=production`、`COOKIE_SECURE=true`、`VISION_PROVIDER=fake`、`REPORT_PROVIDER=fake`、`TEXT_PROVIDER=fake`、`ALLOW_FAKE_AGENTS_IN_PRODUCTION=true`。`IMAGE_STORAGE_DIR` 默认不填；挂 Volume 时填 `/data/meal-images`。 |
| Healthcheck Path（Settings → Deploy） | `/api/health`。后端数据库可用时返回 `200 {"status":"ok","database":"up",...}`；数据库不可用返回 `503`，健康检查会判定失败。 |
| Restart Policy | `ALWAYS`（至少 `On Failure`；推荐 `ALWAYS`）。 |
| Networking | 不需要公网域名（保持私有网络即可）；如生成域名仅用于临时调试，不影响前端使用私有地址。Target Port 跟随 `PORT=3000`。 |
| Volume（可选，仅演示需要草稿预览跨重启） | Settings → Volumes 挂载到 `/data`，并设置变量 `IMAGE_STORAGE_DIR=/data/meal-images`；保持单副本。 |
| 部署确认 | 点击 Deploy；日志应包含 Prisma 生成成功、`[agents] 生产环境正在使用 fake Agent...`、`后端已启动：http://0.0.0.0:3000`，状态变 Active。 |

### 2. frontend 服务（等 backend 健康后再部署）

| 控制台位置 | 填写/操作 |
|---|---|
| Settings → Source | 连接同一个 GitHub 仓库与同一分支。 |
| Root Directory | `/frontend`（自动识别 `/frontend/Dockerfile`）。 |
| Variables | `PORT=8080`；`BACKEND_UPSTREAM=http://${{backend.RAILWAY_PRIVATE_DOMAIN}}:${{backend.PORT}}`（完整值；等价字面值 `http://backend.railway.internal:3000`）。不需要填写 `NGINX_ENVSUBST_FILTER`。 |
| Healthcheck Path | `/healthz`（Nginx 直接返回 `200 ok`）。 |
| Restart Policy | `ALWAYS`（backend 暂未就绪时持续重试启动）。 |
| Networking → Public Networking | `Generate Domain`（或 Custom Domain），得到 `https://<name>.up.railway.app`；HTTPS 由 Railway 提供。Target Port 为 `8080`。 |
| Watch Paths（可选） | 可分别设置 backend `/backend/**`、frontend `/frontend/**`，避免单侧改动触发另一侧重建。 |
| 部署确认 | 日志出现 `Running envsubst on /etc/nginx/templates/default.conf.template to /etc/nginx/conf.d/default.conf`，状态 Active。 |

### 3. 上线后验收

1. 浏览器打开 `https://<frontend 公网域名>/`：页面正常加载；DevTools → Network 看到 `POST /api/session` 返回 `201`，响应头 `Set-Cookie: diet_session=...; HttpOnly; Secure; SameSite=Lax; Path=/`（域名是 frontend 公网域名）。
2. 刷新页面：`POST /api/session` 返回 `200` 且 `created:false`，`user.id` 与刷新前一致；写入一条饮食/运动记录后刷新仍在。
3. 在地址栏直接打开并刷新 `https://<frontend 公网域名>/meals/new?date=<今天>`、`/activities`、`/concerns`、`/reports?period=week` 等子路径，均返回页面而不是 Nginx 404。
4. `https://<frontend 公网域名>/healthz` 返回 `ok`；`https://<frontend 公网域名>/api/health` 返回 `{"status":"ok","database":"up","agents":{"vision":"fake-vision-v1","report":"fake-report-v1","text":"fake-text-v1"}}`。
5. 拍照记餐：上传照片 → 识别出 2 条候选（Fake 固定结果）→ 保存成功；若未挂 Volume，backend 重启后在途未确认草稿的图片预览会 404，但确认仍可完成。

### 4. 常见故障对照

| 现象 | 原因与处理 |
|---|---|
| frontend 部署日志 `host not found in upstream "backend.railway.internal"` | Nginx 启动时解析不到后端私有域名：backend 尚未部署/未健康，或服务名不是 `backend` 而引用未同步修改。先让 backend Active，再把 frontend 重启/重新部署。 |
| `/api/...` 返回 `502 Bad Gateway` | backend 未监听 `0.0.0.0:$PORT` 或未运行；检查 backend 日志与 `HOST=0.0.0.0`、`PORT=3000`，以及 `BACKEND_UPSTREAM` 端口。 |
| backend 构建在 `npm ci` 失败并提示 `ERESOLVE` | 镜像已使用 `--legacy-peer-deps`；若自行改回请保留该参数。 |
| backend 启动日志 `生产环境不允许使用 fake Agent...` 并退出 | 未设置 `ALLOW_FAKE_AGENTS_IN_PRODUCTION=true`；演示部署需显式开启，或接入真实适配器。 |
| 刷新后变成新匿名用户 | 站点不是 HTTPS，浏览器未回传 `Secure` Cookie；请使用 Railway 提供的 HTTPS 域名。 |
| 刷新 `/meals/new` 等子路径 404 | 确认使用的是本仓库的 Nginx 模板且未覆盖 `/` 的 `try_files ... /index.html`。 |
| 点击“修改”后提示“餐食不存在”，或带会话请求 `GET /api/meals/:id` 返回 `404 NOT_FOUND`（“接口不存在”） | 线上 backend 尚未部署最新代码（旧后端没有 `GET/PATCH /api/meals/:id` 路由），而前端已是带编辑页的新版。查看 backend 最新部署日志并重新部署到最新提交，确认 `/api/health` 正常后再重启/重新部署 frontend 刷新 `BACKEND_UPSTREAM` IP；新版前端已区分 `404 MEAL_NOT_FOUND` 与通用 `404 NOT_FOUND`，不会再误报“餐食不存在”。 |

## 8. 实际构建与验证结果（2026-12-20）

本机环境：Windows，Node `v20.20.2`、npm `10.8.2`；**没有 Docker**（`docker --version` 不可用，无 Docker Desktop 安装目录），也没有系统 nginx。镜像基础版本为 `node:22-bookworm-slim` 与 `nginx:stable-alpine`，本机检查使用 Node 20 与下载到临时目录的 nginx 1.28.0 Windows 版作等价验证，未在容器内实际运行。

### 8.1 可运行的构建检查

| 检查 | 命令 | 实际结果 |
|---|---|---|
| 后端依赖安装（与镜像步骤一致） | `cd backend && npm ci --include=dev --legacy-peer-deps` | 退出码 0，21.4s，`added 348 packages`。此前不带 `--legacy-peer-deps` 的 `npm ci --dry-run --include=dev` 以 `ERESOLVE`（`Conflicting peer dependency: vitest@4.1.12`）失败，因此 Dockerfile 已加该参数。 |
| 后端 Prisma Client 生成 | `cd backend && npm run prisma:generate` | 退出码 0：`Loaded Prisma config from prisma7.config.ts`、`Prisma schema loaded from prisma\schema.prisma`、`✔ Generated Prisma Client (7.10.1) to .\generated\prisma in 250ms`；`generated/prisma/client.ts` 存在。 |
| 后端类型检查 | `cd backend && npm run typecheck` | 退出码 0（`tsc --noEmit` 无输出）。 |
| 模拟容器文件集（不含 `.env`、`tests`、`scripts`） | 临时目录复制 `package.json`、`package-lock.json`、`prisma/`、`prisma7.config.ts`、`tsconfig.json`、`server.ts`、`src/`（无 `.env`，清空 `DATABASE_URL`）后 `npx prisma generate` 与 `npx tsc --noEmit` | Prisma 生成退出码 0（`client.ts` 存在）；类型检查退出码 0。说明构建期生成 Prisma Client 不依赖数据库连接，镜像内文件集自洽。 |
| 前端依赖安装（与镜像步骤一致） | `cd frontend && npm ci` | 退出码 0，3.2s，`added 59 packages`，`found 0 vulnerabilities`。 |
| 前端生产构建 | `cd frontend && npm run build` | 退出码 0，`vue-tsc -b && vite build` 通过（约 0.46s–0.66s）：`dist/index.html 0.64 kB (gzip 0.44 kB)`、`dist/assets/index-DAvzmrf_.css 46.70 kB (gzip 9.37 kB)`、`dist/assets/index-0zWPPkje.js 186.90 kB (gzip 63.73 kB)`；`dist/` 另含 `favicon.svg`、`icons.svg`。 |
| 生产 fake 未显式开关（负向） | `cd backend`，`NODE_ENV=production`、fake providers、未设 `ALLOW_FAKE_AGENTS_IN_PRODUCTION`，`npm run start` | 退出码 1，抛出 `Error: 生产环境不允许使用 fake Agent（真实模型适配器尚未实现；如为明确知情的演示部署，请设置 ALLOW_FAKE_AGENTS_IN_PRODUCTION=true）`（`src/agents/index.ts:61`）。 |
| 生产 fake 显式开关（正向） | 同上并设置 `ALLOW_FAKE_AGENTS_IN_PRODUCTION=true`、`HOST=0.0.0.0`、`PORT=3999`、`COOKIE_SECURE=true`、`DATABASE_URL=postgresql://postgres@127.0.0.1:55432/diet_test`，`npm run start` | 打印 `[agents] 生产环境正在使用 fake Agent...` 警告；`后端已启动：http://0.0.0.0:3999`；端口 `0.0.0.0:3999` 监听。`GET /api/health` → `200 {"status":"ok","database":"up","agents":{"vision":"fake-vision-v1","report":"fake-report-v1","text":"fake-text-v1"}}`。 |
| 生产模式 Cookie / 图片联调 | 见 4.3 与 5.3 | 会话 Cookie 写入/恢复/刷新/清除与图片落盘/删除/丢失后确认均符合预期。 |
| Nginx 模板渲染 | 等价 `envsubst` 过滤脚本（只按 `^(BACKEND_UPSTREAM\|PORT)$` 替换），`PORT=8080`、`BACKEND_UPSTREAM=http://backend.railway.internal:3000` | 渲染结果：`listen 8080;`、`proxy_pass http://backend.railway.internal:3000;`；`$host`、`$uri`、`$remote_addr`、`$scheme`、`$server_port`、`$proxy_add_x_forwarded_for` 均原样保留；无残留 `${...}`。 |
| Nginx 配置语法 | 下载 nginx 1.28.0（Windows）到临时目录，`nginx -t` 校验渲染后的配置（上游临时改为 `http://127.0.0.1:3000`，因为本机无法解析 Railway 私有域名） | `syntax is ok`、`test is successful`，退出码 0。 |
| Nginx 对后端私有域名的启动期解析 | 同一份模板渲染为 `http://backend.railway.internal:3000` 后 `nginx -t` | 退出码 1：`host not found in upstream "backend.railway.internal"`——公网机器无法解析该私有域名，证明 Nginx 在启动时解析上游，故需先部署 backend（见 3.5）。 |
| 本地 Nginx + 生产后端端到端 | nginx 1.28.0 监听 `8088`，`root` 临时指向本机 `frontend/dist`，上游指向本机生产模式后端 `127.0.0.1:3999` | 见 8.2。 |
| 后端 API 回归（改动 `agents/index.ts` 后） | 启动测试后端 `npm run start:test`（`:3001`，Fake Agent，非 production）与测试库 `:55432`，`npm run test:api` | `[test-backend] ok: http://127.0.0.1:3001 (vision=fake-vision-v1, report=fake-report-v1, text=fake-text-v1)`；`Test Files 5 passed (5)`、`Tests 40 passed (40)`，约 8.56s。 |

### 8.2 本地 Nginx + 生产模式后端联调明细

| 请求 | 结果 |
|---|---|
| `GET /` | `200`，`Content-Type: text/html`，`Cache-Control: no-cache`，返回构建的 `index.html`（645 字节）。 |
| `GET /meals/new?date=2026-12-18&mode=photo` | `200`，`Cache-Control: no-cache`，返回 `index.html`（Vue Router history 刷新回退）。 |
| `GET /concerns/some-id/plan` | `200`，`Content-Type: text/html`，返回 `index.html`。 |
| `GET /assets/index-DAvzmrf_.css`（带 `Accept-Encoding: gzip`） | `200`，`Content-Type: text/css`，`Cache-Control: public, max-age=31536000, immutable`，`Content-Encoding: gzip`。 |
| `GET /assets/missing.js` | `404`（未回退到 `index.html`）。 |
| `GET /healthz` | `200`，`Content-Type: text/plain`，正文 `ok`。 |
| `GET /api/health` | `200`，后端 JSON `{"status":"ok","database":"up","agents":{...}}`（`/api` 路径原样保留）。 |
| `GET /api/nope` | `404`，后端 JSON `{"error":{"code":"NOT_FOUND","message":"接口不存在",...}}`（API 错误不被 SPA 回退吞掉）。 |
| `POST /api/session`（`X-Forwarded-Proto: https`） | `201`，`Set-Cookie: diet_session=...; Max-Age=2591999; Path=/; Expires=...; HttpOnly; Secure; SameSite=Lax`；带 Cookie `GET` → `200` 同一用户；再 `POST` → `200 created:false` 同一用户。 |
| `POST /api/meal-drafts`（multipart，70 字节 PNG） | `201`，`status=ready`，2 条候选；图片写入 `IMAGE_STORAGE_DIR`；`GET .../image` → `200 image/png` 70 字节；`DELETE` → `204` 且文件删除。 |

### 8.3 未执行的检查与原因

- **真实 Docker 镜像构建与容器运行**：本机没有 Docker（`docker --version` 不可用、无 Docker 安装目录），无法执行 `docker build`/`docker run`。已用与 Dockerfile 相同的命令序列（`npm ci`、`prisma:generate`、`typecheck`、`npm run build`）、模拟容器文件集、nginx 1.28.0 语法/联调替代验证；真实镜像构建仍需在 Railway 首次部署时以构建日志确认。另需注意本机 Node 为 20.20.2，镜像内为 Node 22，`npm ci`/`tsx`/Vite 在 Node 22 下的表现以构建日志为准。
- **实际 Railway 部署、私有网络与 HTTPS 域名**：需要先推送 GitHub 并在控制台操作，本轮未执行；Cookie 的 `Secure`/HTTPS 行为已在生产模式配置与代理头模拟下验证。
- **真实 Supabase 库迁移与连接**：本轮只连接本机临时测试 PostgreSQL `127.0.0.1:55432/diet_test`，没有读取或写入真实 Supabase 数据，也没有输出 `backend/.env` 的值。
- **真实模型调用**：未执行；所有 Agent 均为 Fake。
- **前端 Playwright E2E**：本轮未改前端源码，只新增容器与 Nginx 配置，未重跑 E2E（上一轮实测 6 个文件 8 条全部通过）；API 测试已重跑并通过（见 8.1）。
- **`nginx:stable-alpine` 具体小版本**：本地验证使用 nginx 1.28.0 Windows 版；模板只使用标准 `server`/`location`/`proxy_pass`/`map`/`try_files` 指令，随镜像 stable 版本更新兼容性风险低，但以 Railway 构建后的容器日志为准。

### 8.4 临时服务清理

本轮为验证临时启动了生产模式后端 `:3999`、本地 Nginx `:8088`、测试后端 `:3001` 与测试 PostgreSQL `:55432`；全部已停止并确认端口释放，原本运行的本地 PostgreSQL `:5432` 未被触碰。临时 Nginx、脚本、日志与模拟镜像文件都放在系统临时目录（`C:\Users\yan'xin'yue\AppData\Local\Temp\opencode\`），不在仓库内。

## 9. 已知边界与后续

- 真实视觉/报告/文字模型适配器仍未实现；当前 Railway 部署若开启 `ALLOW_FAKE_AGENTS_IN_PRODUCTION=true`，拍照识别、报告解读、困扰分析与计划均为固定演示结果。接入真实适配器后应移除该开关并补充对应 provider 与密钥变量。
- 迁移不在镜像内执行：`db/migrations` 位于仓库根目录，`/backend` 构建上下文不包含它；升级数据库结构需在仓库本地执行 `cd backend && npm run db:migrate`（或未来把迁移目录纳入 backend 上下文/改用迁移服务）。
- Nginx 在启动时解析 `BACKEND_UPSTREAM` 主机名，不动态重解析：backend 必须先用私有网络可达；后端服务重建或改名后需重启/重新部署 frontend。
- 图片默认写容器本地文件系统（或单副本 Volume），多副本不共享；长期多副本需改用 Supabase Storage 实现的 `ImageStore`。失败/过期草稿无后台清理任务，持久卷上可能累积孤儿图片。
- 站点必须通过 HTTPS 访问（Railway 公网域名或配置了证书的自定义域名），否则浏览器不会回存/回传 `Secure` Cookie。
- 仓库未提供 `railway.toml`/`railway.json`（Config as Code 已 deprecated，且控制台设置是最终依据）；健康检查、重启策略、Root Directory、变量与域名需按第 7 节在控制台配置。
