# SA Box — 桌面应用模板

Electron + Vue 3 + TypeScript + Ant Design Vue 的桌面端骨架，自带一个 NestJS 服务端子进程和一个
GeoServer TS 版（geoserver-ts）子进程接入示例。只带示意页与地图接入示例，**没有真实业务逻辑**，定位是复制即用的起点。

```text
Electron 主进程
 ├─ fork  apps/server/dist/main.js       127.0.0.1:19000  → GET /api/v1/hello
 └─ spawn services/gis/server.mjs        127.0.0.1:18082  → GET /health
Electron 下由壳探活并把状态推给渲染层；纯浏览器调试模式由渲染层直接 fetch 两个端口兜底
```

---

## 快速开始

```bash
pnpm install
pnpm gis:install     # 给 GIS sidecar 装 sharp（约 20MB，只需一次；仓库里已带可用的 services/gis 产物）
pnpm dev             # 起 Vite + Electron（壳会自动拉起 server 与 gis）
```

> `pnpm dev` 依赖 `concurrently` + `wait-on`：等 5173 就绪后再启 Electron。
> 想分开调：两个终端分别跑 `pnpm dev:renderer` 与 `pnpm dev:shell`。
>
> 更新 GIS 引擎（geoserver-ts）：跑 `pnpm gis:sync` 即可 —— 默认从 geoserver-node 的 gitee 远程**浅克隆最新代码自动构建**并覆盖 `services/gis`（同伴无需本地克隆 geoserver-node）；本机有源码时 `pnpm gis:sync --source ../geoserver-node` 更快；`--ref <分支|标签>` 指定版本，`--no-verify` 跳过冒烟。详见 `services/gis/README.md`。

顶栏右侧的**状态胶囊**显示两个服务的总体状态（`全部就绪 2/2` / `部分可用 1/2` / …），点它进入「服务管理 · 服务概览」：
三张卡分别验证 **桌面壳**（IPC 可用）、**服务端**（`/api/v1/hello`）、**GIS 引擎**（`127.0.0.1:18082/health`，独立服务直连）。
哪张卡标红/不可用就说明哪一环没起来；GIS 显示不可用通常是产物没放或 18082 被占。

### 启动门：所有服务就绪后才进业务页

打开应用先落在**启动页**，业务页进来时不会出现请求失败。判定一律以**壳的权威状态**为准：

1. 壳 fork 服务端 / 拉起 GIS 后探活真实接口（`GET /api/v1/hello`、GIS `GET /health`），并监听两个子进程退出；状态经 IPC 推给渲染层（`runtime.boot`，`servicesReady = server==='ready' && gis==='ready'`）。
2. **路由守卫**：Electron 下**只认 `servicesReady`** —— 两个服务都 ready 才放行，否则跳 `/startup?to=<原目标>`。不再用渲染层探测绕过壳的 failed（否则旧进程还占着端口"接口能通"、但壳里新起的服务已 failed 时会被假就绪放进业务页，出现状态胶囊 `1/2` 却停在任务列表的情况）。纯浏览器调试（无壳）才退回渲染层真实接口探测。
3. **运行中掉线兜底**：`App.vue` 监听整个 boot —— server/gis 任一 `failed`/`missing`，或就绪过之后回落（例如 GIS 进程中途退出），立刻 `replace` 到 `/startup?to=当前页`。
4. **启动页**自己轮询接口点亮每一步，但 Electron 下必须等壳的 `servicesReady` 才自动回原目标；壳判定 failed/missing 就停下显示「服务未就绪」，可点「重试」（重新探活 / 重新拉起 GIS）。

新增页面不用写守卫，默认已被保护。顶层三个程序（startup / business / service）切换带方向感知的入场动效（`App.vue`，Web Animations API，不碰组件挂载）。

---

## 目录

