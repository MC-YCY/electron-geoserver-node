# 桌面壳去 MySQL/Redis、后端切 SQLite 改造规划

> 目标分支：`SQLite`
> 现状基线：RuoYi 3.8.9 + MySQL 8（随包 mysqld）+ Redis（随包 redis-server）；壳侧由 `ServiceManager` 编排 4 个服务（mysql / redis / ruoyi / geoserver）。
> 本文既是设计方案，也是实施清单；每阶段结尾的「验收」是完成判据。

---

## 1. 目标与非目标

### 1.1 目标

1. 服务编排只保留 **ruoyi**（SQLite 单文件库）与 **geoserver** 两个服务。
2. 删除壳侧 MySQL / Redis 的全部代码路径：类型、配置、健康探针、首启初始化、密码托管、数据目录、UI 入口、测试。
3. RuoYi 后端：数据源由 MySQL 改为 SQLite（`org.xerial:sqlite-jdbc`），去除 Redis 依赖，缓存/登录态/验证码改为进程内实现。
4. 数据库 schema 与种子数据归后端所有（版本化初始化），不再由 Node 侧用 `mysql.exe` 灌 SQL。
5. 安装包体积下降：services 内 MySQL(123MB) + Redis(6.7MB) 移除后，NSIS 安装包 365MB → 339MB、解包目录 763MB → 632MB（GeoServer 115MB、JDK/runtime 124MB、Electron 本体仍是主要占用）。

### 1.2 非目标

- **不迁移**历史 MySQL 数据到 SQLite。新架构首装即新库；旧 `userdata/data/mysql`、`userdata/data/redis` 不自动删除，文档提示可手工清理。
- 不引入跨进程共享缓存/多实例部署能力（桌面单 JVM 场景）。
- 不恢复代码生成器（generator）功能；该模块依赖 `information_schema` 与 Druid 的 `DbType.mysql` 解析，SQLite 下不可用。
- 不做服务端多用户并发优化（SQLite 单写者，桌面单用户足够）。

---

## 2. 现状盘点（改造依据）

### 2.1 壳侧（Electron / TypeScript）

| 位置 | 现状 | 处置 |
| --- | --- | --- |
| `packages/shared/src/types.ts:4,6` | `ServiceId` 含 mysql/redis | 收窄为 `'ruoyi' \| 'geoserver'` |
| `packages/config-manager/src/defaults.ts` | 默认端口/模式/可执行文件/MySQL 密码常量 | 删除 mysql/redis 项，新增 SQLite 路径参数 |
| `packages/config-manager/src/schema.ts` | 按 `SERVICE_IDS` 校验 | 随类型收窄自动生效；补 `schemaVersion` 升级 |
| `packages/config-manager/src/ConfigManager.ts:94-104` | `migrateServices` 按旧键合并 | 增加 v1→v2 迁移：丢弃 mysql/redis 键并**回写文件** |
| `packages/service-manager/src/definitions.ts:24-56` | 4 个服务元信息，ruoyi 依赖 mysql/redis | 删除 mysql/redis；ruoyi 依赖清空，与 geoserver 同层并行 |
| `packages/service-manager/src/supervisor.ts:388-400,610-625` | mysql/redis 探针、MySQL 首启初始化调用 | 删除；保留 http 探针 |
| `packages/service-manager/src/mysql-init.ts`（303 行） | mysqld 初始化 + 建库 + 灌 SQL | **整文件删除**，职责移交后端 |
| `packages/health-check/src/mysql.ts`、`redis.ts` | 协议探针 | 删除，`index.ts` 去掉导出 |
| `package.json:28` | `mysql2` 依赖 | 删除（含 lockfile） |
| `apps/desktop/src/main/index.ts:30,136-145` | 凭据注入 mysql/redis 默认密码 | 删除默认注入；`--set-secret` 能力保留但不再预置 |
| `apps/desktop/src/main/paths.ts:96-101` | 创建 mysql/redis 数据目录 | 改创建 `data/ruoyi`、`data/geoserver/data_dir` |
| `apps/desktop/src/main/ipc.ts:374,514-515` | 日志默认 serviceId=mysql；诊断包脱敏 mysql/redis 密码 | 默认改 `ruoyi`；密码脱敏列表清空 |
| `apps/renderer/src/views/service/config/index.vue` | 服务标签/健康说明/凭据管理均含 mysql、redis | 删除凭据区块与 mysql 专有 `user` 字段 |
| `apps/renderer/src/views/service/{overview,logs}/index.vue` | 默认选中 `mysql` | 改 `ruoyi` |
| `apps/renderer/src/views/startup/index.vue:46-57,204-260,377` | 首启端口表单含 mysql/redis；防火墙提示写 mysqld/redis-server | 只留 ruoyi/geoserver；提示改 java |
| `packages/*/src/__tests__` | levels/definitions/schema/redis 探针用例 | 更新或删除 |

