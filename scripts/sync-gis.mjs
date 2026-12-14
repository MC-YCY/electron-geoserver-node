/**
 * 同步 GIS 引擎产物（geoserver-ts）到 vendor/gis。
 *
 * 背景：桌面端不把 geoserver-ts 的 45 个包并进本仓库，而是消费它的官方 bundle 产物，
 * 以独立 Node 进程运行（见 docs/node-rewrite-plan.md D5）。
 *
 * 用法：
 *   node scripts/sync-gis.mjs                    # 默认源 D:/profleProjects/geoserver-node
 *   node scripts/sync-gis.mjs --from ../geoserver-node
 *
 * 步骤：
 *   1. 校验源仓库存在 dist/server.mjs（源仓库需先 `pnpm bundle`）
 *   2. 拷贝 server.mjs / optional.txt，并写入 VERSION（版本 + git 短哈希）
 *   3. 打印下一步（安装 sharp 原生依赖、跑冒烟）
 */
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEST = join(ROOT, 'vendor', 'gis');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const source = resolve(arg('from', 'D:/profleProjects/geoserver-node'));
const serverMjs = join(source, 'dist', 'server.mjs');

try {
  const s = await stat(serverMjs);
  if (!s.isFile()) throw new Error('not a file');
} catch {
  console.error(`找不到 ${serverMjs}`);
  console.error('请先在源仓库执行 `pnpm bundle` 生成 dist/server.mjs');
  process.exit(1);
}

await mkdir(DEST, { recursive: true });
await copyFile(serverMjs, join(DEST, 'server.mjs'));

const optional = join(source, 'dist', 'optional.txt');
try {
  await copyFile(optional, join(DEST, 'optional.txt'));
} catch {
  console.warn('未找到 dist/optional.txt（可选，仅记录外置依赖清单）');
}

const pkg = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'));
let rev = 'unknown';
try {
  rev = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: source, encoding: 'utf8' }).trim();
} catch {
  /* 源仓库可能不是 git 仓库 */
}

const version = `${pkg.version}+${rev}`;
await writeFile(
  join(DEST, 'VERSION'),
  `geoserver-ts ${version}\nsource: ${source}\nsynced: ${new Date().toISOString()}\n`,
  'utf8',
);

const bytes = (await stat(join(DEST, 'server.mjs'))).size;
console.log(`已同步 server.mjs（${(bytes / 1024 / 1024).toFixed(1)} MB）← geoserver-ts ${version}`);
console.log('');
console.log('下一步：');
console.log('  npm install --prefix vendor/gis --omit=dev   # 安装 sharp 原生依赖（约 20 MB）');
console.log('  node vendor/gis/server.mjs                   # 冒烟：应监听 8080（记得改 env）');
