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
pnpm gis:install     # 给 GIS sidecar 装 sharp（约 20MB，只需一次）
pnpm dev             # 起 Vite + Electron（壳会自动拉起 server 与 gis）
```

> `pnpm dev` 依赖 `concurrently` + `wait-on`：等 5173 就绪后再启 Electron。
> 想分开调：两个终端分别跑 `pnpm dev:renderer` 与 `pnpm dev:shell`。

首页三张卡分别验证：**桌面壳**（IPC 可用）、**服务端**（`/api/v1/hello`）、**GIS**（`/health`）。
哪张红就说明哪一环没起来；GIS 显示"不可用"通常是产物没放或 18082 被占。

---

## 目录

```text
apps/
  desktop/                 Electron 壳（tsc 直出 CJS）
    src/main/index.ts      窗口 + 拉子进程 + 退出收尾
    src/preload/index.ts   白名单桥：appInfo / openExternal / 窗口控制
  renderer/                Vue 3 + Ant Design Vue（Vite）
    src/views/home/        模板首页：三个探活卡片
    src/api/health.ts      探活（直连端口，不走 IPC）
    src/styles/            设计 token / 主题 / AntD 覆写（**原样保留**）
  server/                  NestJS + Fastify
    src/modules/hello/     唯一的接口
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
| `pnpm package:win:dir` | 输出未封装目录（打包骨架，见 PLAN.md §9） |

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

打包时服务端 `node_modules` 的收集、日志落盘、端口冲突自动改端口、托盘/单实例细节 —— 都在
`PLAN.md` §9 里记了，接入第一个真实项目时再补。