### 2.2 后端（`services/java`，RuoYi 3.8.9 / Java 8 / Spring Boot 2.5.15）

| 领域 | 现状 | 影响 |
| --- | --- | --- |
| 驱动 | `ruoyi-admin/pom.xml:40-44` 引入 `mysql:mysql-connector-java` | 换 `org.xerial:sqlite-jdbc` |
| 连接池 | Druid 1.2.23（`ruoyi-framework/pom.xml:32-36`、`ruoyi-generator/pom.xml:32-36`），自研 `DynamicDataSource`（master/slave），`@DataSource` 全仓仅 1 处 | **保留 Druid**，只改 yml；Java 装配类不动 |
| 数据源配置 | `ruoyi-admin/src/main/resources/application-druid.yml`：`driverClassName: com.mysql.cj.jdbc.Driver`、`url: jdbc:mysql://127.0.0.1:${GIS_AI_MYSQL_PORT:55306}/gis_ai?...`、`validationQuery: SELECT 1 FROM DUAL`、`maxActive: 20`、`filter.wall` | 改 URL/驱动/校验语句/池大小；**wall 必须关**（Druid 1.2.23 无 SQLite wall 规则资源，`WallFilter.init` 会 NPE） |
| 分页 | `application.yml:110-113` `pagehelper.helperDialect: mysql` | 改 `sqlite`（PageHelper 5.3.3 有该别名） |
| Redis | 仅 `spring-boot-starter-data-redis` + `commons-pool2`（`ruoyi-common/pom.xml:98-108`）；15 个类使用，全部是「带 TTL 的进程内 KV」；无分布式锁 / pub-sub / Spring Session / `@Cacheable` | 本地缓存替换，保留 `RedisCache` 接口 |
| 硬耦合 | `RedisConfig`（RedisTemplate + Lua 限流脚本）、`RateLimiterAspect`（无任何 `@RateLimiter` 使用）、`CacheController`（Redis `INFO/DBSIZE` 运维接口） | `RedisConfig`/序列化器/限流切面删除；`CacheController` 下线（jar 内无内置管理前端，`BOOT-INF/classes/static` 为空） |
| SQL 方言 | 26 个 Mapper XML 中 21 个含 MySQL 专有写法：`sysdate()` 35 处、`DATE_FORMAT` 14 处、`CONCAT('%',?,'%')` 34 处、`FIND_IN_SET` 3 处 + `DataScopeAspect:138`、`TRUNCATE` 3 处、`ON DUPLICATE KEY UPDATE` 1 处、`information_schema` 4 条 | 全部改写，见 §5.3 |
| DDL | 4 个脚本 40 张表 245 行种子：`ENGINE=InnoDB` 40、`AUTO_INCREMENT` 38、内联 `KEY` 25、`utf8mb4` 10、`COMMENT` 472、`sysdate()` 153 | 重写为 SQLite DDL + 种子，见 §5.2 |
| Quartz | `ScheduleConfig` 整类被注释，实际走 RAMJobStore，`QRTZ_*` 11 张表运行期零访问 | 不建表、不迁移，保持内存调度 |
| 初始化 | 后端无 Flyway/Liquibase/`schema.sql`；schema 由壳侧 `mysql-init.ts` 用 `mysql.exe` 导入 | 新增后端版本化初始化器，见 §5.1 |
| 生成器 | `GenTableMapper.xml:80-111` 查 `information_schema`；`GenController.java:135` 用 `DbType.mysql` 解析 DDL | 运行时不引入 `ruoyi-generator`（源码保留） |

