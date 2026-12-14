# services/gis —— GIS 引擎 sidecar

GeoServer TypeScript Edition 的官方 bundle 产物，由桌面壳作为独立 Node 进程拉起。
**不参与 pnpm workspace，也不由本仓库编译。**

| 项 | 说明 |
|---|---|
| 来源 | geoserver-node 仓库的 `pnpm bundle`（产物 `dist/server.mjs`） |
| 文件 | `server.mjs`（单文件 ESM）、`optional.txt`（可选能力清单）、`VERSION`（版本+git 短哈希） |
| 依赖 | `sharp` 是唯一外置原生依赖（约 20 MB）：`pnpm gis:install` |
| 版本 | **以运行时为准**：`GET /geoserver/rest/about/version.json`；`VERSION` 只记同步时的来源 |

## 更新产物

```bash
# 在 geoserver-node 仓库
pnpm bundle

# 回到本项目，覆盖两个文件后更新 VERSION
cp <geoserver-node>/dist/server.mjs services/gis/server.mjs
cp <geoserver-node>/dist/optional.txt services/gis/optional.txt
```

## 启动约束（壳已按此注入）

| 环境变量 | 值 | 说明 |
|---|---|---|
| `GEOSERVER_TS_DATA_DIR` | `<userData>/gis` | 目录不在程序目录内；安装版也需可写 |
| `GEOSERVER_TS_DEMO` | `false` | 不带演示数据，首启是干净目录 |
| `GEOSERVER_TS__HTTP__PORT` | `18082` | |
| `GEOSERVER_TS__HTTP__HOST` | `127.0.0.1` | **其默认是 `0.0.0.0`，必须覆盖** |
| `NODE_ENV` | `production` | 否则启动会打印一条 `pino-pretty` 不可用的告警 |

- `http.publicUrl` 不能用环境变量覆盖（camelCase 键匹配不到），只能写 `GEOSERVER_TS_CONFIG` 指向的 `config.json`。
- 默认管理员是公开口令 `admin/geoserver`。接入真实项目时首启改掉，口令放系统凭据存储，不要提交。
- 健康检查用 `GET /health`（存活）；REST/WMS 路径分别是 `/geoserver/rest/…`、`/geoserver/wms`。
