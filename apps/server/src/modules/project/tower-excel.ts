import ExcelJS from 'exceljs'
import { ApiException } from '../../common/core-config'

/**
 * 杆塔 Excel 解析。
 *
 * 规则来自原 Java 实现（`ProjectTower` 的 `@Excel(name=...)`）：**按表头名匹配，不按列序**，
 * 因此现场表格插列、调序都不影响；并容忍前置标题行、空行、经纬度写成文本。
 */

/** 表头名 → 字段。名字必须与现场模板一字不差（含「类型(设计、施工)」的半角括号） */
const HEADER_MAP = {
  杆塔名称: 'towerName',
  经度: 'longitude',
  纬度: 'latitude',
  工程code: 'projectCode',
  点位类型: 'pointType',
  '类型(设计、施工)': 'buildType',
  标段: 'sectionName',
  上行杆塔: 'prevTower',
  地形地貌: 'terrain',
  敏感区名称: 'sensitiveArea',
  设计面积: 'designArea',
  市: 'city',
  区县: 'district',
} as const

type Field = (typeof HEADER_MAP)[keyof typeof HEADER_MAP]

export interface ParsedTower {
  towerName: string
  longitude: number | null
  latitude: number | null
  projectCode: string
  pointType: string
  buildType: string
  sectionName: string
  prevTower: string
  terrain: string
  sensitiveArea: string
  designArea: string
  city: string
  district: string
}

export interface TowerWorkbookResult {
  rows: ParsedTower[]
  /** Excel 里出现的工程编码（取第一行的非空值） */
  projectCode: string
  /** 经纬度缺失/非法的行数（这些行仍会入库，坐标为空，便于现场核对） */
  invalidCoordCount: number
  /** 识别到的表头行号（从 1 开始，便于提示用户） */
  headerRow: number
}

/** 至少命中这么多列才认定是表头行（防止把标题行里零散出现的「市」当成表头） */
const MIN_HEADER_HITS = 5

export async function parseTowerWorkbook(data: Buffer): Promise<TowerWorkbookResult> {
  const workbook = new ExcelJS.Workbook()
  try {
    await workbook.xlsx.load(data as unknown as ArrayBuffer)
  } catch (e) {
    throw new ApiException(400, 'EXCEL_INVALID', `Excel 无法解析：${(e as Error).message}`)
  }

  const sheet = workbook.worksheets[0]
  if (!sheet) throw new ApiException(400, 'EXCEL_EMPTY', 'Excel 里没有工作表')

  // 1) 定位表头行并建立列映射
  let headerRow = 0
  const columns = new Map<Field, number>()
  sheet.eachRow((row, rowNumber) => {
    if (headerRow > 0) return
    const cells = row.values as unknown[]
    const texts = cells.map((v) => (typeof v === 'string' ? v.trim() : v))
    const hits = Object.keys(HEADER_MAP).filter((name) => texts.includes(name))
    if (hits.length < MIN_HEADER_HITS) return
    headerRow = rowNumber
    for (const [name, field] of Object.entries(HEADER_MAP) as [string, Field][]) {
      const index = texts.indexOf(name)
      if (index > 0) columns.set(field, index)
    }
  })

  if (headerRow === 0) {
    throw new ApiException(
      400,
      'EXCEL_HEADER_MISSING',
      `未找到杆塔表头：需包含「${Object.keys(HEADER_MAP).slice(0, 4).join('」「')}」等列`,
    )
  }
  if (!columns.has('towerName')) {
    throw new ApiException(400, 'EXCEL_HEADER_MISSING', '缺少「杆塔名称」列，无法导入')
  }

  // 2) 逐行读取；空行/无名称行跳过
  const rows: ParsedTower[] = []
  let invalidCoordCount = 0
  const read = (row: ExcelJS.Row, field: Field): string => {
    const index = columns.get(field)
    if (!index) return ''
    return cellText(row.getCell(index))
  }

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber <= headerRow) return
    const towerName = read(row, 'towerName')
    if (!towerName) return

    const longitude = toNumber(read(row, 'longitude'))
    const latitude = toNumber(read(row, 'latitude'))
    if (longitude === null || latitude === null) invalidCoordCount++

    rows.push({
      towerName,
      longitude,
      latitude,
      projectCode: read(row, 'projectCode'),
      pointType: read(row, 'pointType'),
      buildType: read(row, 'buildType'),
      sectionName: read(row, 'sectionName'),
      prevTower: read(row, 'prevTower'),
      terrain: read(row, 'terrain'),
      sensitiveArea: read(row, 'sensitiveArea'),
      designArea: read(row, 'designArea'),
      city: read(row, 'city'),
      district: read(row, 'district'),
    })
  })

  if (rows.length === 0) {
    throw new ApiException(400, 'EXCEL_NO_ROWS', `表头在第 ${headerRow} 行，但下面没有任何杆塔数据`)
  }

  return {
    rows,
    projectCode: rows.find((r) => r.projectCode)?.projectCode ?? '',
    invalidCoordCount,
    headerRow,
  }
}

/** 单元格取值：兼容富文本、公式结果、数字、日期 */
function cellText(cell: ExcelJS.Cell): string {
  const value = cell.value
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'object') {
    if ('text' in value && typeof value.text === 'string') return value.text.trim()
    if ('result' in value) return String((value as { result: unknown }).result ?? '').trim()
    if ('richText' in value) {
      const rich = (value as { richText: { text: string }[] }).richText
      return rich.map((r) => r.text).join('').trim()
    }
  }
  return String(value).trim()
}

function toNumber(text: string): number | null {
  if (!text) return null
  const n = Number(text)
  return Number.isFinite(n) ? n : null
}