---

## 3. 架构决策

### D1. SQLite 文件位置

`{{dataDir}}/data/ruoyi/gis.db`（`dataDir` 即绿色版程序目录旁 `userdata`、安装版 `%APPDATA%`）。

- 由壳在启动参数中显式传入，禁止依赖进程工作目录（安装到 Program Files 时不可写）。
- WAL 模式会在同目录产生 `gis.db-wal` / `gis.db-shm`，同属该目录。
- yml 内保留开发态缺省 `${gis.db.path:${user.dir}/userdata/data/ruoyi/gis.db}`。

### D2. 连接池保留 Druid

只改 yml 与驱动依赖，零 Java 装配改动，风险最低。池大小按 SQLite 单写者收敛：`initialSize: 1`、`minIdle: 1`、`maxActive: 4`；`validationQuery: SELECT 1`；关闭 `wall`，保留 `stat`（慢 SQL 观测）。

### D3. 初始化归属后端

新增 `ruoyi-admin` 启动期初始化器：读 `PRAGMA user_version`，为 0 时执行 `db/sqlite/schema-v1.sql` + `seed-v1.sql` 并置 `user_version=1`；后续版本按 `migration-vN.sql` 递增。壳侧只负责创建目录、传路径。

- 好处：schema 与 jar 同版本发布，安装包不必再带 `java/sql`；避免「每次启动 DROP TABLE」的历史隐患（现 `mysql-init.ts` 只在数据目录无效时执行，与注释不符）。
- 校验：`node:sqlite`（本机 Node 24 / SQLite 3.53.4）可在提交前本地跑通脚本。

### D4. Redis → `LocalCacheStore`

保留 `RedisCache` 的类名与方法签名（9 个业务调用点零改动），内部换为：

```java
ConcurrentHashMap<String, Entry>  // Entry = value + expireAt(null 表示永不过期)
```

- `put(k,v)` / `put(k,v,ttl,unit)` / `get` / `remove` / `hasKey` / `keys(pattern)`；惰性过期 + 60s 后台清理线程。
- `keys()` 返回快照，避免在线用户遍历时并发修改。
- 删除未使用的 List/Set/Hash 封装方法。
- 不引入 Caffeine：Java 8 下需锁 2.9.x，而现有语义（惰性 TTL + 前缀枚举）用 JDK 容器即可，少一个依赖。

### D5. 生成器移出运行时

`ruoyi-admin/pom.xml` 去掉 `ruoyi-generator` 依赖；`GenController`/`GenTableMapper` 等不再进入 jar。源码模块保留，便于将来用 SQLite 元数据重写。

### D6. Quartz 保持内存 JobStore

不建 `QRTZ_*` 表，不引入 SQLite 版 `StdJDBCDelegate`。任务定义仍在 `sys_job`，启动时灌入 RAMJobStore。

### D7. 不做旧数据迁移

首装建新库并导入种子数据；旧 MySQL 库保留在磁盘上，由部署文档说明手工清理。

---

## 4. 分阶段实施

### P1. 壳侧精简（TS / Vue）

1. `packages/shared/src/types.ts`：`ServiceId = 'ruoyi' | 'geoserver'`，`SERVICE_IDS` 同步。
2. `packages/config-manager`：
   - `defaults.ts`：只保留 ruoyi/geoserver 的端口、模式、可执行文件、健康路径；删除 `DEFAULT_MYSQL_PASSWORD`、`DEFAULT_REDIS_PASSWORD`；`CONFIG_SCHEMA_VERSION` 提到 2；ruoyi 参数新增
     `--gis.db.path={{dataDir}}/data/ruoyi/gis.db`、`--ruoyi.profile={{dataDir}}/data/ruoyi/uploadPath`。
   - `ConfigManager.ts`：`migrateServices` 检出旧版本或残留 mysql/redis 键时，丢弃并**回写** `services.config.json`。
3. `packages/service-manager`：
   - `definitions.ts`：删除 mysql/redis 元信息；ruoyi `dependencies: []`、`startPhase: 1`；geoserver 同为 1。
   - `supervisor.ts`：删 `ensureMySQLInitialized` 调用与 import、`mysql`/`redis` 探针分支；注释里 mysqld 措辞改为通用进程。
   - 删除 `mysql-init.ts`。
