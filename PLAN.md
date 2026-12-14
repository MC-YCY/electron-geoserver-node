# SA Box 桌面模板 — 实施计划

> 定位变更（2026-12-14）：**从「GIS 业务应用」转为「可复用的桌面应用模板」**。
> 只保留三样东西：**现有前端样式**、**NestJS 服务端（只有一个 hello 接口）**、**geoserver-node 服务**。
> 业务代码、Java/JDK/Python 栈、旧的服务编排包全部清掉。

---

## 1. 目标与非目标

### 1.1 目标

1. 一个开箱可跑、目录清爽的 Electron + Vue 3 桌面模板，后续项目以它为起点复制。
2. 服务端只证明"能起、能通"：`GET /api/v1/hello` 返回 JSON。
3. 第三方服务（GeoServer TS 版）作为**独立子进程**接入，提供 GIS 能力的样板。
4. 前端保留已有设计语汇（tokens、AntD 覆写、标题栏、主题），业务页全部移除。
5. 零自研构建脚本：只有 `tsc` + `vite` + `electron`，构建链一眼看懂。

### 1.2 非目标

- 不做用户/权限、数据库、业务模型（工程/杆塔/分组/识别一律删除）。
- 不做 Java / JDK / MySQL / Redis / Maven / Python 相关任何内容。
- 不做完整服务状态机/日志尾读/诊断导出（模板层不引入这些复杂度）。
- 打包（`electron-builder`）只保留配置骨架，安装版验收放到接入第一个真实项目时再做。

---

## 2. 目标目录

```text
sa-box/
├─ package.json              根脚本：dev / build / typecheck / package（无 scripts/ 目录）
├─ pnpm-workspace.yaml       apps/*
├─ tsconfig.base.json        只留通用 compilerOptions（不再有 paths 别名）
├─ vitest.config.ts          只扫 apps/**
├─ electron-builder.yml      打包骨架（asar + 两个 extraResources）
├─ README.md                 上手说明
├─ PLAN.md                   本文件
├─ apps/
│  ├─ desktop/               Electron 壳
│  │  ├─ package.json        {"type":"commonjs"} —— 让 tsc 产物能被 electron 直接跑
│  │  ├─ tsconfig.json       outDir dist，main/preload 两个入口
│  │  └─ src/
│  │     ├─ main/index.ts    窗口 + 子进程管理 + 生命周期（约 150 行）
│  │     └─ preload/index.ts 最小桥：appInfo / openExternal / 窗口控制
│  ├─ renderer/              Vue 3 + Ant Design Vue
│  │  ├─ index.html
│  │  ├─ vite.config.ts
│  │  ├─ tsconfig.json
│  │  └─ src/
│  │     ├─ App.vue          标题栏 + 路由出口
│  │     ├─ main.ts
│  │     ├─ router/index.ts  单路由 `/`
│  │     ├─ views/home/index.vue   三个状态卡：壳 / 服务端 / GIS
│  │     ├─ api/health.ts    fetch 探活（直连 HTTP，不走 IPC）
│  │     ├─ components/      TitleBar / StatusDot / WindowIcon（原有组件）
│  │     ├─ stores/theme.ts  主题切换（原有）
│  │     └─ styles/          tokens / theme / global / antd 覆写（**原样保留**）
│  └─ server/                NestJS
│     ├─ package.json        {"type":"commonjs"}
│     ├─ tsconfig.json
│     └─ src/
│        ├─ main.ts          监听 127.0.0.1:19000
│        ├─ app.module.ts
│        ├─ common/api-exception.filter.ts
│        └─ modules/hello/{hello.module.ts,hello.controller.ts}
└─ services/
   └─ gis/                   geoserver-ts sidecar（产物，不参与 workspace 构建）
      ├─ server.mjs          geoserver-ts 官方 bundle
      ├─ package.json        只声明 sharp
      ├─ VERSION             来源版本 + git 短哈希
      └─ README.md           如何同步/启动/端口约束
```

**为什么还要 `apps/*/package.json` 与 `services/gis`：**

- `type: commonjs` 让 `tsc` 直出的 `.js` 能被 electron / node 按 CJS 加载（根 `package.json` 是 ESM）。
- `services/gis` 是第三方产物，既不进 workspace 也不参与编译，只被壳当子进程拉起。

---

## 3. 运行时拓扑

```text
Electron 主进程
 ├─ fork  apps/server/dist/main.js        127.0.0.1:19000   （NestJS，/api/v1/hello）
 └─ spawn services/gis/server.mjs         127.0.0.1:18082   （geoserver-ts，/geoserver/…）
      ▲
      │ 渲染层直接 fetch 两个端口探活（不经 IPC）
 BrowserWindow ──Vite(dev 5173) / 静态文件(prod)
```

要点：

1. **壳只做三件事**：开窗、拉两个子进程、退出时按 PID 收子进程。不做状态机。
2. **探活交给前端**：`api/health.ts` 直接 `fetch`，谁没起来就显示谁的卡片是红的 —— 少一层 IPC 契约。
3. **端口固定** 19000 / 18082，模板文档里写死；被占用时前端卡片显示失败原因（不做自动改端口，模板不需要）。
4. `services/gis` 默认 `127.0.0.1` 监听：其默认 `http.host` 是 `0.0.0.0`，壳启动时用 env 覆盖。

---

## 4. 服务端功能（就这一个）

```http
GET /api/v1/hello
200 {"message":"hello from SA Box core","version":"0.1.0","time":"2026-12-14 15:00:00"}
```

