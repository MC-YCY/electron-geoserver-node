import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { TextDecoder } from 'node:util'
import { strToU8, zipSync } from 'fflate'
import type { DiagnosticReport } from '@gis/shared'
import type { AppLogger } from '@gis/log-manager'

export interface DiagnosticLogFile {
  name: string
  text: string
}

export interface DiagnosticsPackageOptions {
  report: DiagnosticReport
  logs: DiagnosticLogFile[]
  /** 已知凭据明文（用于替换与校验） */
  secrets: string[]
  diagnosticsDir: string
  appVersion: string
  logger: AppLogger
}

interface ManifestFile {
  name: string
  bytes: number
  sha256: string
}

function sha256(content: Uint8Array): string {
  return crypto.createHash('sha256').update(content).digest('hex')
}

/** 替换已知凭据、--requirepass 明文与用户主目录 */
function redact(text: string, secrets: string[]): string {
  let result = text
  for (const secret of secrets) {
    if (!secret) continue
    result = result.split(secret).join('***')
  }
  const home = os.homedir()
  if (home) result = result.split(home).join('~')
  result = result.replace(/(--requirepass\s+)(\S+)/gi, '$1***')
  result = result.replace(/("(?:password|requirepass)"\s*:\s*")([^"]*)(")/gi, '$1***$3')
  return result
}

/**
 * 导出诊断包（zip）：
 * report.json + 脱敏日志 + README + manifest（sha256）。
 * 写文件前做脱敏校验：任何已知凭据或 --requirepass 明文残留都会中止导出。
 */
export async function exportDiagnosticsPackage(
  options: DiagnosticsPackageOptions
): Promise<string> {
  const { report, logs, secrets, diagnosticsDir, appVersion, logger } = options
  const generatedAt = new Date().toISOString()
  const stamp = generatedAt.replace(/[:.]/g, '-')

  const files: Record<string, Uint8Array> = {}
  files['report.json'] = strToU8(redact(JSON.stringify(report, null, 2), secrets))
  files['README.txt'] = strToU8(
    [
      'SA Box 诊断包',
      `生成时间：${generatedAt}`,
      `应用版本：${appVersion}`,
      '',
      '内容：report.json、脱敏后的服务日志、manifest.json。',
      '脱敏：已知密码、服务认证参数、用户主目录已替换为 *** / ~。',
      '导出前会做校验，若仍检测到凭据明文会中止，不会生成 zip。',
      '本包不含业务数据与凭据明文。',
    ].join('\n')
  )

  for (const log of logs) {
    const safeName = log.name.replace(/[\\/]/g, '_')
    files[`logs/${safeName}`] = strToU8(redact(log.text, secrets))
  }

  // 脱敏校验：所有文本中不得残留已知凭据
  for (const [name, content] of Object.entries(files)) {
    const text = new TextDecoder().decode(content)
    for (const secret of secrets) {
      if (secret && text.includes(secret)) {
        throw new Error(`脱敏校验失败：${name} 中仍包含凭据，已中止导出`)
      }
    }
    if (/--requirepass\s+(?!\*\*\*)\S+/i.test(text)) {
      throw new Error(`脱敏校验失败：${name} 中仍包含 --requirepass 明文，已中止导出`)
    }
  }

  const manifestFiles: ManifestFile[] = Object.entries(files).map(([name, content]) => ({
    name,
    bytes: content.length,
    sha256: sha256(content),
  }))
  files['manifest.json'] = strToU8(
    JSON.stringify(
      {
        generatedAt,
        app: report.app,
        files: manifestFiles,
        redaction: { applied: ['known-secrets', 'requirepass-args', 'home-directory'] },
      },
      null,
      2
    )
  )

  await fs.mkdir(diagnosticsDir, { recursive: true })
  const filePath = path.join(diagnosticsDir, `diagnostic-${stamp}.zip`)
  await fs.writeFile(filePath, zipSync(files, { level: 6 }))
  logger.info('desktop', 'diagnostics.package', '诊断包已导出', {
    path: filePath,
    files: Object.keys(files),
  })
  return filePath
}