4. `packages/health-check`：删 `mysql.ts`、`redis.ts` 及导出与测试。
5. `apps/desktop`：`paths.ts` 目录清单、`index.ts` 凭据默认值、`ipc.ts` 默认服务与脱敏列表。
6. `apps/renderer`：启动页端口表单/防火墙提示、服务配置页（标签、健康说明、凭据区块、user 字段）、overview/logs 默认选中。
7. `package.json` 移除 `mysql2`；`pnpm install` 更新 lockfile。
8. 测试：更新 `levels.test.ts`（期望 `[['ruoyi','geoserver']]`）、`definitions.test.ts`、`schema.test.ts`；删除 `redis.test.ts`；新增「配置不含 mysql/redis」「ruoyi 参数含 gis.db.path」用例。

**验收**：`pnpm typecheck` 通过；`pnpm test` 全绿；`grep -ri "mysql\|redis" apps packages` 仅剩历史注释/迁移说明。

### P2. SQLite schema 与种子数据

1. 新增 `services/java/ruoyi-admin/src/main/resources/db/sqlite/`：
   - `schema-v1.sql`：26 张表（ry 19 + biz 7），SQLite DDL；
   - `seed-v1.sql`：245 行种子（菜单/角色/部门/字典/参数/岗位/任务）；
   - `migration-v2.sql`（占位，证明版本机制可用）。
2. SQLite 化规则（由 MySQL 脚本机械转换 + 人工复核）：
   - `bigint(20)` → `INTEGER`；`int(4)`/`tinyint(1)` → `INTEGER`；`datetime` → `TEXT`；`decimal(p,s)` → `NUMERIC`；`longtext`/`text` → `TEXT`；`char(1)` 保留 `TEXT`（`'0'/'1'` 语义）。
   - `xxx_id bigint(20) not null auto_increment` → `xxx_id INTEGER PRIMARY KEY AUTOINCREMENT`。
   - 复合主键 + 自增（`sys_job`）→ `job_id INTEGER PRIMARY KEY AUTOINCREMENT` + `UNIQUE(job_name, job_group)`。
   - 内联 `KEY idx_x (col)` / `UNIQUE KEY uk_x (cols)` → 独立 `CREATE INDEX` / `CREATE UNIQUE INDEX`（唯一键必须建，`ON CONFLICT` 依赖）。
   - 删除 `ENGINE=InnoDB`、`DEFAULT CHARSET=utf8mb4`、`COMMENT '...'`、`auto_increment=NNN`、`ROW_FORMAT`。
   - `sysdate()` → `datetime('now','localtime')`；`now()` 同理。
   - 表名/列名保持小写，与现有 Mapper 一致。
3. 种子数据：`sysdate()` 替换为字面量时间（固定值便于比对），`\'` 转义改为 `''`；外键约束不启用（`PRAGMA foreign_keys` 保持默认关，避免种子插入顺序依赖）。
4. 用 `node:sqlite` 建内存库依次执行 schema + seed，断言：表数 26、`sys_menu` 行数、`sys_job` 自增可用、`sys_config` 主键可查。

**验收**：脚本在 `node:sqlite` 下零报错；表清单与 §2.2 一致。

### P3. 后端依赖与数据源切换

1. `services/java/pom.xml`：`dependencyManagement` 增加 `org.xerial:sqlite-jdbc`（建议 3.46.1.3，兼容 Java 8）、删除 PageHelper 的 mysql 假设无需改坐标。
2. `ruoyi-admin/pom.xml`：`mysql:mysql-connector-java` → `org.xerial:sqlite-jdbc`；移除 `ruoyi-generator` 依赖。
3. `application-druid.yml` 目标形态（保留全部被 `DruidProperties` `@Value` 读取的键，只改值，避免启动失败）：

