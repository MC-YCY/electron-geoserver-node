# P0 技术验证报告

> 日期：2026-12-14
> 环境：Windows / Node v22.23.4 / pnpm 12.16.1 / geoserver-ts 0.48.0（源码，`tsx` 启动）
> 对应计划：`docs/node-rewrite-plan.md` §12 P0（7 项）
> 结论：**6 项通过、1 项部分通过**；测出 4 个必须写进实现的偏差，并推翻了 1 条原有风险（better-sqlite3 无需 rebuild）。

---

## 总览

| # | 验证项 | 结论 | 关键数据 |
|---|---|---|---|
| 1 | Electron 45 内置 Node 与 ABI | **通过** | Node 24.23.0 / Chrome 156 / `modules=150` / `abi_version=150` |
| 2 | geoserver-ts 独立启动（127.0.0.1 + 独立数据目录） | **通过** | `/health` 200；`/geoserver/rest/about/version.json` 200 |
| 3 | REST 发布外部 TIF → 出图 | **通过（有 3 处偏差）** | GetMap 200 PNG，100% 非透明，106 ms |
| 4 | 50 个 TIF 批量发布与出图耗时 | **通过（源图过小）** | 50 个 7.4 s / 冷 99 ms / 热 79 ms / RSS 133.8 MB |
| 5 | mars3d + Vite 7 构建与 Cesium 资源 | **部分通过** | 构建成功；Electron 内 WebGL 未验 |
| 6 | exceljs 解析杆塔 Excel | **通过** | 13/13 列命中，文本/数字经纬度均可解析 |
| 7 | better-sqlite3 + Drizzle 在 Electron ABI 下 | **通过（无需 rebuild）** | ABI 150 直接加载；迁移 8 ms、upsert 200 次 21 ms |

---

## P0-1 Electron 45 的运行时

来自 `https://releases.electronjs.org/releases.json` 实测（45.x 共 72 个版本）：

| 版本 | Node | Chrome | ABI (`modules`) |
|---|---|---|---|
| 45.0.0 | 24.22.0 | 156.0.8078.48 | 150 |
| 45.6.2 | 24.23.0 | 156.0.8078.129 | 150 |
| 45.7.0 | 24.23.0 | 156.0.8078.129 | 150 |

推导结论：

1. geoserver-ts 要求 `node >= 22.13` → **满足**。
2. `node:sqlite` 在 Node 24 为内置可用（无 flag）→ **D2 的"零原生依赖"退路仍然存在**。
3. `better-sqlite3` 必须按 **ABI 150** 构建；本机 Node 22 的预编译产物（ABI 127）**不能**直接给 Electron 用，`electron-builder install-app-deps` 是必需步骤（与计划一致）。

---

## P0-2 geoserver-ts 独立启动

启动命令（已验证可用）：

```bash
GEOSERVER_TS_DATA_DIR=<userdata>/data/gis \
GEOSERVER_TS_DEMO=false \
GEOSERVER_TS__HTTP__PORT=18082 \
GEOSERVER_TS__HTTP__HOST=127.0.0.1 \
node <vendor>/gis/server.mjs
```

| 观测 | 结果 |
|---|---|
| `/health` | 200 |
| `/geoserver/web/` | 200 |
| `/geoserver/rest/about/version.json`（Basic `admin:geoserver`） | 200 |
| 默认 `http.host` | **`0.0.0.0`** —— 必须显式覆盖成 `127.0.0.1`，否则全局域网可达 |
| 默认管理员 | `admin` / `geoserver`（**固定值**，首次启动仅打印告警，不强制改密） |
| `GEOSERVER_TS__HTTP__PUBLICURL` | **不生效**。环境变量按 `__` 分段后做小写化，camelCase 键（`publicUrl`）匹配不上；只能写 `config.json` |
| 影响 | REST 响应里的 `href` 会指向 `http://localhost:8080/...`；WMS 出图不受影响。core 的自定义客户端不依赖 href，但要在 P4 用 `GEOSERVER_TS_CONFIG` 落一份 config.json 覆盖 `http.{publicUrl,host,port}` |

> 决策影响：默认 `admin/geoserver` 是**公共弱口令**。桌面端仍按计划在首启生成随机口令写入 `secrets.json`，通过 `POST /rest/security/...` 或 `config.json` 的首启种子改掉。

