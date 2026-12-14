/**
 * 契约的唯一出口（转出 `packages/contracts`）。
 *
 * 为什么走相对路径而不是 `@gis/contracts` 别名：
 * core 用 tsc 直出 CJS（Nest 需要真实装饰器元数据，esbuild 无法生成），
 * 编译产物里的模块说明符不会被重写 —— 别名在运行时解析不到，
 * 相对路径则随 outDir 一起保留结构，`node` 直接可跑。
 *
 * 路径层级：apps/server/src/common → 上四级 = 仓库根
 */
export * from '../../../../packages/contracts/src/index'