```text
apps/
  desktop/                 Electron 壳（tsc 直出 CJS）
    src/main/index.ts      窗口 + 子进程生命周期 + 启动/退出/托盘 + IPC（含打开链接/本机路径、选 TIF 文件）
    src/preload/index.ts   白名单桥：appInfo / openExternal / openPath / 窗口控制 / boot / map.selectTifFiles
  renderer/                Vue 3 + Ant Design Vue（Vite）
    src/views/business/    示意页：任务列表 / 地图 / 数据看板 / 表单示例
    src/views/service/     服务管理：只有服务概览（单页，无左侧菜单；三张卡上下堆叠）
    src/views/startup/     启动页（两个服务都就绪后自动进入）
    src/layouts/           BusinessLayout（侧栏 + 内容）/ ServiceLayout（无侧栏）
    src/api/health.ts      探活：core 与 GIS 各自直连（两个独立服务）
    src/api/runtime.ts     就绪判定：probeAll / waitAllReady / retryBoot
    src/api/map.ts         地图接口：图层列表 / 按 TIF 文件发布 / 删除图层
    src/styles/            设计 token / 主题 / AntD 覆写（**原样保留**）
  server/                  NestJS + Fastify
    src/modules/hello/     自检接口
    src/modules/map/       地图发布：按文件校验 → 调 GIS REST（GeoTIFF → CoverageStore + 图层）/ 删除图层
scripts/sync-gis.mjs       同步脚本：geoserver-node → services/gis（取源 + 构建 + 版本校验 + 冒烟）
services/gis/              geoserver-ts 官方 bundle（第三方产物，不参与构建；用 pnpm gis:sync 更新）
```

---

## 命令

| 命令 | 说明 |
|---|---|
| `pnpm dev` | 开发（Vite HMR + Electron） |
| `pnpm dev:renderer` | 只起 Vite（可在浏览器里调页面） |
| `pnpm dev:shell` | 编译两个进程 + `electron .` |
| `pnpm build` | 编译 server/desktop + 构建 renderer |
| `pnpm typecheck` | 三个 `tsc/vue-tsc --noEmit` |
| `pnpm test` | vitest（路由守卫等单测） |
| `pnpm gis:install` | 给 `services/gis` 安装 sharp（`npm ci --omit=dev`，装进被 git 忽略的 `node_modules`） |
| `pnpm gis:sync` | 重新构建并同步 `services/gis`：默认从 gitee 远程浅克隆 geoserver-node（或 `--source <本地目录/git 地址>`、`--ref <分支|标签>`）；自动 bundle + web:build、版本校验、写 `VERSION`、缺 sharp 自动装、随机端口冒烟，`--no-verify` 跳过冒烟 |
| `pnpm clean:release` | 删除 `release/`（先结束可执行文件位于该目录下的残留进程，再带重试强制删除；可传参只删子目录，如 `pnpm clean:release release/win-dir`，只允许 release 内路径） |
| `pnpm package:win:dir` | 输出未封装目录 `release/win-dir/win-unpacked`（调试用）；打包前会自动结束从 `release/win-dir` 运行的残留进程并清空旧产物，避免 `EBUSY: unlink app.asar`（无需重启电脑） |
| `pnpm package:win:nsis` | 输出 NSIS 安装包 `release/win-nsis/SA Box-<版本>-Setup.exe`（含开始菜单+桌面快捷方式与卸载器）；同上先清残留进程与 `release/win-nsis` 旧产物 |

---

## 服务管理（服务概览）

- 入口：顶栏右侧状态胶囊（`全部就绪` / `部分可用 1/2` 等，点它进 `/service/overview`）；服务页里用面包屑「返回业务程序」回业务。服务管理只有这一页，所以**不设左侧菜单**，内容占满宽度。
- 三张卡上下堆叠：**桌面壳**（应用版本 / Electron·Node / 平台 / 程序目录（安装位置，开发模式为仓库根）/ 应用数据目录（userData）/ GIS 数据目录（<userData>/gis））、**服务端** 与 **GIS 引擎**（检测地址 + 耗时，不再展示返回信息）。
- 卡片内字段都是「label 一行 / value 一行」；value 若是 http 地址或本机路径（盘符 / UNC / `file://`）会渲染成超链：http 用系统浏览器打开，目录用资源管理器、文件用默认程序打开（IPC `app:open-path`，仅接受绝对路径）。浏览器调试模式下本地路径降级为纯文本。
- 页面每 10 秒自动重新探活；点击链接/路径打开失败时在卡片下方给出红字提示。

---