---

## P0-3 发布外部 TIF（**3 处必须改的偏差**）

### 实测：与现有 Java `GeoServerClient` 的差异

| # | Java 侧写法（GeoServer 2.21） | geoserver-ts 实测 | 处置 |
|---|---|---|---|
| 1 | `url = file:/D:/x.tif`（`File.toURI()`） | `resolvePath()` 去掉 `file:` 后得到 `/D:/x.tif`，Windows 下 `isAbsolute` 为真但文件打不开 → `Cannot open GeoTIFF store` | **传纯绝对路径** `D:/x.tif` |
| 2 | `POST coverages` 后 GeoServer 自动建图层 | **不会**建图层：`/rest/layers.json` 为空，WMS 报 `LayerNotDefined` | 追加 `POST /rest/layers`，body 带 `resource:{name, workspace, '@class':'coverage'}` |
| 3 | `coverage.json` 返回 `latLonBoundingBox` | catalog **不解析栅格**，未显式传入时为 `null`（`srs` 默认 `EPSG:4326`） | **bbox 由 core 自己算**（`geotiff` 读 GeographicTypeGeoKey + bbox），发布时写入 coverage，同时落 `biz_project_group_tif.bbox` |
| 4 | 原生资源名 = 文件名去扩展名 | 一致：`nativeName` 必须等于文件基名（`dem.tif` → `dem`），否则 `NoSuchCoverage` | 保持现状 |

### 通过项

| 断言 | 结果 |
|---|---|
| workspace 幂等创建（先 GET 404 → POST 201） | PASS |
| coveragestore 以纯绝对路径引用外部 TIF、不拷贝二进制 | PASS（`connectionParameters.entry.url` 原样保留） |
| coverage 写入 bbox/srs | PASS |
| 显式建图层后进入 `/rest/layers.json` | PASS |
| WMS 1.3.0 能力文档含 `ws:layer` | PASS |
| WMS 1.1.1 能力文档含 `ws:layer`（Cesium 默认版本） | PASS |
| `GetMap` 返回 `image/png`，480×240，15.7 KB | PASS（106 ms） |
| 出图非空白（非透明像素 100.0%） | PASS |
| `DELETE /rest/workspaces/{ws}?recurse=true` 递归清理 | PASS |

> 顺带验证：样例 `Pk50095.tif` 因为缺少内嵌仿射变换（`.tfw` 旁挂）无法被 `geotiff` 读取 bbox —— core 计算 bbox 时要对"无仿射"的 TIF 明确报错（"该 TIFF 无内嵌地理参考"），不要静默写入 0。

---

## P0-4 50 个 TIF 批量发布与出图

源图 `data/sources/dem.tif`（160×100，EPSG:4326，**仅 0.06 MB**，复制 50 份）。

| 指标 | 数值 |
|---|---|
| 发布 50 个（每个 3 次 REST：store + coverage + layer） | 7 436 ms，**148.7 ms/个** |
| 单图层 512² 首次出图（冷） | 99 ms |
| 单图层 512² 再次出图（热） | 79 ms |
| 10 图层合并出图（识别取图形态） | 597 ms（≈60 ms/图层） |
| `GetCapabilities`（50 图层）体积 | 33.8 KB |
| gis 进程 RSS（发布 + 出图后） | **133.8 MB**，32 线程 |

**局限（必须写进 P4 验收）**：源图只有 0.06 MB，且发布阶段只写 catalog JSON、不解析栅格，所以 148 ms/个反映的是"目录写入 + 3 次 HTTP"，**不代表真实大图的首渲染成本**。P4 必须用真实影像（100 MB 级）复核：① 单图首次 `GetMap` 耗时；② 识别窗口（512²、300 m）下的取图耗时；③ 内存峰值。

按 148 ms/个推算，一个分组 100 张 TIF 的发布约 15 s —— 需要进度提示，不能阻塞 UI。

---

## P0-5 mars3d + Vite 7

| 包 | 版本 | 备注 |
|---|---|---|
| `mars3d` | 3.12.3 | 解包 7.4 MB |
| `mars3d-cesium` | 1.148.0 | 解包 25.4 MB（`Build/Cesium` 才是运行资源） |
| `vite-plugin-mars3d` | 4.3.1 | peer `vite ^6 \|\| ^7 \|\| ^8` → **兼容项目现有 Vite 7** |
| `vite` | 7.3.8 | 与 `package.json` 一致 |

