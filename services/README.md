# services —— 后端服务目录（源码 + 运行期产物）

本目录存放 GIS-AI 应用的后端服务与运行时。**SQLite 分支起不再随包分发 MySQL / Redis**，
桌面壳只编排 RuoYi（内置 SQLite 单文件库）与 GeoServer 两个服务。

```
services/
├── geoserver/     # 内置 GeoServer（start.jar + data_dir 模板 + webapps 等）
│   ├── start.jar
│   ├── data_dir/
│   └── README.md
├── java/          # Java 业务后端（RuoYi-Vue 3.8.9 多模块，Spring Boot 2.5.15 + Java 8）
│   ├── pom.xml                # 若依根 POM（ruoyi-admin/common/framework/system/quartz/generator）
│   ├── ruoyi-admin/…          # 启动模块，内含 db/sqlite 建库脚本（打进 jar）
│   ├── sql/                   # 历史 MySQL 基线脚本，仅作为 SQLite DDL 的转换来源，不再随包/执行
│   ├── gis-service.jar        # fat jar（由 ruoyi-admin 打包产物复制而来）
│   └── README.md
├── python/        # Python AI 服务（FastAPI），尚未纳入服务编排，不随包
└── runtime/       # 运行时（内置 JDK / Maven）
    ├── jdk8/                # 内置 JDK 8（免安装 Java，服务运行依赖）
    └── apache-maven/        # 内置 Maven（构建机专用）
```

> `mysql/`、`redis/` 目录仍在仓库中保留历史产物，但已从 `electron-builder.yml`
> 的 `extraResources` 过滤掉，安装包不再包含（约 455MB）。

## 服务与端口

| 服务      | 技术栈                 | 端口  | 健康检查 | 说明                                                     |
| --------- | ---------------------- | ----- | -------- | -------------------------------------------------------- |
| java      | RuoYi-Vue 3.8.9（若依） | 19000 | HTTP `/captchaImage` | 业务后端：RBAC/系统/监控/定时任务；数据库为本地 SQLite 文件 |
| geoserver | GeoServer              | 18082 | HTTP `/geoserver/web/` | 地图 / WMS / WFS 服务                                    |
| python    | Python + FastAPI       | 18000 | —        | AI 推理后端，暂未纳入编排                                |

- 端口默认值集中在 `packages/config-manager/src/defaults.ts`，随 `services.config.json` 落盘；
  桌面壳支持 `{{port}}` / `{{host}}` / `{{dataDir}}` 占位符，启动前展开为运行时值。
- 目录含中文等非 ASCII 字符时由桌面壳走 ASCII Junction 别名，保证 Java / GeoServer 可正常读取。

## 运行方式

全部服务由桌面主进程的 `ServiceManager`（`packages/service-manager`）拉起：

```
阶段一（并行）：java / geoserver
        └──> 两者都就绪（running 或 degraded）后才允许进入业务模块
```

- **开发模式**：`services/java/gis-service.jar` 与 `services/geoserver/start.jar` 通过内置
  `services/runtime/jdk8` 运行。
- **打包模式**：全部使用内置 jar / JDK，用户零依赖。
- 首启若被 Windows 防火墙拦截，请允许 `java.exe` 访问本机端口。

## SQLite 数据库

- 库文件：`{{dataDir}}/data/ruoyi/gis.db`（绿色版为程序目录旁 `userdata`，安装版为 `%APPDATA%`），
  同目录还有 `gis.db-wal` / `gis.db-shm`；整目录可直接备份。
- 建库由后端自己在首启时完成：`ruoyi-admin/src/main/resources/db/sqlite/schema-v1.sql`
  + `seed-v1.sql`，以 `PRAGMA user_version` 记录版本，只执行一次；后续升级按版本号做增量迁移。
- 连接串由桌面壳通过 `--gis.db.path=<绝对路径>` 注入，后端 `application-druid.yml` 中为
  `jdbc:sqlite:${gis.db.path}`，并开启 WAL + `busy_timeout`；连接池收敛到 `maxActive: 4`（SQLite 单写者）。
- **不迁移历史 MySQL 数据**：旧的 `userdata/data/mysql`、`userdata/data/redis` 不会被自动读取或删除，
  需要清理时手工删除即可。
- `services/java/sql/*.sql` 是 MySQL 时代的基线脚本，仅用于生成 SQLite 脚本
  （`scripts/build-sqlite-schema.mjs`），运行期不再执行。

## Java 若依（RuoYi-Vue 3.8.9）说明

- 默认账号 `admin/admin123`；验证码、登录态、密码重试计数、字典/参数缓存都改为**进程内缓存**
  （`LocalCacheStore`），不再依赖 Redis。
- 若依端口经 `--server.port` 注入（缺省 19000），只监听 `127.0.0.1`。
- 构建：在 `services/java` 下执行
  `../../services/runtime/apache-maven/bin/mvn -DskipTests package`，
  产物为 `ruoyi-admin/target/ruoyi-admin.jar`，复制为 `java/gis-service.jar` 后即可被桌面壳拉起。
- 代码生成器依赖 `information_schema` 与 MySQL 方言，SQLite 版不打包该模块（源码保留）。
- 业务扩展：在若依模块内按 `controller/service/mapper/domain` 分层新增业务即可，
  Mapper 中避免 MySQL 专有语法（见 `docs/sqlite-migration.md` 的方言对照表）。