```yaml
spring:
  datasource:
    type: com.alibaba.druid.pool.DruidDataSource
    driverClassName: org.sqlite.JDBC
    druid:
      master:
        url: jdbc:sqlite:${gis.db.path:${user.dir}/userdata/data/ruoyi/gis.db}?journal_mode=WAL&busy_timeout=5000&synchronous=NORMAL
        username:
        password:
      slave:
        enabled: false
      initialSize: 1
      minIdle: 1
      maxActive: 4
      validationQuery: SELECT 1
      # connectTimeout/socketTimeout/timeBetweenEvictionRuns 等 MySQL 语义项保留键位但按 SQLite 调整或留空
      filter:
        stat:
          enabled: true
          log-slow-sql: true
          slow-sql-millis: 1000
```

   - 删除 `filter.wall` 块；`webStatFilter`/`statViewServlet` 可保留（本地回环）。
4. `application.yml:110-113`：`helperDialect: sqlite`。
5. 新增 `ruoyi-admin` 初始化器（`@Component implements ApplicationRunner`）：
   - 取连接 → `PRAGMA user_version` → 0 时用 `ScriptUtils.executeSqlScript` 依次执行 `db/sqlite/schema-v1.sql`、`seed-v1.sql` → `PRAGMA user_version = 1`；
   - 事务包裹；失败时抛出并阻止 ruoyi 进入 running（健康检查会失败，启动页可见）。
6. 壳侧 ruoyi 参数（`defaults.ts`）与后端 `gis.db.path` 对齐；`paths.ts` 预创建目录。

**验收**：`mvn -q -DskipTests package` 成功；`java -jar gis-service.jar --gis.db.path=<临时路径> --server.port=19000` 起得来，`/captchaImage` 返回 200，库文件与 `-wal` 生成，二次启动不重复建表。

### P4. Mapper 方言改写

按 §5.3 规则批量替换，逐文件复核：

- 时间：`sysdate()` → `datetime('now','localtime')`（35 处 / 20 文件）。
- 日期格式化：`DATE_FORMAT(x,'%Y%m%d')` → `strftime('%Y%m%d', x)`（14 处 / 6 文件）。
- 字符串拼接：`CONCAT('%',#{x},'%')` → `'%'||#{x}||'%'`（34 处 / 17 文件）。
- 部门数据权限：`FIND_IN_SET(#{deptId}, ancestors)` → `instr(','||ancestors||',', ','||#{deptId}||',') > 0`；`DataScopeAspect:138` 同步。
- 清表：`TRUNCATE TABLE x` → `DELETE FROM x`（3 处），不再重置自增（与 MySQL 行为差异记入验收说明）。
- Upsert：`ON DUPLICATE KEY UPDATE c=values(c)` → `ON CONFLICT(<uk列>) DO UPDATE SET c=excluded.c`（`TowerIdentifyStateMapper.xml:22-26`）。
- `CAST(x AS CHAR)` → `CAST(x AS TEXT)`（1 处）。
- `LIMIT 1`、`IFNULL`、反引号：SQLite 兼容，保留。
- `information_schema` / `DbType.mysql`：随 generator 移出，不再处理。

**验收**：`grep -rn "sysdate\|DATE_FORMAT\|FIND_IN_SET\|ON DUPLICATE\|TRUNCATE\|information_schema" services/java/*/src/main/resources/mapper` 为空；后端启动后逐项冒烟（§7）。

### P5. 去 Redis

1. `ruoyi-common/pom.xml`：删 `spring-boot-starter-data-redis`、`commons-pool2`。
2. 新增 `ruoyi-common/.../core/redis/LocalCacheStore.java`（键值 + TTL + 前缀枚举）。
3. 改写 `RedisCache.java`：内部委托 `LocalCacheStore`，公开方法签名不变；删除零调用的 List/Set/Hash 方法。
4. `DictUtils.java:42`：`JSONArray` → `List<SysDictData>`。
5. 删除 `RedisConfig.java`、`FastJson2JsonRedisSerializer.java`、`RateLimiterAspect.java`（及无使用点的 `RateLimiter`/`LimitType` 注解）、`CacheController.java`。
6. `application.yml`：删除 `spring.redis` 整块（68-89 行）。
7. `SysUserOnlineController`：`keys()` 结果先复制为 `ArrayList` 再遍历。

