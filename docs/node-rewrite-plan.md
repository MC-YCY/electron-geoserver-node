# 去 Java 栈重构实施方案（Node + TypeScript 全栈）

> 目标分支：`node-rewrite`
> 现状基线：Electron 45 + Vue 3 + Ant Design Vue 壳，托管 MySQL 8 / Redis 5 / RuoYi(gis-service.jar + JDK8) / GeoServer 2.21(JAR + JDK8) 四个服务，`services/` 合计 **963 MB**。
> 本文既是设计决策记录，也是可执行的实施清单。每阶段末尾的「验收」是完成判据，未通过不进下一阶段。

---

## 0. 摘要

| 项 | 现状 | 目标 |
|---|---|---|
| 运行时 | JDK8 ×2 + Node | 仅 Node（Electron 内置） |
| 外部服务 | 4 个（mysql / redis / ruoyi / geoserver） | 3 个 Node 进程（core / gis / ai，ai 可选） |
| 数据库 | SQLite（RuoYi 侧）+ 遗留在包内的 MySQL | SQLite 单文件 `userdata/data/app.db` |
| 业务后端 | RuoYi 3.8.9 + gis-ai（Java，约 1900 行核心业务） | NestJS 11 + Drizzle（TS 全量重写） |
| 影像服务 | GeoServer 2.21（Java） | geoserver-ts（TypeScript） |
| 缓存 | Redis（已改进程内实现） | 直接去掉该层 |
| 安装包 | 339 MB / 解包 632 MB | 目标 **≤ 150 MB** |
| 工时 | — | 约 24 人日（P0–P7） |

**保留**：Electron 壳骨架、`packages/{shared,port-manager,config-manager,health-check,log-manager,service-manager}` 六个包的机制与测试、前端设计 Token 与布局、`--self-test` / `--capture-ui` 自检能力。
**抛弃**：`services/` 全部产物、RuoYi 的 `sys_*` 19 张表与用户权限体系、MySQL / Redis / JDK / Maven 相关全部代码路径。
**范围调整（2026-12-14，用户决定）**：**智能识别（识别任务 / 并发池 / WS 进度 / Python 推理）本期不做**。

| 处置项 | 说明 |
|---|---|
| `biz_identify_task` / `biz_identify_result` / `biz_tower_identify_state` | 表结构保留占位（不建 API、不写数据），要删时一条迁移即可去掉 |
| `vendor/ai/ai-service.exe` | 保留产物但**不接编排、不随包分发**（`ai` 服务默认 `not-installed`） |
| 前端「识别」页面 | 不做；影像只用于发布与预览 |
| 计划中 D6（IdentifyEngine）与 P3-③ | 标记为延期，不阻塞其余阶段 |

> **P0 状态（2026-12-14）**：7 项中 6 项通过、1 项部分通过（Electron 内 WebGL 待 P6 首图页一并验）。
> 结论与偏差见 `docs/spikes/p0-report.md`，本文 §7.1 / D2 / D5 / §10.3 / §11 / §14 已按实测修正。
> 其中一条原风险被推翻：**better-sqlite3 13.x 是 Node-API 构建，Electron ABI 150 下直接可用，无需 rebuild**。

---

## 1. 范围与非目标

### 1.1 范围内

1. 业务后端用 TypeScript 重写：工程、分组、分组影像、杆塔、识别任务、识别结果、杆塔识别状态。
2. 影像服务替换为 geoserver-ts，保留「按分组隔离 workspace + 只引用不拷贝 TIF + WMS 出图」的既有语义。
3. 桌面壳服务编排由 4 服务收窄为 core / gis / ai。
4. 前端业务页由示例数据改为真实 API；新增 mars3d 三维地图。
5. 打包链路重写，删除 `services/`，体积与首启行为重新验收。

### 1.2 非目标

- **不做**用户/角色/菜单/部门/数据权限（单机单用户；操作人取设置里的昵称，缺省取系统用户名）。
- **不做**旧 MySQL 数据迁移（库已不存在）；旧 `gis.db` 的**业务数据**提供一次性导入工具，但默认不执行。
- **不做**多实例 / 多用户并发优化（SQLite 单写者足够）。
- **不改** AI 模型与推理实现（Python `ai-service.exe` 原样保留，仅换调用方）。
- **不保留** RuoYi 代码生成器、定时任务、缓存监控等运维面。

---

## 2. 现状盘点与处置

### 2.1 桌面壳（TS）

| 位置 | 现状 | 处置 |
|---|---|---|
| `packages/shared/src/types.ts` | `ServiceId = 'mysql' \| 'redis' \| 'ruoyi' \| 'geoserver'` | 收窄为 `'core' \| 'gis' \| 'ai'` |
| `packages/service-manager/src/definitions.ts` | 4 服务元信息与依赖拓扑 | 重写为 3 条定义，依赖清空、同层并行 |
| `packages/service-manager/src/supervisor.ts` | mysql/redis 探针、首启初始化分支 | 删专用分支，全部走 http/tcp 通用探针 |
| `packages/config-manager/src/defaults.ts` | 端口/可执行/启动参数、MySQL 密码常量 | 重写：core/gis/ai 三段 + `schemaVersion: 3` |
| `packages/{port,health,log}-manager` | 通用能力，含单测 | **保留**，不改契约 |
| `apps/desktop/src/main/*` | 窗口/托盘/IPC/paths/secrets/诊断 | 保留骨架，改服务清单与目录 |
| `apps/renderer/**` | 服务控制台真实逻辑 + 业务页示例数据 | 控制台减配；业务页重写 |