## 地图模块（Mars3D + geoserver-ts）

- 入口：业务侧「地图」页（`/business/map`）。左边用原生多选框选本机 GeoTIFF **文件**（.tif/.tiff，可多选累加、可清空）后发布；已发布图层可勾选显隐、定位、删除（删 GIS 里对应存储与图层）。右边是 Mars3D 三维地球（默认天地图影像＋注记底图）。
- 链路：渲染层 → core `POST /api/v1/map/publish { files: [绝对路径...] }` → core 调 geoserver-ts REST（工作区 `sabox`，先删旧存储再 `PUT .../file.geotiff`）→ 返回图层 bbox；`DELETE /api/v1/map/layers/:name` 删图层（幂等，404 视为已删）。服务端校验扩展名与存在性，坏路径进 `failed` 不拖累其它文件；CORS 必须显式放行 DELETE（@fastify/cors 默认不含）。
- 画法：按 bbox 向 WMS 要一张 GetMap 图片（EPSG:4326 / PNG / 透明），用 Mars3D `ImageLayer` 贴到矩形范围；不用瓦片化的 WmsLayer（它对 geoserver-ts 要先 GetCapabilities，会拿不到瓦片）。
- GIS 目前只认 EPSG:4326：非 4326 的 TIF 仍可发布，但图层列表里只标注不叠加。
- 操作反馈用 ant-design-vue 的 `message`（成功 / 警告 / 错误），不再在左栏塞内联提示条。
- Mars3D 接入：用官方 `vite-plugin-mars3d`（Cesium 走全局脚本 + `CESIUM_BASE_URL`，mars3d ESM import；monorepo 下它的静态拷贝找不到包，Cesium 资源由 vite.config.ts 的 `cesiumAssets` 按绝对路径拷到 `public/assets/mars3d-cesium`）。
- CSP（`index.html`）必须放开：`script-src` 需要 `'unsafe-eval' 'wasm-unsafe-eval' blob: 'unsafe-inline'`（Cesium eval/wasm、blob Worker 及 Worker 内 importScripts、插件注入的 CESIUM_BASE_URL 内联脚本）；`img-src` 需要本机端口与 `https://*.tianditu.gov.cn`。

---

## 为什么这样搭

- **主进程与服务端都用 tsc 直出 CJS**：`apps/*/package.json` 声明 `type: commonjs`，产物可被
  electron / node 直接加载。不用 esbuild 打包 Nest —— 它会丢 `design:paramtypes` 装饰器元数据，
  且在 `@Module({ imports })` 处拿到 `undefined`（实测）。
- **构建工具只有 `tsc` 与 `vite`**：编排交给 `concurrently` / `wait-on`；`scripts/` 只放不参与产物的辅助脚本（目前是 `sync-gis.mjs`）。
- **探活以壳为准**：主进程用真实接口探活两个服务并监听子进程退出，把状态推给渲染层；渲染层只在纯浏览器调试模式（无壳）才直接 `fetch` 兜底。
- **GIS 默认只监听回环**：geoserver-ts 默认 `0.0.0.0`，壳启动时用 env 覆盖成 `127.0.0.1`。
- **子进程不许变孤儿**：服务端自己监听 stdin EOF 退出；GIS 经 `apps/desktop/src/main/gis-runner.ts` 这层看门狗拉起（壳被强杀/崩溃时它负责结束 GIS）；正常退出时壳用 `taskkill /T /F` 结束整棵进程树。否则残留的 GIS/服务端会占着端口、锁住 `resources/app.asar` 等安装目录文件（打包会 `EBUSY`）。

---

## 在模板上继续

见 [`PLAN.md`](./PLAN.md) §8：加一个业务模块、加一个第三方服务分别需要动哪几个文件。

## 已知未做

打包（Windows 的 dir 与 NSIS 安装包）已实测可用；macOS 打包配置与签名尚未做，日志落盘、自动更新、代码签名、端口冲突自动改端口等
剩下的事项都在 `PLAN.md` §9 里记了，按需再补。打包的几个关键约束（服务端留在 asar、内层
`package.json` 要打进包、GIS 的 node_modules 单独 extraResources）见 `PLAN.md` §3.2。