**验收**：后端启动无 `<NoSuchBeanDefinitionException: RedisTemplate>`；登录/验证码/密码锁定/字典/参数/在线用户/强退全链路通过。

### P6. 打包与文档

1. `electron-builder.yml`：`extraResources.filter` 增加
   `!mysql/**`、`!redis/**`、`!python/**`（已有）、`!java/sql/**`、`!runtime/jdk8/lib/**`（已有）。
2. 更新 `README.md` / `services/README.md`：服务清单、数据目录、旧数据清理说明、SQLite 文件位置。
3. 重新打包：`pnpm run package:win:dir`（先删 `release/win-dir`）→ NSIS `--prepackaged`；记录安装包体积对比。
4. 首启冒烟：安装 → 启动页只列 2 个服务 → 进入业务 → 登录 → 重启应用数据仍在。

**验收**：安装包可安装、可启动；`gis.db` 在预期目录；体积对比达标。

---

## 5. 关键设计细节

### 5.1 初始化时序

```
ruoyi 进程启动
  └─ ApplicationRunner（@Order 最高）
       ├─ 取 DataSource 连接
       ├─ PRAGMA user_version  → 0
       ├─ 事务开始
       │    ├─ schema-v1.sql（CREATE TABLE IF NOT EXISTS + CREATE INDEX）
       │    ├─ seed-v1.sql（INSERT OR IGNORE）
       │    └─ PRAGMA user_version = 1
       └─ 提交（失败回滚，ruoyi 启动失败，健康检查红）
```

- 版本只增不减；后续结构变更新增 `migration-vN.sql`，执行后 `user_version = N`。
- 用 `INSERT OR IGNORE` 而非裸 `INSERT`，便于重复执行幂等（`sys_config` 等有主键/唯一键）。

### 5.2 SQLite DDL 约定

```sql
CREATE TABLE IF NOT EXISTS sys_user (
  user_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  dept_id     INTEGER,
  user_name   TEXT    NOT NULL,
  nick_name   TEXT    NOT NULL,
  create_time TEXT,
  status      TEXT    DEFAULT '0'
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_sys_user_user_name ON sys_user(user_name);
```

- 所有时间列 `TEXT`，统一 `yyyy-MM-dd HH:mm:ss`（与 `datetime('now','localtime')` 输出一致）。
- 不写 `COLLATE NOCASE`（会影响既有唯一索引语义），账号重名判断保持现有 `checkUserNameUnique` 逻辑，风险见 §6。
- `decimal` → `NUMERIC`，MyBatis 映射 `BigDecimal` 时按字符串读取，避免精度漂移（验收项）。

### 5.3 方言替换对照

| MySQL | SQLite | 备注 |
| --- | --- | --- |
| `sysdate()` | `datetime('now','localtime')` | 必须带 `localtime`，否则差 8 小时 |
| `DATE_FORMAT(t,'%Y%m%d')` | `strftime('%Y%m%d', t)` | 入参为字符串时同样有效 |
| `CONCAT(a,b,c)` | `a\|\|b\|\|c` | 3 参数以上逐个改，勿留 `concat()` |
| `FIND_IN_SET(x, list)` | `instr(','\|\|list\|\|',', ','\|\|x\|\|',') > 0` | 数据权限核心逻辑，需单独用例 |
| `TRUNCATE TABLE t` | `DELETE FROM t` | 自增不重置 |
| `ON DUPLICATE KEY UPDATE c=values(c)` | `ON CONFLICT(uk) DO UPDATE SET c=excluded.c` | 依赖唯一索引存在 |
| `SELECT 1 FROM DUAL` | `SELECT 1` | 仅 Druid 校验语句 |
| `CAST(x AS CHAR)` | `CAST(x AS TEXT)` | — |
| `LIMIT 1` / `IFNULL` / 反引号 | 原样保留 | 兼容 |

---

## 6. 风险与对策