### 2.2 Java 业务后端（需 1:1 搬到 TS）

| 文件 | 行数 | 职责 | TS 落点 |
|---|---|---|---|
| `IdentifyServiceImpl.java` | 525 | 识别任务编排、线程池、进度 WS、结果 upsert | `modules/identify/*` |
| `ProjectGroupServiceImpl.java` | 500 | 分组 CRUD、TIF 排序、发布/回读 | `modules/group/*` + `modules/gis/*` |
| `ProjectServiceImpl.java` | 206 | 工程 CRUD、杆塔 Excel 导入 | `modules/project/*` + `modules/tower/*` |
| `GeoServerClient.java` | 327 | REST：workspace/store/coverage/bbox/删除 | `modules/gis/geoserver.client.ts`（≈150 行） |
| `PythonIdentifyClient.java` | 178 | 调 Python `/api/identify` | `modules/ai/identify.engine.ts` |
| `IdentifyWebSocketHandler.java` | 177 | 进度广播 | `modules/identify/identify.gateway.ts` |

### 2.3 数据表

| 来源 | 表 | 处置 |
|---|---|---|
| `biz_project.sql` | `biz_project` / `biz_project_tower` / `biz_project_group` / `biz_project_group_tif` / `biz_identify_task` / `biz_identify_result` / `biz_tower_identify_state` | **7 张全保留**，语义不变 |
| `ry_20240629.sql` | `sys_user` 等 19 张 | **全删** |
| `quartz.sql` | `QRTZ_*` 11 张 | 从未建表，忽略 |
| 新增 | `app_setting`（K/V 设置）、`schema_migrations`（Drizzle 管理） | 新增 |

---

## 3. 目标架构

进程模型（推荐形态，P0 校验后可微调）：

```text
┌──────────────────────────── Electron 主进程（壳） ────────────────────────────┐
│ window / tray / IPC 白名单 / paths / secrets / 诊断导出 / 日志尾读             │
│ ServiceManager：状态机 + 端口探测 + 健康检查 + 进程树停止 + 自动重启           │
└───────┬────────────────────┬───────────────────────┬──────────────────────────┘
        │ fork               │ spawn                 │ spawn（可选）
┌───────▼─────────┐  ┌───────▼──────────┐   ┌────────▼─────────┐
│ core 进程       │  │ gis 进程         │   │ ai 进程          │
│ NestJS(Fastify) │  │ geoserver-ts     │   │ ai-service.exe   │
│ 业务 API        │──▶│ REST/WMS/WMTS    │◀──│ ONNX 推理        │
│ 静态托管前端    │  │ 127.0.0.1:18082  │   │ 127.0.0.1:18000  │
│ 127.0.0.1:19000 │  └──────────────────┘   └──────────────────┘
│ WS /ws/identify │
└───────┬─────────┘
        │
   app.db (SQLite) + userdata/data/{gis,uploads}
```

要点：

1. **三个进程都用 Node**，没有 JVM；`ServiceManager` 保留原有机制（这套代码有单测，值得留）。
2. **core 单独起 gis、ai** 是备选；默认由壳统一托管，好处是服务控制台的状态/日志/端口是"真探测"，与现有 UX 一致。
3. 渲染层不再用 `file://` 加载页面，改为 `loadURL('http://127.0.0.1:19000')`：Cesium Worker、WMS 跨端口、字体全部同源，省掉一堆协议与 CORS 兼容问题。
4. 端口沿用现状，避免用户机器上防火墙规则与习惯错位：core 19000、gis 18082、ai 18000。

### 3.1 目录与数据

```text
userdata/
├─ config/
│  ├─ app.config.json          窗口、主题、关闭行为、服务开关
│  ├─ services.config.json     core/gis/ai 的可执行、端口、参数、模式
│  └─ secrets.json             GIS 管理凭据（safeStorage 加密）
├─ data/
│  ├─ app.db (+ -wal / -shm)   业务库
│  ├─ gis/                     geoserver-ts 数据目录（catalog、瓦片缓存、日志）
│  └─ uploads/                 用户选择的 Excel / TIF 索引（只记路径不拷贝）
├─ logs/  desktop.log  core.log  gis.log  ai.log
├─ backups/  temp/  diagnostics/
```

### 3.2 仓库结构

```text
apps/
  desktop/            Electron 主进程 + preload（保留，改服务清单）
  renderer/           Vue 3 页面（保留样式，重写业务页）
  server/             新增：NestJS core 进程
    src/
      main.ts                  bootstrap（端口、日志、优雅关闭、迁移前置）
      db/                      schema.ts / database.module.ts / migrate.ts
      modules/{project,group,tower,identify,gis,ai,system}/
      common/                  filters / interceptors / zod pipe / errors
packages/
  contracts/          新增：zod schema + DTO + 错误码 + API 类型（前后端共享）
  {shared,port-manager,config-manager,health-check,log-manager,service-manager}/
vendor/
  gis/                新增：geoserver-ts 构建产物（dist/server.mjs + package.json）
```

`vendor/gis` 的来源与同步方式见 D5。

---

## 4. 架构决策记录

### D1 服务端框架：NestJS 11 + Fastify 平台

- 决策：`@nestjs/platform-fastify`，业务分层（module / controller / service / repository）。
- 理由：用户选定 NestJS；Fastify 平台与 geoserver-ts 同引擎，性能与插件生态一致；Nest 的模块化适合本项目的 6 个业务域。
- 备选：纯 Fastify（更轻，但缺少依赖注入与模块边界，业务域一多就散）。
- 代价：启动多一层容器约 20–40 ms，可接受。

