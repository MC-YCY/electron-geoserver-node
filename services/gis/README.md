# services/gis —— GIS 引擎 sidecar

GeoServer TypeScript Edition 的官方 bundle 产物，由桌面壳作为独立 Node 进程拉起。
**不参与 pnpm workspace，也不由本仓库编译。**

| 项 | 说明 |
|---|---|
| 来源 | geoserver-node 仓库的 `pnpm bundle`（服务端）与 `pnpm web:build`（管理界面） |
| 文件 | `server.mjs`（单文件 ESM）、`optional.txt`（可选能力清单）、`VERSION`（版本+git 短哈希） |
| 管理界面 | `dist/web/`（Vite 构建的 SPA，1.9 MB / 27 个文件），`/geoserver/web` 由它提供 |
| 依赖 | `sharp` 是唯一外置原生依赖（约 20 MB）：`pnpm gis:install` |
| 版本 | **以运行时为准**：`GET /geoserver/rest/about/version.json`；`VERSION` 只记同步时的来源 |

## 为什么 `dist/web` 要一起放进来

`http.webDir` 默认是 **相对 cwd** 的 `dist/web`。缺了它，`/geoserver/web` 只会返回一句
「管理界面尚未构建：请在仓库根运行 pnpm web:build」。

壳启动 GIS 时把 `cwd` 设成**本目录**（`path.dirname(entry)`），所以 `dist/web` 就在期望位置，
不需要额外的 `config.json`（`webDir` 是 camelCase 键，环境变量覆盖不到）。

## 更新产物

在 electron-geoserver-node 仓库里一条命令（不需要本地克隆 geoserver-node）：

```bash
pnpm gis:sync                              # 默认从 gitee 远程浅克隆最新 master 构建（同伴直接跑这条）
pnpm gis:sync --source ../geoserver-node   # 本机已有 geoserver-node 源码时更快
pnpm gis:sync --source <git 地址> --ref <分支|标签>
pnpm gis:sync --no-verify                  # 跳过冒烟验证
```

脚本（`scripts/sync-gis.mjs`）流程：取源（本地目录或临时浅克隆）→ `pnpm install --frozen-lockfile` → `pnpm bundle` + `pnpm web:build`
→ **校验 bundle 内嵌版本 == package.json 版本**（防陈旧 dist）→ 覆盖 `server.mjs` / `optional.txt` / `dist/web` 并写 `VERSION`
→ 缺 sharp 时自动 `npm ci --omit=dev` → 随机空闲端口 + 临时 dataDir 起实例冒烟（`/health` 版本 + `/geoserver/web` 200）→ 清理临时目录。
本地目录带未提交改动时照常构建（方便联调 WIP），`VERSION` 会标记 `-dirty` 并在日志提醒。

> 手工等价步骤（脚本不可用时）：
> ```bash
> # geoserver-node 仓库
> pnpm bundle        # → dist/server.mjs、dist/optional.txt
> pnpm web:build     # → dist/web（管理界面 SPA）
> # 回到本仓库
> cp <geoserver-node>/dist/server.mjs   services/gis/server.mjs
> cp <geoserver-node>/dist/optional.txt services/gis/optional.txt
> rm -rf services/gis/dist/web && cp -r <geoserver-node>/dist/web services/gis/dist/web
> # 更新 VERSION 里的版本 + git 短哈希
> ```

> `dist/web` **要提交**（`.gitignore` 里只忽略 `/apps/*/dist` 与本仓库自己的 `/dist`），
> 否则拉下代码直接 `pnpm dev` 会看到"管理界面尚未构建"。

## 启动约束（壳已按此注入）

| 环境变量 | 值 | 说明 |
|---|---|---|
| `GEOSERVER_TS_DATA_DIR` | `<userData>/gis` | 目录不在程序目录内；安装版也需可写 |
| `GEOSERVER_TS_DEMO` | `false` | 不带演示数据，首启是干净目录 |
| `GEOSERVER_TS__HTTP__PORT` | `18082` | |
| `GEOSERVER_TS__HTTP__HOST` | `127.0.0.1` | **其默认是 `0.0.0.0`，必须覆盖** |
| `NODE_ENV` | `production` | 否则启动会打印一条 `pino-pretty` 不可用的告警 |
| cwd | `services/gis`（打包后 `resources/gis`） | 决定 `dist/web` 的解析位置 |

- `http.publicUrl` / `http.webDir` 都是 camelCase，环境变量覆盖不到，只能写 `GEOSERVER_TS_CONFIG` 指向的 `config.json`；因此靠 cwd 让默认值生效。
- CORS 默认已开（`http.cors = { enabled: true, origins: ['*'] }`），渲染层可直连 18082，无需经 core 代理。
- 默认管理员是公开口令 `admin/geoserver`。接入真实项目时首启改掉，口令放系统凭据存储，不要提交。
- 健康检查用 `GET /health`（存活）；REST / 管理界面 / WMS 分别是 `/geoserver/rest/…`、`/geoserver/web`、`/geoserver/wms`。