| 风险 | 影响 | 对策 |
| --- | --- | --- |
| `SQLITE_BUSY`（单写者） | 识别结果批量写入、定时任务并发时偶发失败 | WAL + `busy_timeout=5000` + `maxActive: 4`；如仍出现，写路径加应用层串行化 |
| `FIND_IN_SET` 改写错误 | 数据权限越权或数据不可见 | 单独用例覆盖「部门及其子部门」查询 |
| `sysdate()` 遗漏 | 时间差 8 小时 / 排序错乱 | 全量 grep 清零后再验收 |
| `sys_job` 复合主键 + 自增 | `useGeneratedKeys` 拿不到 job_id | 改为单列自增 + `UNIQUE(job_name, job_group)` |
| 唯一索引遗漏 | `ON CONFLICT` 报错 / 重复数据 | DDL 中所有 `UNIQUE KEY` 转 `CREATE UNIQUE INDEX`，用脚本断言索引数 |
| 大小写敏感差异 | 账号/编码查重行为变化 | 验收覆盖重复账号、角色编码、字典类型；必要时对相关列建 `COLLATE NOCASE` 索引 |
| `decimal` 精度 | 面积/经纬度/置信度精度漂移 | 列用 `NUMERIC`，Java 侧按 `BigDecimal` 读取，抽样比对 |
| Druid `wall` 启用 | 启动即 NPE | 明确关闭 wall，只留 stat |
| 旧配置文件残留 | 校验失败回退默认、日志噪音 | schemaVersion 升 2，迁移时丢弃 mysql/redis 并回写 |
| 生成器残留路由 | 500 | 不打包 generator，源码保留 |
| 安装到 Program Files 后不可写 | `user.dir` 下的 uploadPath / db 写失败 | 全部走 `{{dataDir}}` 显式参数 |

**回滚**：所有改动集中在 `SQLite` 分支；后端可通过恢复 `pom.xml` + `application-druid.yml` + 原 SQL 脚本回到 MySQL，壳侧回退 `git revert`。

---

## 7. 测试与验收清单

### 7.1 自动化

- `pnpm typecheck`、`pnpm test`（壳侧单测全部更新后）。
- `node:sqlite` 脚本校验：schema + seed 可执行、表数/索引数断言。
- `mvn -q -DskipTests package`（含新依赖下载）。
- 壳侧 `grep` 断言：`mysql|redis` 无代码引用。

### 7.2 手工冒烟（后端 + 壳）

| 场景 | 期望 |
| --- | --- |
| 首启 | 启动页只有 ruoyi、geoserver；ruoyi 就绪后进入业务 |
| 登录 | 验证码获取/校验、登录、30 分钟免登录、剩余 <20 分钟自动续期 |
| 退出/强退 | 退出后 token 失效；在线用户列表可强退 |
| 密码锁定 | 连续 5 次错误锁 10 分钟，成功后计数清零 |
| 字典/参数 | 修改后立即生效；`resetCache` 后全量刷新 |
| 数据权限 | 部门管理员仅见本部门及子部门数据 |
| 业务写入 | 识别结果 upsert 覆盖旧值；项目/图层 CRUD 正常 |
| 定时任务 | `sys_job` 任务可启停、执行日志落库 |
| 重启 | 数据保留；不重复建表/导入种子 |
| 打包安装 | 安装后启动、数据写用户目录、卸载不影响数据 |

---

## 8. 工作量与里程碑

| 阶段 | 主要内容 | 预估 |
| --- | --- | --- |
| P1 | 壳侧精简 + 测试更新 | 0.5 天 |
| P2 | SQLite schema/种子 + 校验脚本 | 0.5–1 天 |
| P3 | 依赖/数据源/初始化器 + 首次构建 | 0.5 天 |
| P4 | Mapper 方言改写（21 文件） | 1 天 |
| P5 | 去 Redis（本地缓存 + 删除 Bean） | 0.5–1 天 |
| P6 | 打包、体积对比、文档、冒烟 | 0.5 天 |

合计约 3.5–4 个工作日；P4 与 P5 可并行推进，P6 依赖全部完成。

---

## 9. 假设与待确认

1. **SQLite 版后端由本仓库源码构建**（`services/java` 已含全部模块与 Maven/JDK），不依赖外部交付的 jar。若使用外部 jar，§4 P3-P5 作废，仅保留 P1/P2/P6。
2. 部署形态为单用户桌面，单 JVM；不要求多实例共享缓存。
3. 旧 MySQL 数据不做迁移（D7）。
4. 管理端前端（RuoYi UI）不随包分发（jar 内 `static` 为空），因此下线 `CacheController` 与生成器不影响桌面用户。
5. SQLite 版本以 `sqlite-jdbc` 内置为准（需支持 `ON CONFLICT ... DO UPDATE`，3.24+ 即可）。