### D2 ORM：Drizzle ORM（稳定版）+ better-sqlite3

- 决策：`drizzle-orm` + `drizzle-kit` 生成 SQL 迁移，`better-sqlite3` 作驱动；Nest 侧用一个 `DatabaseModule` 提供 `db` 实例（约 40 行，无 `@InjectRepository` 心智）。
- 理由：
  1. **迁移文件是纯 SQL**，可随包发布并在启动时用 `migrate()` 执行 —— 桌面端必须离线迁移，这一点胜过 Prisma（运行时需要 CLI/引擎）与 TypeORM（SQLite ALTER 限制要人工审 SQL）。
  2. 类型安全接近 Prisma，体积远小于 Prisma Client + 引擎。
  3. 7 张表的规模不值得引入 Prisma 的 schema 生成物与 engine 路径管理。
- **P0 结论（推翻原风险）**：`better-sqlite3@13.2.0` 已改为 **Node-API** 构建（`prebuilds/<platform>-<arch>.node` 含 `napi_` 符号、无 `NODE_MODULE_VERSION`），同一份 prebuild 在 Node 22（ABI 127）与 Electron 45（ABI 150）下都能加载 → **不需要 `@electron/rebuild` / `install-app-deps`**。
  唯一要求：`.node` 必须 `asarUnpack`（asar 内无法 `dlopen`）。
- **P0 判定项（已解除）**：Drizzle 的 `node:sqlite` 驱动目前仅在 v1 RC；由于"零原生依赖"已不再是必需（N-API 已消解 ABI 风险），**维持稳定版 + better-sqlite3**，等 v1 转正再评估。
- 备选：TypeORM（NestJS 原生集成最省心，但更重、SQLite 迁移坑多）；Prisma 7（迁移体验最好，但打包链路最复杂）。

### D3 数据一致性：单写者同步驱动 + WAL

- SQLite 单写者，`better-sqlite3` 是同步 API，事务内不会交错 → 天然串行，无需应用层锁。
- 连接参数：`journal_mode=WAL`、`busy_timeout=5000`、`synchronous=NORMAL`、`foreign_keys=ON`。
- 识别任务并发池的写库发生在 `db.transaction()` 内，逐塔提交，避免长事务阻塞 UI 查询。

### D4 前后端通信：业务走 HTTP，IPC 只留桌面能力

- 业务数据：`http://127.0.0.1:19000/api/v1/**`，渲染层用 `fetch` + `packages/contracts` 的 zod 校验响应。
- IPC 保留：窗口控制、托盘、服务启停、端口占用、日志、诊断导出、文件/目录选择、打开外部链接。
- 理由：契约可测、可在浏览器调试、未来可直接出 Web 版；避免把领域逻辑堆进 IPC 白名单。
- 响应约定：成功用 2xx + 裸 JSON；失败用 4xx/5xx + `{ code, message, details? }`（偏离 RuoYi 的 `{code,msg,data}`，因为前端是重写的，不必背历史包袱）。

### D5 GIS 集成：geoserver-ts 作为独立子进程（HTTP 契约）

- 决策：消费 geoserver-ts 的官方 bundle 产物 `dist/server.mjs`，放到 `vendor/gis/`，由壳作为 `gis` 服务拉起；core 通过 REST 客户端与之交互。
- 理由：
  1. 现有 `GeoServerClient.java` 本质就是 REST 客户端，327 行可平移到 ≈150 行 TS，风险最低。
  2. 崩溃隔离：栅格渲染吃内存/CPU，隔离后崩了不影响业务 API，`ServiceManager` 重启即可。
  3. 升级 = 换一个产物目录，不需要动本仓库依赖树（对方 45 个包 + 巨型 workspace）。
  4. 对方已有完整测试与 `pnpm bundle`，直接复用其发布节奏。
- 启动配置（P0 已核实键名与实际行为）：
  - `GEOSERVER_TS_DATA_DIR=<userdata>/data/gis`
  - `GEOSERVER_TS_CONFIG=<userdata>/config/gis.config.json`
  - `GEOSERVER_TS__HTTP__PORT=18082`、`GEOSERVER_TS__HTTP__HOST=127.0.0.1`（env 可用）
  - **`publicUrl` 不能用 env 设置**：环境变量按 `__` 分段后小写化，匹配不到 camelCase 键；只能写进 `config.json`
  - **注意**：其默认 `http.host` 是 `0.0.0.0`，必须显式改 `127.0.0.1`。
- 管理鉴权：其默认口令是公开的 `admin/geoserver`（仅打印告警）。首启生成随机口令写入 `secrets.json`（safeStorage），并通过 `config.json` 种子或 `POST /rest/security/...` 改掉；不向渲染层暴露。
- **P0 已验证**：`coveragestore` 的 `url` 必须是**纯绝对路径**（`file:` URL 会被解析成 `/D:/...` 而打不开文件）；`POST coverages` 不会建图层，须显式 `POST /rest/layers`；`coverage.json` 不返回 `latLonBoundingBox`，bbox/CRS 由 core 用 `geotiff` 解析后写入。详见 `docs/spikes/p0-report.md`。
- 备选：同进程内嵌（省一个进程，但需把它的 45 个包打进 core bundle，且一个崩溃全挂）；源码并入 monorepo（联调最爽，仓库复杂度失控）。

### D6 AI 识别：保留 Python sidecar，抽接口

