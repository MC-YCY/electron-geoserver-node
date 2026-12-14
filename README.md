# SA Box

> **⚠️ 改造中（`node-rewrite`）**：正在去掉 Java 栈（GeoServer JAR / JDK / Maven / MySQL / Redis），
> 改为 Node + TypeScript 全栈。方案与阶段见 [`docs/node-rewrite-plan.md`](./docs/node-rewrite-plan.md)，
> P0 验证结论见 [`docs/spikes/p0-report.md`](./docs/spikes/p0-report.md)。
> 下文描述的「四服务 + RuoYi」是**改造前**的形态，`services/` 目录已移除，产物迁至 `vendor/`。

SA Box（原 GIS 集成式桌面平台）：Electron + Vue 3 + TypeScript + Ant Design Vue 的本地 GIS 服务工作台。
桌面壳负责窗口、生命周期、服务编排、端口、日志与配置；RuoYi（内置 SQLite 单文件数据库）与 GeoServer 以**独立进程**运行，不会被塞进主进程。

工程约束与阶段计划见 `GIS_集成式桌面平台技术开发方案.md`，Phase 0 验证结论见 `docs/technical-spike-results.md`。

---

## 快速开始

```bash
pnpm install          # 若 Electron 二进制未下载：node node_modules/electron/install.js
pnpm dev              # Vite + 主进程监听 + 自动拉起 Electron
```

其他脚本：

| 命令 | 说明 |
|---|---|
| `pnpm dev` | 开发模式（Renderer HMR，主进程改动自动重启 Electron） |
| `pnpm dev:renderer` | 只起 Vite，供浏览器调试页面 |
| `pnpm dev:desktop` | 只起桌面壳（需另开 `pnpm dev:renderer`） |
| `pnpm dev:core` | 编译并启动 core 进程（NestJS，`127.0.0.1:19000`） |
| `pnpm build:core` | 只编译 core（tsc 直出 CJS） |
| `pnpm typecheck` | 主进程 + core `tsc`，渲染层 `vue-tsc` |
| `pnpm test` | Vitest 单元测试 |
| `pnpm build` | 构建主进程、core 与渲染层 |
| `pnpm package:win:dir` | 输出未封装目录（绿色版基础） |
| `pnpm package:win:nsis` | 输出 NSIS 安装包 |

### 自检与界面走查（开发辅助）

```bash
# 无窗口，输出真实服务探测 JSON 后退出（CI 可用）
./node_modules/electron/dist/electron.exe . --self-test
# 追加 --start 会先真实拉起全部受管服务，再输出结果
./node_modules/electron/dist/electron.exe . --self-test --start

# 逐路由截图到指定目录，用于视觉审查
./node_modules/electron/dist/electron.exe . --capture-ui=userdata/temp/ui
```

> Windows 下若 shell 里存在 `ELECTRON_RUN_AS_NODE=1`，Electron 会退化成 Node 运行。
> 执行上面两条命令前先 `env -u ELECTRON_RUN_AS_NODE`。

---

## 目录结构

```text
services/                   随包服务产物（RuoYi JAR / GeoServer / JDK8），已纳入工程
apps/
  desktop/                  Electron 主进程与 Preload（esbuild 打成 CJS）
    src/main/
      index.ts              应用生命周期、单实例、托盘、退出编排
      window.ts             无边框窗口、窗口状态广播、导航白名单
      tray.ts               托盘菜单（状态概要 + 启动/停止 + 退出）
      ipc.ts                IPC 白名单处理与状态广播
      paths.ts              绿色版/安装版数据目录解析
      secrets.ts            safeStorage 加密凭据存储
      icon.ts               运行时生成的品牌图标（无二进制素材）
  renderer/                 Vue 3 页面（Vite）
    src/views/              业务主程序：概览/项目/图层/分析；服务控制台（服务/日志/端口/配置/诊断）
    src/components/charts/  纯 SVG 折线 / 条形 / 环形图（不引额外图表库）
    src/mock/               业务示例数据（明确标注为占位）
    src/components/         标题栏、侧边导航、状态标签
    src/styles/             设计 Token / 全局样式 / Element Plus 覆写
packages/
  shared/                   类型、IPC 契约、状态语义与聚合逻辑
  port-manager/             端口探测、占用进程识别、端口分配
  config-manager/           配置默认值、schema 校验、原子写入、迁移
  health-check/             TCP / HTTP 分层探测
  log-manager/              结构化日志、轮转、尾部读取与过滤
  service-manager/          状态机、进程编排、依赖拓扑、进程树停止
scripts/                    esbuild / dev 启动脚本
docs/                       验证报告与设计说明
```

---

## 核心设计约束

