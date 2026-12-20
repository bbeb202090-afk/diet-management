# 前端

Vue 3 + TypeScript + Vite，页面入口为 `src/App.vue`。

## 开发

```powershell
npm install
npm run dev
```

默认访问 `http://127.0.0.1:5173`，`/api` 代理到 `http://127.0.0.1:3000`。

后端不在 3000 时：

```powershell
$env:VITE_API_TARGET='http://127.0.0.1:3001'
npm run dev
```

## 构建

```powershell
npm run build
```

`vue-tsc -b` 先做类型检查，然后由 Vite 输出到 `dist/`。生产环境使用相对路径 `/api`，由同域反向代理转发。

## 主要文件

| 文件 | 说明 |
|---|---|
| `src/App.vue` | 日期导航、当天汇总、列表与表单组合 |
| `src/components/MealForm.vue` | 多明细编辑、提交禁用、字段错误回填 |
| `src/components/MealList.vue` | 餐次、份量和营养展示 |
| `src/api/meals.ts` | 会话/食物/餐食请求与类型 |
| `src/utils/date.ts` | 本地日期、时间组合和格式化 |