- `ai-service.exe`（PyInstaller 单文件 52 MB）原样保留，端口 18000。
- core 定义 `IdentifyEngine` 接口（`identify(params): Promise<IdentifyOutput>`），Python 实现放 `modules/ai`；将来换 `onnxruntime-node` 只加一个实现。
- 契约不变：请求 `{towerName, longitude, latitude, wmsUrl, layers, radius, size, threshold}`，返回 `{features, area, maxConfidence, bbox, processingMs}`。因此 Python 侧**零改动**。
- 模型文件需随包（当前 `services/python/models/` 只有 README）：P0 确认模型来源与体积，未就绪则 `ai` 服务默认 `disabled`，识别功能在 UI 显式提示"AI 服务未安装"。

### D7 前端地图：mars3d（Cesium）+ 本地静态资源

- `pnpm add mars3d mars3d-cesium @turf/turf` + `vite-plugin-mars3d`（自动处理 `CESIUM_BASE_URL` 与 `Workers/Assets/Widgets/ThirdParty` 拷贝）。
- **P0 已实测**（3.12.3 / mars3d-cesium 1.148.0 / vite-plugin-mars3d 4.3.1 / Vite 7.3.8）两处必配：
  1. CSS 在包根：`import 'mars3d/mars3d.css'`（3.12 起没有 `dist/`）。
  2. 插件会把自身包路径**追加**进 `build.commonjsOptions.include`；不显式写 `/node_modules/` 时默认值被替换，`@turf/*` 的 CJS 依赖报 `default is not exported`。修法：`build.commonjsOptions = { include: [/node_modules/] }`。
- 插件默认注入 `/assets/mars3d-cesium/Cesium.js` 全局脚本 + `window.CESIUM_BASE_URL`，静态资源实测 **14 MB**。
  P6 需二选一：`mars3dPlugin({ useExternal: true })`（推荐，bundle 只留业务代码）或自行拷资源后 ESM 引入。
- 因为渲染层由 core 以 HTTP 提供，Cesium 静态资源走 `/assets/mars3d-cesium/**` 同源路径，**不使用 `file://`**（避免 Worker/CORS/MIME 三类坑）。
- 图层：
  - 影像：`mars3d.layer.WmsLayer({ url: 'http://127.0.0.1:18082/geoserver/{ws}/wms', layers: 'ws:layer' })`
  - 底图（可选）：`WmtsLayer` 指向 geoserver-ts 的 `GoogleMapsCompatible` 网格集
  - 结果面：`GeoJsonLayer` 直接吃 `biz_identify_result.geojson`
  - 杆塔点位：`GraphicLayer` + 分类图标（未识别/有结果/无结果/失败四色，与状态语义一致）
- 场景模式：默认 3D，提供 2D 切换（`scene.mode`）；识别窗口只有 200–300 m，3D 下相机高度需按 bbox 自动定位。
- **授权提醒**：mars3d 为 Apache-2.0 + 免费版附加条款，免费版**必须保留页面 Logo 与 F12 版权信息**；交付件若要去标识需购买商业授权（按大版本）。这一点要在立项时确认，否则影响交付合规。

### D8 鉴权：不做

- 删除全部登录/令牌/权限代码，业务 API 只监听 `127.0.0.1`（并校验 `Origin`/`Host`，防本机其它页面越权访问）。
- 操作人：`app_setting.operator_name`，缺省取 `os.userInfo().username`。

### D9 校验与契约：zod 单一来源

- `packages/contracts` 定义 zod schema；前端用于响应校验与表单校验，后端用 `nestjs-zod` 生成 DTO + OpenAPI。
- 好处：一处定义、两端复用，避免 Java 侧 DTO 与前端 TS 类型各写一份的漂移。

### D10 构建与打包

- core：**tsc 直出 CJS**（`apps/server/dist/apps/server/src/main.js`，`apps/server/package.json` 声明 `type: commonjs`），运行时依赖 `node_modules`。
  - 试过 esbuild 打包，**放弃**：① Nest 的 DI 需要 `emitDecoratorMetadata` 生成的 `design:paramtypes`，esbuild 不支持，只能 tsc 生成后再打第二遍；② 第二遍把 tsc 的 CJS 产物再 bundle 时，`@Module({ imports: [X] })` 里的 `X` 在求值时为 `undefined`（esbuild 的 CJS 图求值顺序与 Node 的 require 缓存语义不一致，Nest 这种带循环引用的模块树必踩），实测报 `Reflect.getMetadata` 拿到非对象。
  - 影响：P7 打包必须收 `node_modules`（Nest 全家桶纯 JS，体积可控）；`.node`（better-sqlite3 prebuilds、sharp）走 `asarUnpack`，N-API 构建下**不需要 rebuild**。
- gis：直接拷 `vendor/gis/`（其官方 bundle 已含依赖，原生模块同样外置）。
- renderer：Vite 构建，产物由 core 作为静态目录托管（同时进 asar，供 core 读取）。
- 迁移文件：`drizzle/**` 拷进包内，`migrate()` 用绝对路径定位。

---

## 5. 数据层

### 5.1 表结构（Drizzle schema 要点）

沿用 `biz_project.sql` 的字段语义，类型按 SQLite 落地：