### 两个必踩的坑（已解决，需写进 P6）

1. **CSS 路径变了**：3.12 的包根就是产物（`mars3d.css` 在包根，没有 `dist/`），
   `import 'mars3d/dist/mars3d.css'` 会构建失败 → 应为 `import 'mars3d/mars3d.css'`。
2. **插件会覆盖 `commonjsOptions.include`**：它把自己几个包的路径**追加**到
   `build.commonjsOptions.include`，若原本没有显式值，默认的 `/node_modules/` 被替换掉，
   于是 `@turf/*` 依赖的 CJS 包（`fast-deep-equal`）不再被转换，构建报
   `"default" is not exported by "fast-deep-equal/index.js"`。
   修法：`build.commonjsOptions = { include: [/node_modules/] }`（插件会在此基础上追加）。

### 构建产物（实测）

```text
dist/index.html                      0.58 kB
dist/assets/index-*.css             50.00 kB │ gzip   9.61 kB
dist/assets/index-*.js           2 841.21 kB │ gzip 992.63 kB
dist/assets/mars3d-cesium/          14 MB      （Assets / Workers / Widgets / ThirdParty / Cesium.js）
```

`transformIndexHtml` 注入：

```html
<script>window['CESIUM_BASE_URL'] = '/assets/mars3d-cesium/'</script>
<script src="/assets/mars3d-cesium/Cesium.js"></script>
```

即插件走的是**全局 Cesium + 静态资源**路线。这意味着 P6 要二选一，避免 Cesium 被打进 bundle 又在全局加载一次：

- 方案 A（推荐，与插件默认一致）：`mars3dPlugin({ useExternal: true })`，让 `mars3d`/`mars3d-cesium` 走 `window`，bundle 只留业务代码；
- 方案 B：不用插件注入，自己 `useStaticCopy` 拷资源 + `import * as mars3d from 'mars3d'`。

**未验证**：Electron 渲染进程内的 WebGL 实际出图、低配机降帧（需装 Electron 后补测）。

---

## P0-6 exceljs 杆塔导入

`exceljs 4.4.0`（纯 JS，无原生依赖）。

| 断言 | 结果 |
|---|---|
| 前置标题行 + 空行 + 表头行定位（按表头命中数 ≥5 判定） | PASS（第 3 行） |
| 13 列表头全部命中（`@Excel(name=...)` 语义） | PASS 13/13 |
| 经纬度为数字 / 文本 / 空 三种写法 | PASS（空 → `null`，不写成 0） |
| 空行跳过 | PASS |

表头清单（来自 `ProjectTower.java`，导入时按名匹配、不按列序）：
`杆塔名称`、`经度`、`纬度`、`工程code`、`点位类型`、`类型(设计、施工)`、`标段`、`上行杆塔`、`地形地貌`、`敏感区名称`、`设计面积`、`市`、`区县`。

> 仍需真实样例复核：合并单元格、多 Sheet、表头带换行/空格变体。

---

## P0-7 better-sqlite3 + Drizzle（**结论：无需 rebuild**）

依赖装好后在 `ELECTRON_RUN_AS_NODE=1 electron.exe` 下实测（cwd 指向临时工程）：

| 断言 | 结果 |
|---|---|
| Electron 45.6.1 运行时 | Node 24.23.0 / **modules 150** / `node:sqlite` **available** |
| `better-sqlite3@13.2.0` 是否 N-API 构建 | **是**（`prebuilds/win32-x64.node` 含 `napi_` 符号、无 `NODE_MODULE_VERSION` 字符串） |
| 同一 prebuild 在 Node 22（ABI 127）与 Electron（ABI 150）下加载 | **都成功** |
| 实际读写（建表/插入/查询） | PASS，SQLite **3.54.1** |

**结论：`@electron/rebuild` / `electron-builder install-app-deps` 不再是必需步骤。**
13.x 起改为 Node-API（ABI 稳定），随包的 `prebuilds/<platform>-<arch>.node` 直接跨 Node/Electron 版本可用。
仍需做的只有一件：**`.node` 必须 `asarUnpack`**（asar 内的二进制无法被 `dlopen`）。

### Drizzle 迁移链（同一 Electron 运行时）