---

## 10. 实施进度（2026-12-11）

| 阶段 | 状态 | 说明 |
| --- | --- | --- |
| P1 壳侧精简 | ✅ 完成 | `ServiceId` 收窄为 ruoyi/geoserver；删除 mysql-init 与 mysql/redis 探针；配置迁移自动丢弃旧服务并回写；UI 入口与单测同步。`pnpm typecheck` 通过，`pnpm test` 51 用例通过 |
| P2 SQLite schema | ✅ 完成 | `scripts/build-sqlite-schema.mjs` 生成 26 张表 + 18 索引 + 245 行种子；`node:sqlite` 实跑通过，`sys_job` 自增可用 |
| P3 数据源切换 | ✅ 完成 | `sqlite-jdbc 3.46.1.3`；Druid 改 SQLite + WAL + `busy_timeout`、关闭 wall；`SqliteSchemaInitializer` 在 DataSource 就绪前完成建库；`gis-service.jar` 已替换 |
| P4 方言改写 | ✅ 完成 | 19 个 Mapper XML 改写（sysdate/date_format/concat/find_in_set/truncate/cast/upsert）；`DataScopeAspect` 同步；generator 不再打包 |
| P5 去 Redis | ✅ 完成 | 依赖与 `spring.redis` 配置移除；`LocalCacheStore` 替换 `RedisCache` 内部实现；删除 RedisConfig/序列化器/限流切面/缓存监控控制器 |
| P6 打包与文档 | ✅ 完成 | `electron-builder.yml` 已过滤 mysql/redis/java-sql；README 与 services/README 已更新；`package:win:dir` 与 NSIS 已重建：安装包 365MB → **339MB**，解包 763MB → **632MB**，产物内仅剩 geoserver/java/runtime |

### 冒烟结果（真实 jar + SQLite + 无 Redis）

- 首启自动建库：库文件、`-wal`/`-shm` 生成，`PRAGMA user_version = 1`；二次启动跳过初始化。
- 接口：`/captchaImage`、`/login`、`/getInfo`、`/getRouters`、用户/部门/角色/岗位/字典/参数/定时任务/在线用户列表、
  `/business/project/list`、`/business/group/list` 均 200。
- 写入路径：新建岗位的 `createTime` 落库为 `yyyy-MM-dd HH:mm:ss`（自定义日期 TypeHandler 生效）。
- 定时任务：触发内置任务后 `sys_job_log` 正常落库。
- 语义校验：`instr` 版本的“部门及子部门”查询返回预期集合；`ON CONFLICT` upsert 覆盖旧值且行数不增。
- 业务链路（工程 → 杆塔 → 手动标注 → 编辑 → 删除）：
  - `POST /business/identify/result` 写入结果并 upsert `biz_tower_identify_state`（tower+category 唯一）；
  - `PUT /business/identify/result/{id}` 更新 GeoJSON 与面积，`area=200.5` 以 NUMERIC 精度读回，`edited` 置 1；
  - `DELETE` 后结果与状态行按既有逻辑清理；
  - 无已发布影像时提交识别返回“该分组尚未发布影像，无法识别”，说明业务校验未被方言改写破坏。
- 打包一致性：`release/win-dir` 内 `gis-service.jar` 与仓库产物 SHA-256 一致。

### 后续必做

1. 安装包 GUI 冒烟：在干净 Win10 安装 `release/win-nsis/GIS Desktop-0.1.0-x64.exe`，确认首启只拉起 2 个服务、库文件落在用户目录（当前环境未执行安装）。
2. 杆塔 Excel 导入（`POST /business/project` 传 `towerFilePath`）与真实 AI 初筛（依赖 Python 服务）尚未跑通；这两条路径的 SQL 已纳入方言改写范围。
3. 如需保留历史数据，另做 MySQL → SQLite 导出/导入工具（当前明确不迁移）。