| MySQL 类型 | SQLite / Drizzle | 说明 |
|---|---|---|
| `bigint auto_increment` | `integer().primaryKey({ autoIncrement: true })` | 主键 |
| `varchar(n)` | `text()` | 长度仅在 DTO 校验 |
| `datetime` | `text()` | 统一 `yyyy-MM-dd HH:mm:ss`（本地时间） |
| `decimal(15,9)` | `real()` | 经纬度 9 位小数，`real` 双精度足够 |
| `decimal(16,2)` / `decimal(8,4)` | `real()` | 面积 / 置信度 |
| `tinyint(1)` | `integer({ mode: 'boolean' })` | `editable` / `edited` |
| `longtext`（geojson） | `text({ mode: 'json' })` | 直接存取对象 |

索引必须保留（业务语义依赖）：

| 表 | 索引 |
|---|---|
| `biz_project` | `UNIQUE(project_code)`、`INDEX(project_name)` |
| `biz_project_tower` | `INDEX(project_id)`、`INDEX(tower_name)` |
| `biz_project_group` | `INDEX(project_id)` |
| `biz_project_group_tif` | `INDEX(group_id)` |
| `biz_identify_task` | `INDEX(project_id)` |
| `biz_identify_result` | `UNIQUE(task_id, tower_id)`、`INDEX(tower_id, category)`、`INDEX(project_id, group_id, category)` |
| `biz_tower_identify_state` | `UNIQUE(tower_id, category)`、`INDEX(group_id)`、`INDEX(project_id, category)` |

`biz_tower_identify_state` 的 `UNIQUE(tower_id, category)` 是 upsert 的唯一依据，必须建对，否则识别状态会重复堆积。

### 5.2 迁移

```text
apps/server/drizzle/
  0000_init.sql            7 张业务表 + app_setting
  meta/_journal.json       drizzle-kit 生成
```

启动顺序（`main.ts`）：

1. 解析数据目录（来自壳注入的 `--data-dir`，不读 `process.cwd()`）。
2. 打开 SQLite → `PRAGMA journal_mode=WAL` 等。
3. `migrate(db, { migrationsFolder })`（幂等，失败即退出 → core 变 `failed`，控制台可见）。
4. 写入/校验 `app_setting` 默认值。
5. `app.listen()`。

### 5.3 旧数据导入（可选工具）

`scripts/import-legacy.ts`：读旧 `userdata/data/ruoyi/gis.db` 的 `biz_*` 7 表 → 按字段映射写新库 → 校验行数与 `state` 分布 → 打印差异报告。默认不执行，仅在需要保留客户端历史数据时手工运行。

---

## 6. API 契约

前缀 `/api/v1`，全部 JSON；查询列表统一 `?page=&pageSize=&keyword=`。

| 方法 | 路径 | 说明 | 对应 Java |
|---|---|---|---|
| GET | `/projects` | 工程分页列表（含杆塔数、分组数） | `GET /business/project/list` |
| POST | `/projects` | 新建工程；`towerFilePath` 或 `towerFile` 二选一 | `POST /business/project` |
| POST | `/projects/import` | 上传 Excel（multipart） | `POST /business/project/importData` |
| GET | `/projects/:id` | 详情 | `GET /business/project/{id}` |
| DELETE | `/projects/:id` | 删除（连带分组、影像、结果，并清理 GIS workspace） | `DELETE /business/project/{ids}` |
| GET | `/projects/:id/towers` | 杆塔列表（分页 + 状态筛选） | `GET /business/project/tower/list` |
| GET | `/projects/:id/groups` | 分组列表（含 TIF 数、发布状态） | `GET /business/group/list` |
| POST | `/groups` | 新建分组 | `POST /business/group` |
| PUT | `/groups/:id/tifs/order` | 调整图层顺序 | `PUT /business/group/{id}/tif-order` |
| POST | `/groups/:id/tifs` | 追加 TIF 并发布 | `POST /business/group/{id}/tifs` |
| DELETE | `/groups/:id` | 删除分组（清理 workspace） | `DELETE /business/group/{ids}` |
| POST | `/identify/tasks` | 提交识别任务 → `202 { taskId }` | `POST /business/identify/submit` |
| GET | `/identify/tasks/:id` | 任务进度 | `GET /business/identify/task/{id}` |
| GET | `/identify/results` | 结果列表（project/group/category 过滤） | `GET /business/identify/result/list` |
| PUT | `/identify/results/:id` | 人工编辑 GeoJSON / 面积 → `edited=1` | `PUT /business/identify/result/{id}` |
| POST | `/identify/results` | 手动标注 | `POST /business/identify/result` |
| DELETE | `/identify/results/:id` | 删除结果并回落状态 | `DELETE /business/identify/result/{id}` |
| GET | `/system/health` | 自身健康 + 依赖（gis/ai）状态 | — |
| GET | `/system/settings` · PUT | 操作人昵称等 | — |

WebSocket：`ws://127.0.0.1:19000/ws/identify`

```jsonc
{ "type": "task.progress", "taskId": 12, "done": 37, "total": 120, "resultCount": 9 }
{ "type": "tower.done",    "taskId": 12, "towerId": 88, "state": "result", "message": "" }
{ "type": "task.finished", "taskId": 12, "done": 120, "resultCount": 31 }
```

约定：`state ∈ default | result | null | failed`，与表语义一致；前端不得自造状态。

---

## 7. GIS 集成细节

### 7.1 发布流程（分组 × TIF）

> 以下流程是 **P0 实测修正后**的版本，与现有 Java `GeoServerClient` 有三处不同，见 `docs/spikes/p0-report.md` §P0-3。

