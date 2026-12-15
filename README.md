# SA Box — 桌面应用模板

Electron + Vue 3 + TypeScript + Ant Design Vue 的桌面端骨架，自带一个 NestJS 服务端子进程和一个
GeoServer TS 版（geoserver-ts）子进程接入示例。**没有业务逻辑**，定位是复制即用的起点。

```text
Electron 主进程
 ├─ fork  apps/server/dist/main.js       127.0.0.1:19000  → GET /api/v1/hello
 └─ spawn services/gis/server.mjs        127.0.0.1:18082  → GET /health
渲染层（Vite 5173 / 打包后 file://）直接 fetch 上面两个端口做探活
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

首页三张卡分别验证：**桌面壳**（IPC 可用）、**服务端**（`/api/v1/hello`）、**GIS**（`127.0.0.1:18082/health`，独立服务直连）。
哪张红就说明哪一环没起来；GIS 显示"不可用"通常是产物没放或 18082 被占。

### 启动门：所有服务就绪后才进业务页

打开应用先落在**启动页**，业务页进来时不会再出现请求失败。三层保证：

1. 壳 fork 服务端后轮询 `GET /api/v1/hello`（400ms/次，上限 30s），状态经 IPC 推给前端；
2. 路由守卫对**所有业务路由**做真实探活（不是"端口通"），不过就跳 `/startup?to=<原目标>`；
3. 启动页自己轮询，就绪后自动 `replace` 回原目标；失败可点「重试」。

服务端与 GIS **都就绪**才放行；任一个未就绪就停在启动页（显示每一步进度与重试）。新增页面不用写守卫，默认已被保护。

---

## 目录

```text
apps/
  desktop/                 Electron 壳（tsc 直出 CJS）
    src/main/index.ts      窗口 + 拉子进程 + 退出收尾
    src/preload/index.ts   白名单桥：appInfo / openExternal / 窗口控制
  renderer/                Vue 3 + Ant Design Vue（Vite）
    src/views/business/    示意页：任务列表 / 地图 / 数据看板 / 表单示例
    src/views/service/     服务概览（壳 + 服务端 + GIS 探活）
    src/views/startup/     启动页（两个服务都就绪后自动进入）
    src/layouts/           BusinessLayout / ServiceLayout（侧栏 + 内容）
    src/api/health.ts      探活：core 与 GIS 各自直连（两个独立服务）
    src/api/map.ts         地图接口：图层列表 / 发布 TIF 目录
    src/styles/            设计 token / 主题 / AntD 覆写（**原样保留**）
  server/                  NestJS + Fastify
    src/modules/hello/     自检接口
    src/modules/map/       地图发布：扫描目录 → 调 GIS REST（GeoTIFF → CoverageStore + 图层）
services/gis/              geoserver-ts 官方 bundle（第三方产物，不参与构建）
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
| `pnpm test` | vitest（模板默认无测试，`passWithNoTests`） |
| `pnpm gis:install` | 给 `services/gis` 安装 sharp |
| `pnpm gis:sync` | 重新构建并同步 `services/gis`：默认从 gitee 远程浅克隆 geoserver-node（或 `--source <本地目录/git 地址>`、`--ref <分支|标签>`）；自动 bundle + web:build、版本校验、写 `VERSION`、缺 sharp 自动装、随机端口冒烟，`--no-verify` 跳过冒烟 |
| `pnpm package:win:dir` | 输出未封装目录 `release/win-dir/win-unpacked`（调试用） |
| `pnpm package:win:nsis` | 输出 NSIS 安装包 `release/win-nsis/SA Box-<版本>-Setup.exe`（约 55s / 126 MB，含开始菜单+桌面快捷方式与卸载器） |

---

## 地图模块（Mars3D + geoserver-ts）

- 入口：业务侧「地图」页（`/business/map`）。左边用原生多选框选本机 GeoTIFF **文件**（.tif/.tiff，可多选累加、可清空）后发布；已发布图层可勾选显隐、定位、删除（删 GIS 里对应存储与图层）。右边是 Mars3D 三维地球（默认天地图影像＋注记底图）。
- 链路：渲染层 → core `POST /api/v1/map/publish { files: [绝对路径...] }` → core 调 geoserver-ts REST（工作区 `sabox`，先删旧存储再 `PUT .../file.geotiff`）→ 返回图层 bbox；`DELETE /api/v1/map/layers/:name` 删图层（幂等，404 视为已删）。服务端校验扩展名与存在性，坏路径进 `failed` 不拖累其它文件；CORS 必须显式放行 DELETE（@fastify/cors 默认不含）。
- 画法：按 bbox 向 WMS 要一张 GetMap 图片（EPSG:4326 / PNG / 透明），用 Mars3D `ImageLayer` 贴到矩形范围；不用瓦片化的 WmsLayer（它对 geoserver-ts 要先 GetCapabilities，会拿不到瓦片）。
- GIS 目前只认 EPSG:4326：非 4326 的 TIF 仍可发布，但图层列表里只标注不叠加。
- Mars3D 接入：用官方 `vite-plugin-mars3d`（Cesium 走全局脚本 + `CESIUM_BASE_URL`，mars3d ESM import；monorepo 下它的静态拷贝找不到包，Cesium 资源由 vite.config.ts 的 `cesiumAssets` 按绝对路径拷到 `public/assets/mars3d-cesium`）。
- CSP（`index.html`）必须放开：`script-src` 需要 `'unsafe-eval' 'wasm-unsafe-eval' blob: 'unsafe-inline'`（Cesium eval/wasm、blob Worker 及 Worker 内 importScripts、插件注入的 CESIUM_BASE_URL 内联脚本）；`img-src` 需要本机端口与 `https://*.tianditu.gov.cn`。

---

## 为什么这样搭

- **主进程与服务端都用 tsc 直出 CJS**：`apps/*/package.json` 声明 `type: commonjs`，产物可被
  electron / node 直接加载。不用 esbuild 打包 Nest —— 它会丢 `design:paramtypes` 装饰器元数据，
  且在 `@Module({ imports })` 处拿到 `undefined`（实测）。
- **没有 scripts/ 目录**：构建只有 `tsc` 与 `vite` 两个工具，编排交给 `concurrently` / `wait-on`。
- **探活交给渲染层**：直接 `fetch` 两个端口，壳不做状态机，少一层 IPC 契约。
- **GIS 默认只监听回环**：geoserver-ts 默认 `0.0.0.0`，壳启动时用 env 覆盖成 `127.0.0.1`。

---

## 在模板上继续

见 [`PLAN.md`](./PLAN.md) §8：加一个业务模块、加一个第三方服务分别需要动哪几个文件。

## 已知未做

打包（dir 与 NSIS 安装包）已实测可用；日志落盘、自动更新、代码签名、端口冲突自动改端口等
剩下的事项都在 `PLAN.md` §9 里记了，按需再补。打包的几个关键约束（服务端留在 asar、内层
`package.json` 要打进包、GIS 的 node_modules 单独 extraResources）见 `PLAN.md` §3.2。
