import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { parseTowerWorkbook } from '../tower-excel'

const HEADERS = [
  '杆塔名称',
  '经度',
  '纬度',
  '工程code',
  '点位类型',
  '类型(设计、施工)',
  '标段',
  '上行杆塔',
  '地形地貌',
  '敏感区名称',
  '设计面积',
  '市',
  '区县',
]

async function workbookBuffer(rows: unknown[][], titleRows: unknown[][] = []): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('杆塔明细')
  for (const r of titleRows) ws.addRow(r)
  ws.addRow(HEADERS)
  for (const r of rows) ws.addRow(r)
  return Buffer.from(await wb.xlsx.writeBuffer())
}

describe('parseTowerWorkbook', () => {
  it('按表头名匹配（含前置标题行、空行、文本经纬度）', async () => {
    const buf = await workbookBuffer(
      [
        ['1#', 116.397428, 39.90923, 'GC-1', '直线塔', '设计', '一标段', '0#', '山地', '无', '120.5', '北京市', '东城区'],
        ['2#', '116.401', '39.9105', 'GC-1', '耐张塔', '施工', '一标段', '1#', '丘陵', '水源保护区', '98', '北京市', '东城区'],
        [],
        ['3#', '', '', 'GC-1', '', '', '', '', '', '', '', '', ''],
      ],
      [['XX 线路工程 杆塔明细表'], []],
    )

    const result = await parseTowerWorkbook(buf)
    expect(result.headerRow).toBe(3)
    expect(result.projectCode).toBe('GC-1')
    expect(result.rows).toHaveLength(3)
    expect(result.rows[0]).toMatchObject({ towerName: '1#', longitude: 116.397428, latitude: 39.90923 })
    // 文本经纬度也要能解析
    expect(result.rows[1]?.longitude).toBeCloseTo(116.401)
    // 空坐标行仍入库，但计入 invalidCoordCount
    expect(result.rows[2]?.longitude).toBeNull()
    expect(result.invalidCoordCount).toBe(1)
  })

  it('表头不在第一行也能定位（列顺序可变）', async () => {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('s')
    ws.addRow(['说明：请勿修改表头'])
    ws.addRow(['杆塔名称', '纬度', '经度', '标段', '市', '区县', '工程code'])
    ws.addRow(['9#', 30.1, 120.2, '三标段', '杭州市', '西湖区', 'GC-9'])
    const buf = Buffer.from(await wb.xlsx.writeBuffer())

    const result = await parseTowerWorkbook(buf)
    expect(result.rows[0]).toMatchObject({ towerName: '9#', longitude: 120.2, latitude: 30.1, city: '杭州市' })
  })

  it('缺表头时给出可操作的错误', async () => {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('s')
    ws.addRow(['随便一列', '另一列'])
    const buf = Buffer.from(await wb.xlsx.writeBuffer())
    await expect(parseTowerWorkbook(buf)).rejects.toMatchObject({ code: 'EXCEL_HEADER_MISSING' })
  })

  it('有表头但无数据行时明确报错', async () => {
    const buf = await workbookBuffer([])
    await expect(parseTowerWorkbook(buf)).rejects.toMatchObject({ code: 'EXCEL_NO_ROWS' })
  })
})