```text
1. 选中 TIF 文件/文件夹 → 记录 file_path（不拷贝）
   └─ core 用 geotiff 先解析 bbox + CRS；无内嵌仿射/地理参考则直接报错，不写库
2. workspace = `gis_ai_{groupId}`（沿用现状命名，便于对比排查）
   GET /rest/workspaces/{ws}.json → 404 则 POST /rest/workspaces
3. POST /rest/workspaces/{ws}/coveragestores
   { coveragestore: { name, type: 'GeoTIFF', enabled: true, workspace,
                      url: 'D:/data/x.tif' } }        ← 纯绝对路径，不能是 file: URL
4. POST /rest/workspaces/{ws}/coveragestores/{name}/coverages
   { coverage: { name, nativeName: <文件名去扩展名>, title, enabled: true,
                 srs: 'EPSG:4326',                       ← core 解析所得
                 latLonBoundingBox: { minx, miny, maxx, maxy } } }   ← 必须显式传，catalog 不解析栅格
5. POST /rest/layers
   { layer: { name, workspace, resource: { name, workspace, '@class': 'coverage' } } }
   ↑ 必须显式建图层；geoserver-ts 不会在 POST coverages 时自动发布
6. 写 biz_project_group_tif（gs_workspace / gs_store / gs_layer / bbox / sort_num）
```

- 已存在则复用（幂等），与现有语义一致。
- 单个 TIF 发布失败：该行 `gs_layer` 留空并记 `message`，不阻断其余文件；UI 按行显示失败原因。
- 删除分组/工程：`DELETE /rest/workspaces/{ws}?recurse=true`，失败只记日志（与现状一致）。
- 吞吐基线（P0 实测，50 张 0.06 MB 图）：**148 ms/个**、10 图层合并出图 597 ms、gis 进程 RSS 134 MB。
  100 张/组的分组发布约 15 s → 必须有进度反馈，不能阻塞 UI。

### 7.2 出图与前端

- WMS 地址：`http://127.0.0.1:18082/geoserver/{ws}/wms`
- Cesium 的 `WebMapServiceImageryProvider` 默认 WMS 1.1.1 → geoserver-ts 已支持 1.1.1/1.3.0，SRS 用 `EPSG:4326`。
- 图层叠加顺序 = `sort_num`，与 `biz_project_group_tif` 一致。
- 识别取图仍走同一 WMS，Python 侧无需改动（`layers` 形如 `ws:l1,ws:l2`）。

### 7.3 健康检查

- gis：`GET /geoserver/web/`（302/200）→ `running`；TCP 通但探针异常 → `degraded`；连不上 → `failed`。沿用现有分层语义。
- ai：`GET /api/health`。

---

## 8. 识别链路

```text
POST /identify/tasks
  ├─ 校验：groupId 必须有已发布 TIF（否则 400「该分组尚未发布影像，无法识别」）
  ├─ 取杆塔（按 projectId 归属过滤，防跨工程）
  ├─ 建 biz_identify_task(status=running, total=选中数)
  └─ 202 { taskId }

并发池（默认 4，可配）每塔：
  ├─ POST ai/api/identify { wmsUrl, layers, lng, lat, radius∈[0.0009,0.00135], size=512, threshold=0.5 }
  ├─ 成功且 features 非空 → state=result，写 biz_identify_result(upsert by task+tower)
  ├─ 成功但空         → state=null
  ├─ 异常             → state=failed + message（不重试，与现状一致）
  ├─ upsert biz_tower_identify_state(tower_id, category)
  └─ 原子累加 done/resultCount → WS 广播
结束：status=finished，广播 task.finished
```

- 手工标注：`source=manual, editable=1`；编辑已存在结果：`edited=1` 且保留 `source`。
- 任务取消：P4 增加 `DELETE /identify/tasks/:id`（置 `cancelled`，池内跳过未开始项）。现状无此能力，列为增强项而非必需。

---

## 9. 桌面壳改造

| 项 | 改动 |
|---|---|
| `ServiceId` | `'core' \| 'gis' \| 'ai'`；`ai` 默认 `disabled`（模型未就绪） |
| 启动顺序 | `startServicesOnLaunch` 保留；core 与 gis 同层并行，core 就绪后窗口才 allowed 进入业务 |
| 端口 | core 19000 / gis 18082 / ai 18000；冲突报 `port-conflict`，不伪装成功 |
| 配置 | `schemaVersion: 3`，迁移时丢弃 mysql/redis/ruoyi/geoserver 键并**回写**文件 |
| paths | 创建 `data/{gis,uploads}`、`logs`，不再创建 mysql/redis 目录 |
| secrets | 只存 GIS 管理凭据；删除 MySQL/Redis 默认密码注入 |
| IPC | 删服务级 mysql/redis 分支；新增 `selectFile` / `selectDirectory` / `openPath` |
| 自检 | `--self-test` 保留并改为 3 服务；`--capture-ui` 保留 |
| 日志 | `logs/services/*` 改为 `logs/{core,gis,ai}.log`，尾读与过滤逻辑不动 |
| 诊断导出 | 脱敏列表改为 GIS 口令；含三服务版本与健康快照 |

---

## 10. 前端改造

### 10.1 保留 / 重写 / 删除

| 保留 | 重写 | 删除 |
|---|---|---|
| `styles/**`（token、主题、全局） | `views/business/home` → 概览（真实统计：工程/分组/杆塔/识别结果） | `views/business/*/data.ts`（示例数据） |
| `components/{TitleBar,SideNav,StatusTag,StatusDot,EChart}` | `views/business/projects/**`（列表 + 详情 + 导入 + 杆塔表） | `views/service/config` 中的 mysql/redis/凭据区块 |
| `layouts/{BusinessLayout,ServiceLayout}` | `views/business/layers` → `groups`（分组 + 影像 + 排序 + 发布状态） | 启动页 mysql/redis 表单项 |
| `stores/{app,services,theme}` | 新增 `views/business/identify`（任务/结果/地图） | — |
| `router` 结构（业务 / 控制台两套） | `views/service/*`（服务清单与探针改三服务） | — |
| `api/desktop.ts`（IPC 唯一入口） | 新增 `api/http.ts` + 各域 api 模块 | — |

