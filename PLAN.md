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
- 打包（`electron-builder`）已可出 `dir` 与 `win:nsis` 安装包（见 §3.2），不再"只留骨架"；自动更新/签名不在范围内。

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
│  │     ├─ main.ts          注册路由守卫（业务页准入）
│  │     ├─ router/index.ts  路由：/startup + /business/* + /service/*
│  │     ├─ router/guards.ts 守卫：真实探活不过 → 跳启动页并记住原目标
│  │     ├─ views/startup/   启动页：品牌块 + 双步骤进度 + 重试
│  │     ├─ views/business/  示意页（表格 / 地图 / 指标 / 表单）
│  │     ├─ views/service/   服务概览：三张探活卡（壳 / 服务端 / GIS）
│  │     ├─ layouts/         BusinessLayout / ServiceLayout
│  │     ├─ config/navigation.ts  两套侧栏菜单
│  │     ├─ api/runtime.ts   waitAllReady / retryBoot（两服务真实请求判定）
│  │     ├─ api/health.ts    探活：core 与 GIS 各自独立直连
│  │     ├─ api/map.ts       地图：图层列表 / 发布 TIF 文件 / 删除图层
│  │     ├─ api/desktop.ts   唯一访问 IPC 的入口
│  │     ├─ components/      TitleBar / StatusDot（原有组件）
│  │     ├─ stores/{theme,runtime}.ts  主题 / 启动状态
│  │     └─ styles/          tokens / theme / global / antd 覆写（**原样保留**）
│  └─ server/                NestJS
│     ├─ package.json        {"type":"commonjs"}
│     ├─ tsconfig.json
│     └─ src/
│        ├─ main.ts          监听 127.0.0.1:19000
│        ├─ app.module.ts
│        ├─ common/{api-exception.filter.ts,time.ts}
│        └─ modules/hello/…（自检）+ modules/map/…（TIF 发布：调 GIS REST，凭据不出服务端）
└─ services/
   └─ gis/                   geoserver-ts sidecar（产物，不参与 workspace 构建）
      ├─ server.mjs          geoserver-ts 官方 bundle
      ├─ dist/web/           管理界面 SPA（/geoserver/web，按 cwd 解析）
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
 ├─ fork  apps/server/dist/main.js        127.0.0.1:19000   （NestJS：/api/v1/hello）
 └─ spawn services/gis/server.mjs         127.0.0.1:18082   （geoserver-ts，/geoserver/…）
      ▲                                         ▲
      │ 渲染层直连两个服务（各自独立监听，互不代理）  │ 渲染层直连（对方默认 CORS: *）
 BrowserWindow ──Vite(dev 5173) / 静态文件(prod)
```

> 踩过的坑：渲染层与接口不同源（dev 是 5173，打包后是 `file://` → `Origin: null`）。
> Nest 默认不发 CORS 头时，浏览器会拦掉响应，**表现为"服务都起来了，启动页一直转圈"**。
> 因此两端都要允许跨源：core 显式 `enableCors({ origin: true })`；geoserver-ts 默认 `http.cors = { enabled: true, origins: ['*'] }`（实测回 `access-control-allow-origin: *`）。

要点：

1. **壳只做三件事**：开窗、拉两个子进程、退出时按 PID 收子进程。不做状态机。
2. **所有服务就绪后才放行业务页**（本节下方 §3.1 详述）：业务页因此不会在服务未起时发请求。
3. **端口固定** 19000 / 18082，模板文档里写死；被占用时启动页会如实报失败原因。
4. `services/gis` 默认 `127.0.0.1` 监听：其默认 `http.host` 是 `0.0.0.0`，壳启动时用 env 覆盖。

### 3.1 启动门（避免"进页面就报错"）

三层，任一层单独失效都不会把用户放进坏页面：

| 层 | 做法 | 失败表现 |
|---|---|---|
| 壳 | fork 后轮询 `GET /api/v1/hello`（400ms/次，上限 30s），状态经 IPC 推给渲染层 | 启动页显示"30s 内未就绪"+ 重试按钮 |
| 路由守卫 | 每个业务路由进入前：先等壳的权威状态（主进程探活过两服务且监听子进程退出）。**Electron 下只认壳的 `servicesReady`（server 与 gis 都 ready）**；浏览器调试无壳时用真实接口探测 `/api/v1/hello` + GIS `/health` 兜底 | 未就绪 → `/startup?to=<原目标>`。不再用渲染层探测绕过壳的 failed（否则旧进程占端口接口能通、新起的 GIS 已 failed 时会被"假就绪"放进业务页，状态胶囊 1/2 却停在任务列表） |
| 启动页 | 自己轮询，就绪后 `router.replace(原目标)`；提供重试 | 停在启动页，可重试 |

- 判定用真实业务接口而非端口：**端口通但 Nest 路由没挂好**时同样会被挡住（这正是常被忽略的窗口期）。
- 默认对全部路由生效（`meta.requiresServer !== false`），新加页面无需记得写守卫。
- GIS 也参与准入：服务端与 GIS **都就绪**才放行；GIS 产物缺失（`missing`）或进程退出（`failed`）就留在启动页并显示原因与「重试」，不会提前进入 business。
- 启动页只认**真实探测**（每 400ms 并发打两个健康接口），壳推来的状态只用于展示进度；超时 120s 后才显示失败。

### 3.2 打包（dir 与 NSIS 安装包）

| 要点 | 做法 |
|---|---|
| 服务端位置 | **留在 asar 内**（`app.getAppPath()` 下 fork）。它 require 的 fastify/@nestjs 也在 asar 内，挪到 resources 会解析不到依赖 |
| 内层 package.json | `apps/desktop/package.json`、`apps/server/package.json` 必须打进包：它们声明 `type: commonjs`，是 Node 判断 CJS/ESM 的最近依据。缺了它，asar 根 `package.json` 的 `type: module` 会让主进程被当 ESM（`exports is not defined`） |
| GIS 位置 | `extraResources` 到 `resources/gis`（自带 node_modules 与 sharp 原生模块，必须在 asar 外）；**node_modules 需单独一条 extraResources**，electron-builder 默认跳过它，漏掉 sharp 会导致 GIS 起不来 |
| 管理界面 | `resources/gis/dist/web`（`pnpm web:build` 产物，随仓库提交） |
| 图标 | 打包后读 `resources/icon.png`（asar 内不含 build/） |
| 命令 | `pnpm package:win:dir`（未封装目录，调试快）/ `pnpm package:win:nsis`（NSIS 安装包，本机约 55s，约 126 MB） |

**实测（2026-12-15）**：`pnpm package:win:nsis` → `release/win-nsis/SA Box-0.1.0-Setup.exe`（126 MB）；
静默安装 `/S /D=...`、运行已安装的 exe 后 `19000/api/v1/hello`、`18082/health`、`18082/geoserver/web` 全部 200；
静默卸载后目录/快捷方式/卸载注册项均无残留。

**踩过的坑**：

- `services/gis/package.json` 里曾有一条 `"sa-box": "file:../.."` 的错误依赖 → npm 在 `node_modules` 里生成指向项目根目录的符号链接 →
  electron-builder 把符号链接一并拷贝 → 7-Zip 扫描 `win-unpacked` 时顺着它绕回 `release/…` 无限循环，NSIS 构建卡在 `Scanning the drive`（高 CPU、零 IO）。已删除该依赖并重建 `package-lock.json`。
- 构建中断会留下孤儿 `7za` 占满 CPU；中断后先查进程再重跑。
- 环境里若残留 `ELECTRON_RUN_AS_NODE=1`，Electron 会退化成 Node（`bad option` 或 `app` undefined）——启动器里需清掉。
- 不设 `electronLanguages`：裁剪 `locales/*.pak` 会批量删除，部分沙箱/杀软会拦；要瘦身时再开。

---

### 3.3 地图模块（Mars3D）

- 渲染用 Mars3D（Cesium 底座），接入方式照 `冀北/jibei_shuzishaobing_statistics_ui`：`vite-plugin-mars3d` 官方插件（Cesium 走全局脚本 + `CESIUM_BASE_URL`；mars3d ESM import，`mars3d-cesium` external 到 `window.Cesium`）。
  - 不能直接把 `mars3d` 和 `mars3d-cesium` 一起 Rollup 打包：mars3d 要给 Cesium 命名空间挂增强方法，Rollup 的 ESM 命名空间被冻结 → `Cannot add property _mars3d_include`。
  - 本仓库是 pnpm monorepo，插件的静态拷贝按 root 下 `node_modules/` 找包会落空 → `vite.config.ts` 的 `cesiumAssets` 按绝对路径把 Cesium Build 拷到 `public/assets/mars3d-cesium`。
- 发布：`POST /api/v1/map/publish { files: [绝对路径...] }`（core，逐个校验存在与 .tif/.tiff 扩展名，坏项进 failed）→ geoserver-ts REST：建工作区 `sabox`（409 视为成功）→ 删旧 coveragestore（重发布幂等）→ `PUT .../file.geotiff` 上传 → 返回 bbox/crs；`DELETE /api/v1/map/layers/:name` → 删 coveragestore?recurse=true（404 幂等）。
- CORS：`enableCors` 必须显式包括 DELETE，否则渲染层删除会被预检拦住（`Failed to fetch`）。
- 叠加：因 GIS 只认 EPSG:4326、WmsLayer 依赖 GetCapabilities 拿不到瓦片，改为按 bbox 生成一张 WMS `GetMap` 图片，用 `ImageLayer` 贴矩形。非 4326 图层只列出不叠加。
- CSP（`apps/renderer/index.html`）：Cesium/Mars3D 需要 `script-src ... 'unsafe-eval' 'wasm-unsafe-eval' blob: 'unsafe-inline'`，`img-src` 需本机端口与 `https://*.tianditu.gov.cn`；`worker-src blob:`。少了 blob: 会在 Worker `importScripts` 处被拦，表现为地图全黑。
- 新增地图页：`views/business/map/index.vue`（左栏选文件+已选清单+发布+图层列表（显隐/定位/删除弹窗确认），右侧容器 `#sabox-map-canvas`）；native 多选文件走 preload 的 `map.selectTifFiles`（`dialog.showOpenDialog` openFile+multiSelections+filters tif/tiff，浏览器里退回手输路径）。
- 运行中掉线兜底：`App.vue` 监听壳的 boot——任一服务 failed/missing 或就绪后回落，立即 `router.replace({ name: 'startup', query: { to } })`；启动页在 Electron 下必须等 `runtime.servicesReady` 为真才放回目标（探测成功只用于点亮步骤）。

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
| **T4 前端** | 启动页（进度/重试/自动进入）+ 路由守卫 + 工作台三卡；样式沿用 tokens 与 AntD 覆写 | 先停服务再启动应用：停在启动页而非业务页；服务起来后自动进入；业务页内无请求失败；125% 缩放下不糊 |
| **T5 收尾** | README 上手说明（如何新增一个业务模块 / 新增一个第三方服务）、electron-builder 骨架 | 新人照 README 能跑起来 |

---

## 8. 模板扩展指引（写给下一个项目）

**加一个业务模块（以 `orders` 为例）**

1. 契约：`apps/server/src/modules/orders/orders.controller.ts` 内用 zod 校验入参。
2. 数据：需要库时再引入 `better-sqlite3`（Node-API 构建，跨 Electron ABI 免 rebuild）+ `drizzle-orm`，迁移放 `apps/server/drizzle`，启动时 `migrate()`。
3. 前端：`views/orders/` + `router` 加一条 —— **不用写守卫**，默认要求所有服务就绪；样式复用 `styles/tokens.scss`。

**加一个第三方服务（以某引擎为例）**

1. 产物放 `services/<name>/`（不参与 workspace 构建）。
2. `apps/desktop/src/main/index.ts` 的 `SERVICES` 常量加一条：`{ id, entry, port, env }`。
3. 前端 `api/health.ts` 加一个探针，直连该服务（前提：它本身允许跨源；不允许就在它那侧配 CORS）。

---

## 9. 已知取舍

| 项 | 现状 | 何时处理 |
|---|---|---|
| 打包 | 已实测：`pnpm package:win:nsis` 产出 126 MB 安装包并静默安装/运行/卸载通过（asar + GIS extraResources，详见 §3.2） | 已验证（2026-12-15） |
| 未签名 | 无代码签名证书，SmartScreen 会提示未知发布者 | 正式分发前配证书 |
| 日志 | 子进程 stdout 直接进主进程控制台，不落盘 | 需要排查现场问题时再加 |
| 孤儿进程 | 服务端有 stdin 看门狗（壳被强杀会自退，实测 19000 立即可复用）；**GIS 是第三方产物**，加不了同样的钩子，只杀主进程时可能残留 18082 | 需要时用 Job Object 或给 gis 产物套一层壳 |
| 端口冲突 | 固定端口，启壳前会预检 19000 并把"端口被占用"写到启动页 | 需要时再做自动改端口 |
| GIS 产物 | `services/gis/server.mjs` 由外部仓库 `pnpm bundle` 产出，管理界面来自 `pnpm web:build`（`dist/web` 随包提交）；本仓库不构建它 | 保持"消费产物"策略 |
| 托盘/单实例 | 单实例锁 + 托盘（关闭确认/最小化到托盘/菜单状态）已实现 | 已验证 |
