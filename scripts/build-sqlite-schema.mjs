/**
 * 把 services/java/sql 下的 MySQL 基线脚本转换成 SQLite 可直接执行的 schema / seed。
 *
 * 用法：node scripts/build-sqlite-schema.mjs
 * 产物：services/java/ruoyi-admin/src/main/resources/db/sqlite/{schema-v1,seed-v1}.sql
 *
 * 仅做机械转换，语义规则见 docs/sqlite-migration.md §5.2：
 * - 去掉 ENGINE / CHARSET / COMMENT / auto_increment=NN；
 * - bigint/int/tinyint → INTEGER，varchar/char/text/longtext → TEXT，datetime → TEXT，decimal → NUMERIC；
 * - 自增列 → INTEGER PRIMARY KEY AUTOINCREMENT（复合主键场景改为单列自增 + 其余列 UNIQUE）；
 * - 内联 KEY / UNIQUE KEY → 独立 CREATE INDEX；
 * - sysdate()/now() → datetime('now','localtime')；\' → ''。
 */
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const root = path.resolve(import.meta.dirname, '..')
const ryPath = path.join(root, 'services/java/sql/ry_20240629.sql')
const bizPath = path.join(root, 'services/java/sql/biz_project.sql')
const outDir = path.join(root, 'services/java/ruoyi-admin/src/main/resources/db/sqlite')

/** 去掉行注释，保留字符串内部的 -- */
function stripComments(sql) {
  let out = ''
  let inString = false
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i]
    if (inString) {
      out += ch
      if (ch === '\\') {
        out += sql[i + 1] ?? ''
        i += 1
      } else if (ch === "'") {
        inString = false
      }
      continue
    }
    if (ch === "'") {
      inString = true
      out += ch
      continue
    }
    if (ch === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i += 1
      out += '\n'
      continue
    }
    out += ch
  }
  return out
}

/** 按分号切语句（跳过字符串内的分号） */
function splitStatements(sql) {
  const statements = []
  let current = ''
  let inString = false
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i]
    current += ch
    if (inString) {
      if (ch === '\\') {
        current += sql[i + 1] ?? ''
        i += 1
      } else if (ch === "'") {
        inString = false
      }
      continue
    }
    if (ch === "'") {
      inString = true
      continue
    }
    if (ch === ';') {
      statements.push(current.trim())
      current = ''
    }
  }
  if (current.trim().length > 0) statements.push(current.trim())
  return statements.filter((s) => s.length > 0)
}

/** 按顶层逗号切列/约束（忽略括号与字符串内的逗号） */
function splitTopLevel(body) {
  const items = []
  let current = ''
  let depth = 0
  let inString = false
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i]
    if (inString) {
      current += ch
      if (ch === '\\') {
        current += body[i + 1] ?? ''
        i += 1
      } else if (ch === "'") {
        inString = false
      }
      continue
    }
    if (ch === "'") {
      inString = true
      current += ch
      continue
    }
    if (ch === '(') depth += 1
    if (ch === ')') depth -= 1
    if (ch === ',' && depth === 0) {
      items.push(current.trim())
      current = ''
      continue
    }
    current += ch
  }
  if (current.trim().length > 0) items.push(current.trim())
  return items
}