### 10.2 路由

| 路径 | 页面 |
|---|---|
| `/business` | 概览 |
| `/business/projects` · `/business/projects/:id` | 工程列表 / 详情（杆塔表、分组、影像） |
| `/business/groups/:id` | 分组详情（TIF 顺序、发布、地图预览） |
| `/business/identify/:taskId?` | 识别任务与结果（地图 + 列表联动） |
| `/console` | 服务控制台（服务/日志/端口/配置/诊断） |

### 10.3 组件要点

- `components/map/MarsMap.vue`：封装 `mars3d.Map` 创建/销毁、`graphicLayer` 注入、相机定位到 bbox；`onUnmounted` 必须 `map.destroy()`（Cesium 泄漏最致命）。
- 状态色板与 `state` 语义绑定：`default` 灰 / `result` 绿 / `null` 黄 / `failed` 红，同时用图标形状区分（不只靠颜色）。
- 大列表（杆塔上千行）用虚拟滚动，避免识别进度频繁更新导致整表重排。

---

## 11. 打包与体积

| 项 | 现状 | 目标 |
|---|---|---|
| `services/` | 963 MB（mysql 448 / runtime 173 / geoserver 126 / java 85 / python 50 / redis 6.7） | 删除 |
| 新增 | — | `vendor/gis`（≈35 MB，含 sharp 等原生依赖）、`core.mjs`（≈3 MB）、renderer（≈8 MB + Cesium 静态资源 **14 MB**，P0 实测）、`ai-service.exe`（52 MB，可选） |
| 安装包 | 339 MB | **≤ 150 MB**（不含 AI 时 ≈ 95 MB） |
| asar | 整包 | core/renderer 进 asar；`*.node`（better-sqlite3 prebuilds、sharp）、`vendor/gis`、`drizzle/**` 走 `asarUnpack`。N-API 构建下无 rebuild 步骤 |

`electron-builder.yml` 主要改动：删除 `extraResources.services` 与全部 mysql/redis/java 过滤项；新增 `vendor/gis`、`ai-service.exe`（存在才打）；`files` 增 `apps/server/dist/**`。

---

## 12. 分阶段实施

| 阶段 | 内容 | 产出 | 验收 | 预估 |
|---|---|---|---|---|
| **P0 技术验证** | ① Electron 内置 Node 版本与 `node:sqlite` 可用性；② geoserver-ts 本地起（127.0.0.1 + 独立数据目录）；③ REST 建 workspace/store/coverage + 建图层 + WMS 出图；④ 50 个 TIF 批量发布耗时与内存；⑤ mars3d 在 Vite 7 下构建与 Cesium 资源拷贝；⑥ `exceljs` 解析样例杆塔 Excel；⑦ better-sqlite3 + Drizzle 迁移在 Electron ABI 下可用 | `docs/spikes/p0-report.md`（逐项结论 + 数据） | 7 项全部有明确结论；③④⑥⑦ 必须真跑通，不能只查文档 | 2 d |
| **P1 骨架与契约** | 删 `services/`；新增 `apps/server`、`packages/contracts`、`vendor/gis`；workspace/tsconfig/esbuild 调整；zod schema 与错误码 | 可 `pnpm dev` 起壳 + 空 core | `pnpm typecheck` 通过；core 起得来并返回 `/api/v1/system/health` | 2 d |
| **P2 数据层** | Drizzle schema（7 表 + app_setting + 索引）、迁移执行器、DatabaseModule、repository、内存库单测 | `drizzle/0000_init.sql` | 迁移可重复执行；单测覆盖 upsert 唯一键、分页、级联删除 | 3 d |
| **P3 业务 API** | ① 工程 + 杆塔（CRUD、Excel 导入、分页筛选）② 分组 + 影像记录（CRUD、TIF 追加/排序）③ **识别链路（延期，明确不做）** ④ 错误体与请求日志 | 工程/杆塔/分组 API | 接口自测全通；Excel 导入字段与坐标正确；重复编码 409；删除级联干净 | 3 d（原 4 d，扣掉识别） |
| **P4 GIS 集成** | 进程托管与健康；GeoServer REST 客户端；分组影像发布/删除/排序；失败回滚 | `modules/gis` | 真实 TIF 发布 → WMS 出图 → 删除 workspace 全通；发布失败不污染数据。**必须用 100 MB 级真实影像复核**：单图首渲染耗时、识别窗口（512²/300 m）取图耗时、内存峰值（P0 基线：148 ms/个发布、冷 99 ms/热 79 ms、RSS 134 MB，均为 0.06 MB 小图） | 3 d |
| **P5 壳精简** | ServiceManager 三服务、config 迁移 v3、paths/secrets/ipc、启动页与服务控制台 | 壳可托管全部服务 | `--self-test` 三服务状态真实；端口冲突如实报错；配置迁移回写 | 3 d |
| **P6 前端重写** | http 层、四个业务页、MarsMap、识别进度联动、控制台减配 | 可交付 UI | 全流程走查：导入工程 → 分组发布 → 识别 → 编辑结果 → 地图回显 | 5 d |
| **P7 打包交付** | electron-builder、体积校验、安装版冒烟、文档 | NSIS 安装包 | 干净机器安装 → 首启只拉起三服务 → 全流程 → 重启数据仍在；体积达标 | 2 d |