1. **页面不得创建进程**。服务生命周期只能经 `ServiceManager`，渲染层只能通过 IPC 白名单调用。
2. **状态以主进程真实探测为准**。`stopped / starting / running / degraded / failed / not-installed / port-conflict` 全部来自探测，不伪造进度与健康结果。
3. **三模式**：`managed`（本应用拉起并停止）、`external`（只探测接管，**绝不结束**）、`disabled`。
4. **健康检查分层**：TCP 连通（端口能连不等于服务可用）→ HTTP 探针（RuoYi `/captchaImage`、GeoServer `/geoserver/web/`）。
5. **可达但不等于健康**：端口已监听但探针返回非预期状态码 → `degraded`（`reachable: true`），不是 `failed`。
6. **进程树停止按 PID**：`taskkill /PID <pid> /T`，超时后 `/F`。禁止 `taskkill /IM java.exe` 这类按名批杀。
7. **配置单一事实来源**：端口、路径、启动参数集中在 `services.config.json`，支持 `{{port}}` / `{{host}}` / `{{dataDir}}` 占位符。
8. **用户数据与程序分离**：绿色版 `./userdata`，安装版回落用户目录；升级不覆盖数据库与 GeoServer data_dir。
9. **凭据加密**：`safeStorage`（Windows DPAPI）落盘，密码不回传渲染层，导出报告脱敏。
10. **默认 loopback**：所有服务只监听 `127.0.0.1`。
11. **两套一级路由、两套布局**：业务主程序由 `BusinessLayout` 提供侧边栏；服务控制台 `/console` 是独立整页，**不套业务布局、不出现业务侧边栏**。两者只共享窗口标题栏。
12. **启动即全量拉起**：`behavior.startServicesOnLaunch` 默认开启，应用启动后自动并行拉起 RuoYi 与 GeoServer，用户无需手动点击；异常退出有限次自动重启。两者都就绪后才允许进入业务模块。
13. **服务产物随工程分发**：`services/` 目录内置于仓库，配置里只写 `{{servicesDir}}` / `{{dataDir}}` 占位符，不出现机器绝对路径。

---

## 路由结构

| 层级 | 路径 | 布局 | 入口 |
|---|---|---|---|
| 业务主程序 | `/` 概览 | `BusinessLayout`（含侧边栏） | 侧边栏 |
| 业务主程序 | `/projects` 项目管理 | 同上 | 侧边栏 |
| 业务主程序 | `/assets` 图层资源 | 同上 | 侧边栏 |
| 业务主程序 | `/analysis` 空间分析 | 同上 | 侧边栏 |
| 服务控制台 | `/console` | 独立整页（无侧边栏） | 仅标题栏右上角状态按钮 |

服务控制台内部再分五个标签：服务 / 日志 / 端口 / 配置 / 诊断，均为页内切换，不产生新的一级路由。

## 数据目录

```text
userdata/
├─ config/
│  ├─ app.config.json         窗口尺寸、关闭行为、主题
│  ├─ services.config.json    服务开关、模式、主机、端口、可执行文件、参数
│  └─ secrets.json            加密后的凭据（safeStorage）
├─ data/                      各服务数据目录（RuoYi 的 gis.db 及其 -wal/-shm、GeoServer data_dir）
├─ logs/
│  ├─ desktop.log             主进程结构化日志（JSON Lines，按大小轮转）
│  └─ services/               各服务 stdout / stderr 捕获
├─ backups/  temp/  diagnostics/
```

---

## 服务产物来源

> 改造中：原 `services/`（约 963 MB：MySQL / Redis / RuoYi JAR + JDK / GeoServer JAR + JDK）已移除，
> 现由 `vendor/` 承载两个 Node 侧产物，详见 [`vendor/README.md`](./vendor/README.md)。

| 产物 | 来源 | 运行方式 | 端口 |
|---|---|---|---|
| `vendor/gis`（GIS 引擎） | geoserver-ts 官方 `pnpm bundle` 产物 `server.mjs` | 独立 Node 进程 | 18082 |
| `vendor/ai`（AI 识别） | PyInstaller 单文件 `ai-service.exe` | 独立进程（可选） | 18000 |

- 同步 GIS 产物：`node scripts/sync-gis.mjs [--from <geoserver-node 仓库>]`
- 安装 GIS 原生依赖：`npm install --prefix vendor/gis --omit=dev`（只装 `sharp`）
- 配置里的路径一律是占位符：`{{vendorDir}}`（随包产物目录）、`{{dataDir}}`（用户数据目录）。

## 当前接入状态（本机实测）

四个服务均由本应用托管并实测通过协议级健康检查：

| 服务 | 模式 | 地址 | 实测健康结果 |
|---|---|---|---|
| MySQL 8.0.28 | managed | 127.0.0.1:55306 | `SELECT 1 成功，MySQL 8.0.28` |
| Redis 5.0.14.1 | managed | 127.0.0.1:56379 | `PING → PONG` |
| RuoYi 3.8.9 | managed | 127.0.0.1:19000 | `HTTP 200`（/captchaImage） |
| GeoServer 2.21.4 | managed | 127.0.0.1:18082 | `HTTP 302`（/geoserver/web/） |

端口全部改为独立端口段，避开 `D:\profleProjects\desktop-template`（另一个工程）占用的
13306 / 16379 / 18080 —— 实测曾发生 18081 抢占冲突，应用如实报 `port-conflict` 而不是假装启动成功。