| 断言 | 结果 |
|---|---|
| `drizzle-kit generate` 生成纯 SQL 迁移（含 journal + snapshot） | PASS |
| 启动时 `migrate(db, { migrationsFolder })` | 首次 **8 ms**，二次 **1 ms**（幂等） |
| 3 表 8 索引建出（`__drizzle_migrations` + 业务表） | PASS |
| `UNIQUE(project_code)` 冲突拒绝 | PASS |
| `UNIQUE(tower_id, category)` 上的 `onConflictDoUpdate` | PASS（2 次 upsert 后仍 1 行） |
| `UNIQUE(task_id, tower_id)` 上的结果 upsert | PASS（area 覆盖为 200.25，`edited=true`） |
| `text({ mode: 'json' })` 的 GeoJSON 往返 | PASS（读回为对象数组） |
| 事务（`sqlite.transaction`） | PASS |
| 200 次 upsert 吞吐 | **21 ms**（≈0.1 ms/次） |
| `datetime('now','localtime')` | `2026-12-14 14:57:56`（本地时间，与库内 `yyyy-MM-dd HH:mm:ss` 一致） |

---

## 对实施计划的影响（已同步到 `docs/node-rewrite-plan.md`）

| 位置 | 原假设 | 实测修正 |
|---|---|---|
| §7.1 发布流程 | `url = file:/…` 引用 + coverages 自动建图层 + 回读 bbox | 改为：纯绝对路径 + 显式 `POST /rest/layers` + core 自算 bbox 写入 |
| D5 启动配置 | 三个 env 覆盖 host/port/publicUrl | `publicUrl` 只能走 `config.json`；默认口令 `admin/geoserver` 需首启改掉 |
| D2 数据库驱动 | `better-sqlite3` 必须按 Electron ABI 重建，打包链路有坑 | **推翻**：13.x 为 N-API，ABI 150 直接可用，只保留 `asarUnpack` |
| P6 前端 | 直接 `mars3d/dist/mars3d.css` + 插件默认配置 | 改 `mars3d/mars3d.css` + 显式 `commonjsOptions.include` + 选定 `useExternal` 模式 |
| P4 验收 | 未量化 | 增加：真实 100 MB 级 TIF 的首次出图耗时、识别窗口取图耗时、内存峰值 |
| 体积预算 | Cesium 资源 ≈20 MB | 实测 **14 MB**（静态资源）+ bundle 2.84 MB（可降至 ~0.6 MB，见 useExternal） |

---

## 补充观察（bundle 独立启动的日志）

用 `vendor/gis/server.mjs` 独立启动、跑完 REST 探测后主动终止，日志里暴露两件小事：

| 现象 | 含义 | 处置 |
|---|---|---|
| `pretty 日志不可用（unable to determine transport target for "pino-pretty"）` | `pino-pretty` 在 bundle 里被外置，开发态默认 transport 找不到 | 生产/打包运行设 `NODE_ENV=production`（或 config 里关 pretty），避免每次启动一条误导性告警 |
| 启动横幅 `version: 0.47.0`，而源仓库 `package.json` 是 `0.48.0` | 提交的 `dist/server.mjs` 建于版本号 bump 之前，产物落后于版本号 | `vendor/gis/VERSION` 里同时记录源仓库版本与 git 哈希；**运行时真实版本以 `GET /geoserver/rest/about/version.json` 为准**，P4 的健康检查顺便校验 |
| `url: http://localhost:8080/geoserver` | 再次印证 `http.publicUrl` 不吃环境变量，回落到默认值 | 与 §P0-2 结论一致：写 `config.json` |
| 进程退出码 1 / 127 | 均为 `Stop-Process` 主动终止所致，不是崩溃 | 无需处理 |

同时确认：干净数据目录下 `workspaces: 0 / layers: 0`，不会带出演示数据（`GEOSERVER_TS_DEMO=false` 生效）。

---

## 待办

1. 剩下未验的只有一项：**Electron 渲染进程内的 WebGL 实际出图**（低配机降帧、驱动黑名单），放到 P6 首个地图页一起验。
2. 拿到真实杆塔 Excel 与 100 MB 级 TIF 后复核 P0-4 / P0-6 的边界。
3. 确认 mars3d 授权形态（免费版带 Logo / 商业授权）。