function mapType(raw) {
  const base = raw.toLowerCase()
  const name = base.replace(/\(.*$/, '')
  if (name === 'bigint' || name === 'int' || name === 'integer' || name === 'tinyint' || name === 'smallint' || name === 'mediumint') {
    return 'INTEGER'
  }
  if (name === 'decimal' || name === 'numeric') return 'NUMERIC'
  if (name === 'double' || name === 'float' || name === 'real') return 'REAL'
  if (name === 'blob' || name === 'longblob' || name === 'mediumblob') return 'BLOB'
  // varchar / char / text / longtext / datetime / date / timestamp / json 一律 TEXT
  return 'TEXT'
}

const indexNames = new Set()

function indexName(name) {
  let candidate = name
  while (indexNames.has(candidate)) candidate = `${candidate}_x`
  indexNames.add(candidate)
  return candidate
}

function convertCreate(statement) {
  const head = /create\s+table\s+(?:if\s+not\s+exists\s+)?([`"\w]+)\s*\(/i.exec(statement)
  if (!head) throw new Error(`无法解析 CREATE TABLE：${statement.slice(0, 60)}`)
  const table = head[1].replace(/[`"]/g, '')
  const bodyStart = head.index + head[0].length
  const bodyEnd = statement.lastIndexOf(')')
  const items = splitTopLevel(statement.slice(bodyStart, bodyEnd))

  const columns = []
  const indexes = []
  let primary = []

  for (const item of items) {
    const lower = item.toLowerCase()
    if (/^primary\s+key/i.test(lower)) {
      const cols = /\((.*)\)/.exec(item)[1]
      primary = cols.split(',').map((c) => c.trim().replace(/[`"]/g, ''))
      continue
    }
    if (/^unique\s+(?:key|index)/i.test(lower)) {
      const m = /^unique\s+(?:key|index)\s+([`"\w]+)\s*\((.*)\)/i.exec(item)
      indexes.push({ unique: true, name: indexName(m[1].replace(/[`"]/g, '')), cols: m[2] })
      continue
    }
    if (/^(?:key|index)\s/i.test(lower)) {
      const m = /^(?:key|index)\s+([`"\w]+)\s*\((.*)\)/i.exec(item)
      indexes.push({ unique: false, name: indexName(m[1].replace(/[`"]/g, '')), cols: m[2] })
      continue
    }
    const col = parseColumn(item)
    if (col) columns.push(col)
  }

  const autoCol = columns.find((c) => c.autoIncrement)
  const compositeWithAuto = autoCol && primary.length > 1

  const columnSql = columns.map((col) => {
    if (col.autoIncrement && col.name === primary[0]) {
      return `  ${col.name} INTEGER PRIMARY KEY AUTOINCREMENT`
    }
    const parts = [`  ${col.name} ${col.type}`]
    if (col.notNull && primary.length === 1 && primary[0] === col.name) {
      // 单列主键在表级声明，列上不再重复 NOT NULL
    } else if (col.notNull) {
      parts.push('NOT NULL')
    }
    if (col.defaultValue !== null) parts.push(`DEFAULT ${col.defaultValue}`)
    return parts.join(' ')
  })

  const tableConstraints = []
  if (primary.length === 1 && !autoCol) {
    tableConstraints.push(`  PRIMARY KEY (${primary[0]})`)
  }
  if (compositeWithAuto) {
    // SQLite 的 AUTOINCREMENT 只能单列，其余主键列降级为唯一约束
    const rest = primary.filter((c) => c !== autoCol.name)
    tableConstraints.push(`  UNIQUE (${rest.join(', ')})`)
  } else if (primary.length > 1) {
    tableConstraints.push(`  PRIMARY KEY (${primary.join(', ')})`)
  }

  const allColumns = [...columnSql, ...tableConstraints].join(',\n')
  const ddl = [`CREATE TABLE IF NOT EXISTS ${table} (\n${allColumns}\n);`]
  for (const idx of indexes) {
    ddl.push(
      `CREATE ${idx.unique ? 'UNIQUE ' : ''}INDEX IF NOT EXISTS ${idx.name} ON ${table} (${idx.cols});`
    )
  }
  return ddl.join('\n')
}

function parseColumn(item) {
  const m = /^([`"\w]+)\s+([\s\S]+)$/.exec(item.trim())
  if (!m) return null
  const name = m[1].replace(/[`"]/g, '')
  let rest = m[2]
  // 先摘掉 COMMENT，避免其中的关键字（如 auto_increment）干扰后续判断
  rest = rest.replace(/\s+comment\s+'(?:[^'\\]|\\.)*'/gi, '')

  const typeMatch = /^([a-zA-Z]+)(\([^)]*\))?/.exec(rest.trim())
  if (!typeMatch) return null
  const type = mapType(typeMatch[1] + (typeMatch[2] ?? ''))
  const tail = rest.slice(typeMatch[0].length)

  const autoIncrement = /auto_increment/i.test(tail)
  const notNull = /not\s+null/i.test(tail)
  let defaultValue = null
  const def = /\bdefault\s+(null|'(?:[^'\\]|\\.)*'|[-\w.]+)/i.exec(tail)
  if (def) {
    const raw = def[1]
    defaultValue = raw.toLowerCase() === 'null' ? 'NULL' : raw.replace(/\\'/g, "''")
  }
  return { name, type, autoIncrement, notNull, defaultValue }
}

function convertInsert(statement) {
  return (
    statement
      .replace(/^insert\s+ignore\s+into/i, 'INSERT OR IGNORE INTO')
      .replace(/^insert\s+into/i, 'INSERT INTO')
      .replace(/sysdate\s*\(\s*\)/gi, "datetime('now','localtime')")
      .replace(/\bnow\s*\(\s*\)/gi, "datetime('now','localtime')")
      .replace(/\\'/g, "''")
      .replace(/\s*;$/, '') + ';'
  )
}

function convertFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8')
  const statements = splitStatements(stripComments(raw))
  const schema = []
  const seeds = []
  for (const statement of statements) {
    if (/^drop\s+table/i.test(statement)) continue
    if (/^create\s+table/i.test(statement)) {
      schema.push(convertCreate(statement))
      continue
    }
    if (/^insert\s+(?:ignore\s+)?into/i.test(statement)) {
      seeds.push(convertInsert(statement))
      continue
    }
    if (/^--/.test(statement) || statement.length === 0) continue
    throw new Error(`未处理的语句（${path.basename(filePath)}）：${statement.slice(0, 80)}`)
  }
  return { schema, seeds }
}

function main() {
  const ry = convertFile(ryPath)
  const biz = convertFile(bizPath)

  fs.mkdirSync(outDir, { recursive: true })

  const schemaHeader = [
    '-- 由 scripts/build-sqlite-schema.mjs 从 services/java/sql/*.sql 生成，请勿手工修改。',
    '-- SQLite schema v1：RuoYi 19 张系统表 + 7 张业务表（Quartz 走内存 JobStore，不建表）。',
    '',
  ].join('\n')
  const seedHeader = [
    '-- 由 scripts/build-sqlite-schema.mjs 生成，请勿手工修改。',
    '-- 基线种子数据：部门/用户/岗位/角色/菜单/字典/参数/定时任务等。',
    '',
  ].join('\n')

  const schemaSql = `${schemaHeader}${[...ry.schema, ...biz.schema].join('\n\n')}\n`
  const seedSql = `${seedHeader}${ry.seeds.join('\n')}\n`

  fs.writeFileSync(path.join(outDir, 'schema-v1.sql'), schemaSql, 'utf8')
  fs.writeFileSync(path.join(outDir, 'seed-v1.sql'), seedSql, 'utf8')

  // 用 SQLite 引擎实跑一遍，确保脚本本身可执行
  const db = new DatabaseSync(':memory:')
  db.exec(schemaSql)
  db.exec(seedSql)
  const tables = db
    .prepare("select name from sqlite_master where type='table' and name not like 'sqlite_%' order by name")
    .all()
    .map((row) => row.name)
  const indexes = db
    .prepare("select count(*) as c from sqlite_master where type='index' and name not like 'sqlite_%'")
    .get().c
  const counts = {
    sys_menu: db.prepare('select count(*) as c from sys_menu').get().c,
    sys_dept: db.prepare('select count(*) as c from sys_dept').get().c,
    sys_config: db.prepare('select count(*) as c from sys_config').get().c,
    sys_job: db.prepare('select count(*) as c from sys_job').get().c,
  }
  const auto = db
    .prepare("insert into sys_job (job_name, job_group, invoke_target) values ('t', 'DEFAULT', 'x')")
    .run()

  console.log(`生成 ${path.relative(root, outDir)}`)
  console.log(`  表 ${tables.length} 张，索引 ${indexes} 个`)
  console.log(`  种子 ${Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(' ')}`)
  console.log(`  sys_job 自增可用：lastInsertRowid=${auto.lastInsertRowid}`)
  console.log(`  表清单：${tables.join(', ')}`)
}

main()