合计 **24 人日**（单人约 5 周；P2/P3 与 P4 可并行压缩到 3.5 周）。

---

## 13. 测试与验收

### 13.1 自动化

- `pnpm typecheck`（desktop + renderer + server + contracts）
- `pnpm test`：现有壳侧单测（51 项）保留并更新期望；新增 server 侧单测（repository、识别状态机、Excel 解析、GIS 客户端用 fetch mock）
- 迁移测试：内存库跑 `0000_init.sql` → 断言表数 8、索引数、upsert 行为
- 契约测试：contracts 的 zod schema 对真实响应做解析（防止后端漂移）

### 13.2 手工冒烟

| 场景 | 期望 |
|---|---|
| 首启 | 启动页列 core/gis/ai（ai 可 disabled）；core+gis 就绪后进业务 |
| 导入工程 | 选 Excel → 杆塔数与字段正确；重复工程 code 拒绝 |
| 分组发布 | 选 3 个 TIF → 发布成功、bbox 回显、地图可见；删一个 TIF 后地图随之变化 |
| 识别 | 120 塔任务进度实时推进；失败塔有原因；结果面在地图上可点选 |
| 编辑结果 | 改面 → `edited=1`，面积同步；刷新后仍在 |
| 服务控制台 | 停 gis → 业务提示依赖不可用；重启后恢复；端口占用如实报 `port-conflict` |
| 重启 | 数据保留；迁移不重复执行 |
| 安装版 | 装到非系统盘、Program Files 两种路径均可写数据；卸载不动 `userdata` |

### 13.3 兼容性

- Windows 10 21H2 / 11；老机器无独显时 Cesium 需降级（关闭抗锯齿、`requestRenderMode` 省电）；显卡驱动黑名单在 P0 记录。
- 高分屏 125%/150% 缩放下 mars3d 画布尺寸。

---

## 14. 风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| `.node` 被塞进 asar | core 启动即崩（`ERR_DLOPEN_FAILED`） | better-sqlite3 13.x 是 N-API，**无 ABI 问题**，只需 `asarUnpack` 并把 `prebuilds/**` 保留完整；打包后跑一次 `--self-test` 校验 |
| Drizzle `node:sqlite` 仍为 RC | 想零原生依赖落空 | 维持稳定版；P0 若 v1 转正再切（仅改驱动初始化） |
| geoserver-ts 不支持 `file:` 外部引用 | 只能上传副本，磁盘翻倍 | P0 验证；不支持则退化为 `PUT .../file.geotiff`（其上限 64 MB，需评估单 TIF 大小） |
| `coverage.json` 缺 `latLonBoundingBox` | bbox 回显失败 | 用 GeoTIFF provider 解析结果自行计算并缓存 |
| Cesium 在低配机掉帧/黑屏 | 业务不可用 | 默认 2D 模式兜底 + 3D 切换；`requestRenderMode`；启动检测 WebGL |
| mars3d 免费版 Logo/版权 | 交付合规问题 | 立项确认是否购买商业授权；若购买，SDK 覆盖方式写进打包脚本 |
| 大量 TIF 发布阻塞 | 首启/发布慢 | 串行 + 进度条 + 单文件失败隔离；必要时预生成 WMTS 缓存 |
| SQLite 单写者与识别并发 | 偶发 `SQLITE_BUSY` | 同步驱动 + 短事务 + `busy_timeout=5000` |
| Excel 格式不确定 | 导入失败 | P0 取真实样例；表头按 `@Excel(name=...)` 映射，缺列报明确错误 |
| 旧业务数据丢失 | 客户端投诉 | 提供 `import-legacy.ts` 并出差异报告；升级前自动备份 `app.db` |
| 端口被占（历史 18081 冲突） | 启动失败 | 沿用真实探测 + `port-conflict` 状态，UI 给"改端口"入口 |

---

## 15. 迁移与回滚

- 全程在 `node-rewrite` 分支，旧栈代码保留在 `main`。
- 数据：旧 `userdata/data/ruoyi/gis.db` 不删除，导入工具只读。
- 回滚：切换回 `main` 分支产物即可；`services/` 需从 git 历史或备份恢复（`git checkout main -- services`）。
- 每阶段结束打 tag（`p1-done` … `p7-done`），P7 通过后再合并主干。

---

## 16. 待确认 / 开放项

1. 杆塔 Excel 真实样例与列顺序（列名已确认：工程code / 杆塔名称 / 经度 / 纬度 / 点位类型 / 类型(设计、施工) / 标段 / 上行杆塔 / 地形地貌 / 敏感区名称 / 设计面积 / 市 / 区县）。
2. AI 模型文件来源与体积（`services/python/models/` 目前为空）；是否随包分发。
3. mars3d 商业授权是否需要。
4. 是否需要识别任务取消能力（现状无）。
5. 是否保留 `--capture-ui` 截图自检（依赖路由稳定后才有意义）。
6. geoserver-ts 的版本锁定策略（跟 `0.48.x`，还是随其 minor 更新）。
7. **P0 遗留**：装 Electron 后补测 better-sqlite3（ABI 150）rebuild 与 Electron 内 WebGL 出图；P0 的耗时/内存基线基于 0.06 MB 小图，须用 100 MB 级真实影像复核。