- 只证明：进程起得来、端口通、JSON 序列化与错误体格式可用。
- 统一错误体保留（`{code,message,details?}`），因为模板项目一定会用到。
- **不接数据库**：`drizzle`、`better-sqlite3`、`exceljs` 等依赖与代码一并删除。

---

## 5. 构建与开发（无自研脚本）

| 命令 | 实际执行 |
|---|---|
| `pnpm dev` | `concurrently` 起 Vite + `wait-on` 等到 5173 再 `electron .` |
| `pnpm dev:desktop` | 两个 `tsc` 编译 + `electron .`（配 `pnpm dev:renderer` 单开也行） |
| `pnpm build` | `tsc`(server) → `tsc`(desktop) → `vite build` |
| `pnpm typecheck` | 两个 `tsc --noEmit` + `vue-tsc --noEmit` |
| `pnpm gis:install` | `npm install --prefix services/gis --omit=dev`（只装 sharp） |

**为什么删掉 `scripts/`**

原 `scripts/*.mjs` 存在的原因是 esbuild 打包主进程 + 自定义 dev 编排。现在改用 `tsc` 直出 + 标准工具（`concurrently`、`wait-on`），构建链只剩三个命令，可读性对模板更重要。

**为什么主进程也用 tsc 而不是 esbuild**：P0 已实测 esbuild 打包 Nest 会丢 `design:paramtypes`、且在 `@Module({imports})` 处拿到 `undefined`；壳侧虽然没这问题，但两条构建链没意义，统一 tsc。

---

## 6. 清理清单

| 删除 | 原因 |
|---|---|
| `packages/`（shared / port / config / health / log / service-manager） | 6 个包是旧架构的服务编排实现，模板不需要状态机与日志尾读 |
| `scripts/`（dev / build-main / esbuild-config / clean-release / sync-gis / build-sqlite-schema） | 改用标准命令；`sync-gis` 逻辑写进 `services/gis/README.md` |
| `docs/`（旧重构方案 + P0 报告 + sqlite 迁移） | 描述的是已放弃的业务重构路线 |
| `vendor/` | 内容（gis bundle）迁到 `services/gis`，目录语义更直白 |
| `apps/server/src/db/**`、`modules/project/**`、`modules/system/**`、契约包 | 业务与数据库代码 |
| `apps/desktop/src/main/{ipc,paths,secrets,tray,audit,diagnostics-export,icon}.ts` | 旧服务编排的 544 行 IPC 与配套能力 |
| `apps/renderer/src/{views/business,views/service,views/startup,router/modules,config,api/desktop.ts,stores/{app,services},layouts,components/SideNav,…}` | 业务页与服务控制台；只留标题栏、状态点、主题、样式 |
| 依赖：`drizzle-orm`、`drizzle-kit`、`better-sqlite3`、`@types/better-sqlite3`、`exceljs`、`echarts`、`fflate` | 随业务/图表一起移除（模板保留 AntD + Vue 即可） |

---

## 7. 实施步骤与验收

| 步骤 | 内容 | 验收 |
|---|---|---|
| **T1 骨架** | 删除上表目录与业务代码；建 `apps/{desktop,renderer,server}` 最小实现 + `services/gis` | `pnpm typecheck` 通过；目录与 §2 一致 |
| **T2 服务端** | NestJS 单模块：`/api/v1/hello` + 统一错误体 | `node apps/server/dist/main.js` 后 `curl` 返回 200 与预期 JSON |
| **T3 壳** | 主进程 fork server、spawn gis、按 PID 收尾；preload 三方法；窗口无边框 + 标题栏 | `electron .` 能开窗、子进程随退出清理（用任务管理器/`tasklist` 确认无残留） |
| **T4 前端** | 单页三卡：壳信息 / server hello / gis health；样式沿用 tokens 与 AntD 覆写 | 起停 server 或 gis，卡片状态随之变化；125% 缩放下不糊 |
| **T5 收尾** | README 上手说明（如何新增一个业务模块 / 新增一个第三方服务）、electron-builder 骨架 | 新人照 README 能跑起来 |

---

## 8. 模板扩展指引（写给下一个项目）

**加一个业务模块（以 `orders` 为例）**

1. 契约：`apps/server/src/modules/orders/orders.controller.ts` 内用 zod 校验入参。
2. 数据：需要库时再引入 `better-sqlite3`（Node-API 构建，跨 Electron ABI 免 rebuild）+ `drizzle-orm`，迁移放 `apps/server/drizzle`，启动时 `migrate()`。
3. 前端：`views/orders/` + `router` 加一条；样式直接复用 `styles/tokens.scss` 的变量。

**加一个第三方服务（以某引擎为例）**

1. 产物放 `services/<name>/`（不参与 workspace 构建）。
2. `apps/desktop/src/main/index.ts` 的 `SERVICES` 常量加一条：`{ id, entry, port, env }`。
3. 前端 `api/health.ts` 加一个探针，标题栏/卡片自动显示。

---

## 9. 已知取舍

| 项 | 现状 | 何时处理 |
|---|---|---|
| 打包 | `electron-builder.yml` 有骨架，但 server 的 `node_modules` 收集与 `asarUnpack` 未验证 | 接入第一个真实项目时 |
| 日志 | 子进程 stdout 直接进主进程控制台，不落盘 | 需要排查现场问题时再加 |
| 端口冲突 | 固定端口，冲突即失败并显示原因 | 需要时再做自动改端口 |
| GIS 产物 | `services/gis/server.mjs` 由外部仓库 `pnpm bundle` 产出，本仓库不构建它 | 保持"消费产物"策略 |
| 托盘/单实例 | 未实现 | 按需加 |
