import type { LayerDataState } from '../types/gis'
import type { ReportIncidentRow, ReportSummaryData } from '../types/reports'
import { ASSET_TYPE_LABELS } from './asset'
import { flattenAssets } from './metrics'
import {
  buildReportRecommendations,
  evaluateIncidentSla,
  formatReportVnTime,
  REPORT_CHANNEL_LABELS,
  REPORT_INCIDENT_LABELS,
} from './reports'

export interface ExecutiveReportExportOptions {
  reportTitle: string
  organizationName: string
  preparedBy: string
  approverName: string
  executiveNote: string
  reportCode: string
}

// Style indices matching the <cellXfs> array in buildStylesXml()
const S = {
  DEFAULT: 0,
  BANNER_TITLE: 1,
  BANNER_SUB: 2,
  META_LABEL: 3,
  META_VALUE: 4,
  SECTION_HEADER: 5,
  TH_CENTER: 6,
  TH_LEFT: 7,
  TD_TEXT: 8,
  TD_TEXT_ALT: 9,
  TD_WRAP: 10,
  TD_WRAP_ALT: 11,
  TD_CENTER: 12,
  TD_CENTER_ALT: 13,
  TD_CODE: 14,
  TD_CODE_ALT: 15,
  TD_INT: 16,
  TD_INT_ALT: 17,
  TD_DEC: 18,
  TD_DEC_ALT: 19,
  BADGE_GOOD: 20,
  BADGE_WARN: 21,
  BADGE_BAD: 22,
  BADGE_INFO: 23,
  TOTAL_LABEL: 24,
  TOTAL_INT: 25,
  TOTAL_DEC: 26,
  SIGN_TITLE: 27,
  SIGN_HINT: 28,
  SIGN_NAME: 29,
  NOTE_BOX: 30,
} as const

type CellValue = string | number | null | undefined

interface SheetCell {
  col: number // 1-based
  value: CellValue
  style: number
}

interface SheetRow {
  row: number // 1-based
  height?: number
  cells: SheetCell[]
}

interface WorksheetSpec {
  name: string
  columns: number[]
  rows: SheetRow[]
  merges: string[]
  freezeRow?: number
  autoFilterRef?: string
}

const ASSET_STATUS_LABELS: Record<string, string> = {
  active: 'Đang hoạt động',
  maintenance: 'Đang bảo trì',
  need_inspection: 'Cần kiểm tra hiện trường',
  pending_data: 'Chờ bổ sung hồ sơ',
}

function sanitizeXmlText(input: string): string {
  // Strip illegal XML 1.0 control chars and neutralize spreadsheet formula prefixes
  let cleaned = ''
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i)
    if (code === 9 || code === 10 || code === 13 || code >= 32) {
      cleaned += input[i]
    }
  }
  const trimmedStart = cleaned.trimStart()
  if (trimmedStart && /^[=+\-@]/.test(trimmedStart)) {
    cleaned = `'${cleaned}`
  }
  return cleaned
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function escapeAttr(input: string): string {
  return sanitizeXmlText(input).replaceAll("'", '&apos;')
}

function colLetter(col1Based: number): string {
  let n = col1Based
  let out = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    out = String.fromCharCode(65 + rem) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

function cellRef(col1Based: number, row1Based: number): string {
  return `${colLetter(col1Based)}${row1Based}`
}

function rangeRef(c1: number, r1: number, c2: number, r2: number): string {
  return `${cellRef(c1, r1)}:${cellRef(c2, r2)}`
}

function formatDateVi(isoDate: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    const [y, m, d] = isoDate.split('-')
    return `${d}/${m}/${y}`
  }
  return formatReportVnTime(isoDate)
}

function fillMergedRowCells(
  startCol: number,
  endCol: number,
  firstValue: CellValue,
  style: number,
): SheetCell[] {
  const cells: SheetCell[] = []
  for (let c = startCol; c <= endCol; c += 1) {
    cells.push({ col: c, value: c === startCol ? firstValue : '', style })
  }
  return cells
}

function buildStylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="2">
    <numFmt numFmtId="164" formatCode="#,##0"/>
    <numFmt numFmtId="165" formatCode="0.00"/>
  </numFmts>
  <fonts count="11">
    <font><sz val="10"/><color rgb="FF0F172A"/><name val="Segoe UI"/></font>
    <font><b/><sz val="14"/><color rgb="FFFFFFFF"/><name val="Segoe UI"/></font>
    <font><i/><sz val="10"/><color rgb="FF0F4C81"/><name val="Segoe UI"/></font>
    <font><b/><sz val="10"/><color rgb="FF334155"/><name val="Segoe UI"/></font>
    <font><b/><sz val="10.5"/><color rgb="FF0F4C81"/><name val="Segoe UI"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Segoe UI"/></font>
    <font><b/><sz val="10"/><color rgb="FF0F766E"/><name val="Consolas"/></font>
    <font><b/><sz val="10"/><color rgb="FF065F46"/><name val="Segoe UI"/></font>
    <font><b/><sz val="10"/><color rgb="FF92400E"/><name val="Segoe UI"/></font>
    <font><b/><sz val="10"/><color rgb="FF9F1239"/><name val="Segoe UI"/></font>
    <font><i/><sz val="9.5"/><color rgb="FF64748B"/><name val="Segoe UI"/></font>
  </fonts>
  <fills count="12">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F4C81"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEBF5FB"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE0F2FE"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFDCFCE7"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFE4E6"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE0F2FE"/></patternFill></fill>
  </fills>
  <borders count="4">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FF94A3B8"/></left>
      <right style="thin"><color rgb="FF94A3B8"/></right>
      <top style="medium"><color rgb="FF0F4C81"/></top>
      <bottom style="double"><color rgb="FF0F4C81"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FFBAE6FD"/></left>
      <right style="thin"><color rgb="FFBAE6FD"/></right>
      <top style="thin"><color rgb="FFBAE6FD"/></top>
      <bottom style="thin"><color rgb="FFBAE6FD"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="31">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="4" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="5" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="5" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="3" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="3" fillId="6" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0" fillId="6" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="7" fillId="8" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="8" fillId="9" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="9" fillId="10" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="11" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="7" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="164" fontId="3" fillId="7" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="3" fillId="7" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="10" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
</styleSheet>`
}

function serializeWorksheet(sheet: WorksheetSpec): string {
  const sheetViewXml = sheet.freezeRow
    ? `<sheetViews><sheetView workbookViewId="0" showGridLines="1"><pane ySplit="${sheet.freezeRow}" topLeftCell="A${sheet.freezeRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    : '<sheetViews><sheetView workbookViewId="0" showGridLines="1"/></sheetViews>'

  const colsXml = `<cols>${sheet.columns
    .map((width, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`)
    .join('')}</cols>`

  const sortedRows = [...sheet.rows].sort((a, b) => a.row - b.row)
  const rowsXml = sortedRows
    .map((row) => {
      const htAttr = row.height ? ` ht="${row.height}" customHeight="1"` : ''
      const sortedCells = [...row.cells].sort((a, b) => a.col - b.col)
      const cellsXml = sortedCells
        .map((cell) => {
          const ref = cellRef(cell.col, row.row)
          if (typeof cell.value === 'number' && Number.isFinite(cell.value)) {
            return `<c r="${ref}" s="${cell.style}"><v>${cell.value}</v></c>`
          }
          const str = cell.value === null || cell.value === undefined ? '' : String(cell.value)
          return `<c r="${ref}" s="${cell.style}" t="inlineStr"><is><t xml:space="preserve">${sanitizeXmlText(str)}</t></is></c>`
        })
        .join('')
      return `<row r="${row.row}"${htAttr}>${cellsXml}</row>`
    })
    .join('')

  const autoFilterXml = sheet.autoFilterRef ? `<autoFilter ref="${sheet.autoFilterRef}"/>` : ''
  const mergeXml =
    sheet.merges.length > 0
      ? `<mergeCells count="${sheet.merges.length}">${sheet.merges
          .map((ref) => `<mergeCell ref="${ref}"/>`)
          .join('')}</mergeCells>`
      : ''

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${sheetViewXml}
  <sheetFormatPr defaultRowHeight="20"/>
  ${colsXml}
  <sheetData>${rowsXml}</sheetData>
  ${autoFilterXml}
  ${mergeXml}
  <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`
}

function buildExecutiveSummarySheet(
  report: ReportSummaryData,
  options: ExecutiveReportExportOptions,
): WorksheetSpec {
  const rows: SheetRow[] = []
  const merges: string[] = []
  const maxCol = 6

  const periodStr = `${formatDateVi(report.filters.from)} – ${formatDateVi(report.filters.to)}`
  const regionStr = report.filters.region.trim() || 'Toàn bộ mạng lưới cấp nước'
  const sourceStr =
    report.trace.source === 'database'
      ? 'Cơ sở dữ liệu máy chủ (PostGIS đồng bộ)'
      : 'Dữ liệu cục bộ trên thiết bị'

  // Banner
  rows.push({
    row: 1,
    height: 34,
    cells: fillMergedRowCells(1, maxCol, options.reportTitle.toUpperCase(), S.BANNER_TITLE),
  })
  merges.push(rangeRef(1, 1, maxCol, 1))

  rows.push({
    row: 2,
    height: 22,
    cells: fillMergedRowCells(
      1,
      maxCol,
      `${options.organizationName}  |  Kỳ báo cáo: ${periodStr}  |  Khu vực: ${regionStr}`,
      S.BANNER_SUB,
    ),
  })
  merges.push(rangeRef(1, 2, maxCol, 2))

  // Metadata grid (Rows 4-5)
  rows.push({
    row: 4,
    height: 22,
    cells: [
      { col: 1, value: 'Mã báo cáo kiểm chứng', style: S.META_LABEL },
      { col: 2, value: options.reportCode, style: S.META_VALUE },
      { col: 3, value: 'Thời điểm kết xuất', style: S.META_LABEL },
      { col: 4, value: formatReportVnTime(new Date().toISOString()), style: S.META_VALUE },
      { col: 5, value: 'Nguồn dữ liệu', style: S.META_LABEL },
      { col: 6, value: sourceStr, style: S.META_VALUE },
    ],
  })
  rows.push({
    row: 5,
    height: 22,
    cells: [
      { col: 1, value: 'Người lập báo cáo', style: S.META_LABEL },
      { col: 2, value: options.preparedBy || 'Người dùng hệ thống', style: S.META_VALUE },
      { col: 3, value: 'Người nhận / Phê duyệt', style: S.META_LABEL },
      { col: 4, value: options.approverName || 'Ban Giám đốc', style: S.META_VALUE },
      { col: 5, value: 'Cập nhật sự cố mới nhất', style: S.META_LABEL },
      { col: 6, value: formatReportVnTime(report.trace.latestIncidentUpdate) || 'Chưa phát sinh', style: S.META_VALUE },
    ],
  })

  let r = 7
  if (options.executiveNote.trim()) {
    rows.push({
      row: r,
      height: 28,
      cells: fillMergedRowCells(
        1,
        maxCol,
        `Ghi chú trình Ban Giám đốc: ${options.executiveNote.trim()}`,
        S.NOTE_BOX,
      ),
    })
    merges.push(rangeRef(1, r, maxCol, r))
    r += 2
  }

  // Section I: Executive KPIs & SLA
  rows.push({
    row: r,
    height: 25,
    cells: fillMergedRowCells(
      1,
      maxCol,
      'I. TỔNG HỢP CHỈ TIÊU ĐIỀU HÀNH & HIỆU SUẤT XỬ LÝ SỰ CỐ (SLA)',
      S.SECTION_HEADER,
    ),
  })
  merges.push(rangeRef(1, r, maxCol, r))
  r += 1

  rows.push({
    row: r,
    height: 24,
    cells: [
      { col: 1, value: 'TT', style: S.TH_CENTER },
      { col: 2, value: 'Chỉ tiêu theo dõi điều hành', style: S.TH_LEFT },
      { col: 3, value: 'Kết quả kỳ này', style: S.TH_CENTER },
      { col: 4, value: 'Đơn vị', style: S.TH_CENTER },
      { col: 5, value: 'Đánh giá trạng thái', style: S.TH_CENTER },
      { col: 6, value: 'Diễn giải & Cơ sở đối soát', style: S.TH_LEFT },
    ],
  })
  r += 1

  const b = report.business
  const resolvedPct =
    report.summary.incidents > 0
      ? ((report.summary.resolvedIncidents / report.summary.incidents) * 100).toFixed(1)
      : '0.0'
  const avgHours =
    b.averageResolutionMinutes !== null
      ? Number((b.averageResolutionMinutes / 60).toFixed(2))
      : null

  const kpiRows: Array<{
    name: string
    val: string | number
    unit: string
    status: string
    statusStyle: number
    note: string
  }> = [
    {
      name: 'Tổng tài sản hạ tầng cập nhật hồ sơ',
      val: report.summary.assets,
      unit: 'Tài sản',
      status: 'Đã đồng bộ',
      statusStyle: S.BADGE_INFO,
      note: 'Số công trình/tuyến ống có cập nhật trong kỳ báo cáo',
    },
    {
      name: 'Tổng số sự cố mạng lưới ghi nhận',
      val: report.summary.incidents,
      unit: 'Sự cố',
      status: report.summary.incidents === 0 ? 'Ổn định' : 'Theo dõi',
      statusStyle: report.summary.incidents === 0 ? S.BADGE_GOOD : S.BADGE_INFO,
      note: `Tính từ ${formatDateVi(report.filters.from)} đến ${formatDateVi(report.filters.to)}`,
    },
    {
      name: 'Sự cố đã khắc phục hoàn tất',
      val: report.summary.resolvedIncidents,
      unit: 'Sự cố',
      status: `${resolvedPct}% tổng số`,
      statusStyle: Number(resolvedPct) >= 80 ? S.BADGE_GOOD : S.BADGE_WARN,
      note: `${report.summary.resolvedIncidents}/${report.summary.incidents} hồ sơ đã đóng nghiệm thu`,
    },
    {
      name: 'Sự cố đang mở / đang xử lý tại hiện trường',
      val: report.summary.openIncidents,
      unit: 'Sự cố',
      status: report.summary.openIncidents > 0 ? 'Đang điều phối' : 'Không tồn đọng',
      statusStyle: report.summary.openIncidents > 0 ? S.BADGE_WARN : S.BADGE_GOOD,
      note: `Trong đó có ${b.highPriorityOpen} sự cố mức độ ưu tiên Cao`,
    },
    {
      name: 'Tỷ lệ hoàn tất đúng hạn cam kết (SLA)',
      val: b.slaOnTimeRate !== null ? `${b.slaOnTimeRate.toFixed(1)}%` : 'Chưa đủ mẫu',
      unit: '%',
      status:
        b.slaOnTimeRate === null
          ? 'Chưa đủ mốc'
          : b.slaOnTimeRate >= 85
            ? 'Đạt mục tiêu'
            : b.slaOnTimeRate >= 65
              ? 'Cần cải thiện'
              : 'Dưới chuẩn SLA',
      statusStyle:
        b.slaOnTimeRate === null
          ? S.TD_CENTER
          : b.slaOnTimeRate >= 85
            ? S.BADGE_GOOD
            : b.slaOnTimeRate >= 65
              ? S.BADGE_WARN
              : S.BADGE_BAD,
      note: `${b.resolvedOnTime} đúng hạn / ${b.resolvedSlaEligible} hồ sơ hoàn tất đủ mốc giờ`,
    },
    {
      name: 'Thời gian khắc phục trung bình (MTTR)',
      val: avgHours !== null ? avgHours : '—',
      unit: 'Giờ',
      status: avgHours === null ? '—' : avgHours <= 4 ? 'Nhanh' : 'Bình thường',
      statusStyle: avgHours !== null && avgHours <= 4 ? S.BADGE_GOOD : S.BADGE_INFO,
      note: `Tính trên ${b.resolutionSample} hồ sơ có đủ thời điểm ghi nhận & hoàn tất`,
    },
    {
      name: 'Sự cố đang mở quá hạn SLA',
      val: b.overdueOpen,
      unit: 'Sự cố',
      status: b.overdueOpen > 0 ? 'Cần đôn đốc khẩn!' : 'Đạt (0 quá hạn)',
      statusStyle: b.overdueOpen > 0 ? S.BADGE_BAD : S.BADGE_GOOD,
      note: `Cần ưu tiên kiểm tra van khóa & nhân lực hiện trường`,
    },
    {
      name: 'Sự cố mở chưa phân công người phụ trách',
      val: b.unassignedOpen,
      unit: 'Sự cố',
      status: b.unassignedOpen > 0 ? 'Chờ phân công' : 'Đã giao đủ 100%',
      statusStyle: b.unassignedOpen > 0 ? S.BADGE_WARN : S.BADGE_GOOD,
      note: `${b.resolvedLate} hồ sơ trong kỳ hoàn tất trễ so với hạn SLA`,
    },
  ]

  kpiRows.forEach((item, idx) => {
    const alt = idx % 2 === 1
    const valStyle =
      typeof item.val === 'number'
        ? Number.isInteger(item.val)
          ? alt
            ? S.TD_INT_ALT
            : S.TD_INT
          : alt
            ? S.TD_DEC_ALT
            : S.TD_DEC
        : alt
          ? S.TD_CENTER_ALT
          : S.TD_CENTER

    rows.push({
      row: r,
      height: 22,
      cells: [
        { col: 1, value: idx + 1, style: alt ? S.TD_CENTER_ALT : S.TD_CENTER },
        { col: 2, value: item.name, style: alt ? S.TD_TEXT_ALT : S.TD_TEXT },
        { col: 3, value: item.val, style: valStyle },
        { col: 4, value: item.unit, style: alt ? S.TD_CENTER_ALT : S.TD_CENTER },
        { col: 5, value: item.status, style: item.statusStyle },
        { col: 6, value: item.note, style: alt ? S.TD_TEXT_ALT : S.TD_TEXT },
      ],
    })
    r += 1
  })

  r += 1

  // Section II: Breakdown by Type & Water Supply Impact
  rows.push({
    row: r,
    height: 25,
    cells: fillMergedRowCells(
      1,
      maxCol,
      'II. PHÂN TÍCH CƠ CẤU LOẠI SỰ CỐ & MỨC ẢNH HƯỞNG CẤP NƯỚC',
      S.SECTION_HEADER,
    ),
  })
  merges.push(rangeRef(1, r, maxCol, r))
  r += 1

  rows.push({
    row: r,
    height: 24,
    cells: [
      { col: 1, value: 'Nhóm phân tích', style: S.TH_LEFT },
      { col: 2, value: 'Hạng mục chi tiết', style: S.TH_LEFT },
      { col: 3, value: 'Số lượng', style: S.TH_CENTER },
      { col: 4, value: 'Tỷ trọng (%)', style: S.TH_CENTER },
      { col: 5, value: 'Mức chú ý', style: S.TH_CENTER },
      { col: 6, value: 'Ghi chú vận hành', style: S.TH_LEFT },
    ],
  })
  r += 1

  const allTypes = ['pipe_burst', 'leak', 'pressure_loss', 'turbid_water', 'need_inspection']
  let subIdx = 0
  for (const key of allTypes) {
    const found = report.incidentType.find((item) => item.key === key)?.value ?? 0
    const pct = report.summary.incidents
      ? Number(((found / report.summary.incidents) * 100).toFixed(2))
      : 0
    const alt = subIdx % 2 === 1
    rows.push({
      row: r,
      height: 21,
      cells: [
        { col: 1, value: 'Loại sự cố', style: alt ? S.TD_TEXT_ALT : S.TD_TEXT },
        { col: 2, value: REPORT_INCIDENT_LABELS[key] ?? key, style: alt ? S.TD_TEXT_ALT : S.TD_TEXT },
        { col: 3, value: found, style: alt ? S.TD_INT_ALT : S.TD_INT },
        { col: 4, value: pct, style: alt ? S.TD_DEC_ALT : S.TD_DEC },
        {
          col: 5,
          value: key === 'pipe_burst' && found > 0 ? 'Khẩn cấp' : found > 0 ? 'Có phát sinh' : 'Không phát sinh',
          style: key === 'pipe_burst' && found > 0 ? S.BADGE_BAD : found > 0 ? S.BADGE_INFO : S.TD_CENTER,
        },
        {
          col: 6,
          value:
            key === 'pipe_burst'
              ? 'Cần cô lập van & khôi phục áp lực ưu tiên số 1'
              : key === 'leak'
                ? 'Kiểm soát thất thoát nước sạch trên mạng lưới'
                : 'Theo quy trình vận hành chuẩn',
          style: alt ? S.TD_TEXT_ALT : S.TD_TEXT,
        },
      ],
    })
    r += 1
    subIdx += 1
  }

  for (const key of ['interrupted', 'reduced', 'none', 'unknown']) {
    const found = report.serviceImpact.find((item) => item.key === key)?.value ?? 0
    const pct = report.summary.incidents
      ? Number(((found / report.summary.incidents) * 100).toFixed(2))
      : 0
    const alt = subIdx % 2 === 1
    rows.push({
      row: r,
      height: 21,
      cells: [
        { col: 1, value: 'Ảnh hưởng cấp nước', style: alt ? S.TD_TEXT_ALT : S.TD_TEXT },
        { col: 2, value: REPORT_INCIDENT_LABELS[key] ?? key, style: alt ? S.TD_TEXT_ALT : S.TD_TEXT },
        { col: 3, value: found, style: alt ? S.TD_INT_ALT : S.TD_INT },
        { col: 4, value: pct, style: alt ? S.TD_DEC_ALT : S.TD_DEC },
        {
          col: 5,
          value:
            key === 'interrupted' && found > 0
              ? 'Ảnh hưởng cao'
              : key === 'reduced' && found > 0
                ? 'Ảnh hưởng nhẹ'
                : 'Ổn định',
          style:
            key === 'interrupted' && found > 0
              ? S.BADGE_BAD
              : key === 'reduced' && found > 0
                ? S.BADGE_WARN
                : S.BADGE_GOOD,
        },
        {
          col: 6,
          value:
            key === 'interrupted'
              ? 'Cần thông báo khu vực & điều tiết cấp nước tạm thời'
              : 'Theo ghi nhận lúc tiếp nhận hiện trường',
          style: alt ? S.TD_TEXT_ALT : S.TD_TEXT,
        },
      ],
    })
    r += 1
    subIdx += 1
  }

  r += 1

  // Section III: Monthly Trend + Recommendations
  rows.push({
    row: r,
    height: 25,
    cells: fillMergedRowCells(
      1,
      maxCol,
      'III. XU HƯỚNG THEO THÁNG & KIẾN NGHỊ ĐIỀU HÀNH TRÌNH BAN GIÁM ĐỐC',
      S.SECTION_HEADER,
    ),
  })
  merges.push(rangeRef(1, r, maxCol, r))
  r += 1

  if (report.trend.length > 0) {
    rows.push({
      row: r,
      height: 23,
      cells: [
        { col: 1, value: 'Tháng', style: S.TH_CENTER },
        { col: 2, value: 'Số sự cố phát sinh', style: S.TH_CENTER },
        { col: 3, value: 'Tỷ trọng kỳ (%)', style: S.TH_CENTER },
        { col: 4, value: 'Nhận xét biến động', style: S.TH_LEFT },
        { col: 5, value: '', style: S.TH_LEFT },
        { col: 6, value: '', style: S.TH_LEFT },
      ],
    })
    merges.push(rangeRef(4, r, 6, r))
    r += 1

    const avgMonth =
      report.trend.reduce((acc, m) => acc + m.incidents, 0) / report.trend.length

    report.trend.forEach((m, idx) => {
      const alt = idx % 2 === 1
      const pct = report.summary.incidents
        ? Number(((m.incidents / report.summary.incidents) * 100).toFixed(2))
        : 0
      const comment =
        m.incidents === 0
          ? 'Không phát sinh sự cố'
          : m.incidents > avgMonth * 1.25
            ? 'Cao hơn mức trung bình kỳ — cần rà soát tuyến trọng điểm'
            : 'Nằm trong ngưỡng vận hành bình thường'

      rows.push({
        row: r,
        height: 21,
        cells: [
          { col: 1, value: `Tháng ${m.month.slice(5, 7)}/${m.month.slice(0, 4)}`, style: alt ? S.TD_CENTER_ALT : S.TD_CENTER },
          { col: 2, value: m.incidents, style: alt ? S.TD_INT_ALT : S.TD_INT },
          { col: 3, value: pct, style: alt ? S.TD_DEC_ALT : S.TD_DEC },
          { col: 4, value: comment, style: alt ? S.TD_TEXT_ALT : S.TD_TEXT },
          { col: 5, value: '', style: alt ? S.TD_TEXT_ALT : S.TD_TEXT },
          { col: 6, value: '', style: alt ? S.TD_TEXT_ALT : S.TD_TEXT },
        ],
      })
      merges.push(rangeRef(4, r, 6, r))
      r += 1
    })
  }

  r += 1
  const recommendations = buildReportRecommendations(report)
  const recItems =
    recommendations.length > 0
      ? recommendations
      : ['Các chỉ số SLA, phân công trực vận hành và mạng lưới cấp nước trong kỳ ổn định, không có hồ sơ tồn đọng quá hạn.']

  recItems.forEach((rec, idx) => {
    rows.push({
      row: r,
      height: 24,
      cells: fillMergedRowCells(1, maxCol, `Kiến nghị ${idx + 1}: ${rec}`, S.NOTE_BOX),
    })
    merges.push(rangeRef(1, r, maxCol, r))
    r += 1
  })

  // Signature Block
  r += 2
  rows.push({
    row: r,
    height: 22,
    cells: [
      { col: 1, value: 'NGƯỜI LẬP BIỂU', style: S.SIGN_TITLE },
      { col: 2, value: '', style: S.SIGN_TITLE },
      { col: 3, value: 'PHỤ TRÁCH KỸ THUẬT / ĐIỀU ĐỘ', style: S.SIGN_TITLE },
      { col: 4, value: '', style: S.SIGN_TITLE },
      { col: 5, value: 'GIÁM ĐỐC PHÊ DUYỆT', style: S.SIGN_TITLE },
      { col: 6, value: '', style: S.SIGN_TITLE },
    ],
  })
  merges.push(rangeRef(1, r, 2, r), rangeRef(3, r, 4, r), rangeRef(5, r, 6, r))
  r += 1

  rows.push({
    row: r,
    height: 18,
    cells: [
      { col: 1, value: '(Ký, ghi rõ họ tên)', style: S.SIGN_HINT },
      { col: 2, value: '', style: S.SIGN_HINT },
      { col: 3, value: '(Ký, kiểm tra số liệu)', style: S.SIGN_HINT },
      { col: 4, value: '', style: S.SIGN_HINT },
      { col: 5, value: '(Ký, ghi rõ họ tên & đóng dấu)', style: S.SIGN_HINT },
      { col: 6, value: '', style: S.SIGN_HINT },
    ],
  })
  merges.push(rangeRef(1, r, 2, r), rangeRef(3, r, 4, r), rangeRef(5, r, 6, r))

  r += 4
  rows.push({
    row: r,
    height: 22,
    cells: [
      { col: 1, value: options.preparedBy || '', style: S.SIGN_NAME },
      { col: 2, value: '', style: S.SIGN_NAME },
      { col: 3, value: '', style: S.SIGN_NAME },
      { col: 4, value: '', style: S.SIGN_NAME },
      { col: 5, value: options.approverName || '', style: S.SIGN_NAME },
      { col: 6, value: '', style: S.SIGN_NAME },
    ],
  })
  merges.push(rangeRef(1, r, 2, r), rangeRef(3, r, 4, r), rangeRef(5, r, 6, r))

  return {
    name: '1. Tổng hợp Điều hành',
    columns: [18, 38, 18, 16, 22, 46],
    rows,
    merges,
  }
}

function buildIncidentLedgerSheet(
  report: ReportSummaryData,
  incidents: ReportIncidentRow[],
  options: ExecutiveReportExportOptions,
): WorksheetSpec {
  const rows: SheetRow[] = []
  const merges: string[] = []
  const colWidths = [
    6,  // 1: STT
    16, // 2: Mã sự cố
    28, // 3: Tên hồ sơ
    15, // 4: Phân loại
    13, // 5: Mức độ
    15, // 6: Trạng thái
    18, // 7: Đánh giá SLA
    13, // 8: TG xử lý (giờ)
    12, // 9: Cấp cảnh báo
    18, // 10: Ảnh hưởng cấp nước
    20, // 11: Kênh tiếp nhận
    18, // 12: Người phụ trách
    32, // 13: Địa chỉ / Mốc vị trí
    38, // 14: Mô tả hiện trạng
    36, // 15: Biện pháp ban đầu & Kết quả khắc phục
    26, // 16: Tài sản liên quan
    18, // 17: Thời điểm ghi nhận (VN)
    18, // 18: Hạn xử lý SLA (VN)
    18, // 19: Thời điểm hoàn tất (VN)
    24, // 20: Tọa độ WGS84
    38, // 21: Link Google Maps
  ]
  const maxCol = colWidths.length
  const periodStr = `${formatDateVi(report.filters.from)} – ${formatDateVi(report.filters.to)}`

  rows.push({
    row: 1,
    height: 32,
    cells: fillMergedRowCells(
      1,
      maxCol,
      `SỔ CHI TIẾT HỒ SƠ SỰ CỐ MẠNG LƯỚI CẤP NƯỚC (${incidents.length} HỒ SƠ)`,
      S.BANNER_TITLE,
    ),
  })
  merges.push(rangeRef(1, 1, maxCol, 1))

  rows.push({
    row: 2,
    height: 22,
    cells: fillMergedRowCells(
      1,
      maxCol,
      `${options.organizationName}  |  Kỳ lọc: ${periodStr}  |  Khu vực: ${report.filters.region.trim() || 'Tất cả khu vực'}  |  Mã báo cáo: ${options.reportCode}  |  Múi giờ hiển thị: Việt Nam (UTC+7)`,
      S.BANNER_SUB,
    ),
  })
  merges.push(rangeRef(1, 2, maxCol, 2))

  const headers = [
    'STT',
    'Mã sự cố',
    'Tên hồ sơ sự cố',
    'Phân loại',
    'Mức độ',
    'Trạng thái',
    'Đánh giá SLA',
    'TG xử lý (giờ)',
    'Cấp cảnh báo',
    'Ảnh hưởng cấp nước',
    'Kênh tiếp nhận',
    'Người phụ trách',
    'Địa chỉ / Mốc hiện trường',
    'Mô tả hiện trạng ghi nhận',
    'Xử lý ban đầu & Kết quả khắc phục',
    'Tài sản hạ tầng liên quan',
    'Ghi nhận (UTC+7)',
    'Hạn SLA (UTC+7)',
    'Hoàn tất (UTC+7)',
    'Tọa độ WGS84',
    'Đường dẫn Google Maps',
  ]

  const headerRowNum = 4
  rows.push({
    row: headerRowNum,
    height: 28,
    cells: headers.map((title, idx) => ({
      col: idx + 1,
      value: title,
      style: [0, 1, 3, 4, 5, 6, 7, 8, 16, 17, 18, 19].includes(idx) ? S.TH_CENTER : S.TH_LEFT,
    })),
  })

  const now = Date.now()
  let r = headerRowNum + 1
  let totalDurationHours = 0
  let durationCount = 0

  incidents.forEach((row, idx) => {
    const alt = idx % 2 === 1
    const sla = evaluateIncidentSla(row, now)
    if (sla.durationHours !== null) {
      totalDurationHours += sla.durationHours
      durationCount += 1
    }

    const sevStyle =
      row.severity === 'high'
        ? S.BADGE_BAD
        : row.severity === 'medium'
          ? S.BADGE_WARN
          : S.BADGE_INFO

    const statusStyle =
      row.status === 'resolved'
        ? S.BADGE_GOOD
        : row.status === 'in_progress'
          ? S.BADGE_INFO
          : S.BADGE_WARN

    const slaStyle =
      sla.tone === 'good'
        ? S.BADGE_GOOD
        : sla.tone === 'warn'
          ? S.BADGE_WARN
          : sla.tone === 'bad'
            ? S.BADGE_BAD
            : alt
              ? S.TD_CENTER_ALT
              : S.TD_CENTER

    const actionSummary = [
      row.initialResponse ? `Ban đầu: ${row.initialResponse}` : '',
      row.resolutionNote ? `Khắc phục: ${row.resolutionNote}` : '',
    ]
      .filter(Boolean)
      .join('\n')

    const hasCoords =
      typeof row.latitude === 'number' &&
      typeof row.longitude === 'number' &&
      Number.isFinite(row.latitude) &&
      Number.isFinite(row.longitude)

    const coordsStr = hasCoords
      ? `${row.latitude!.toFixed(6)}, ${row.longitude!.toFixed(6)}`
      : '—'
    const mapsUrl = hasCoords
      ? `https://www.google.com/maps?q=${row.latitude},${row.longitude}`
      : ''

    rows.push({
      row: r,
      height: actionSummary.includes('\n') || (row.description?.length ?? 0) > 65 ? 34 : 24,
      cells: [
        { col: 1, value: idx + 1, style: alt ? S.TD_CENTER_ALT : S.TD_CENTER },
        { col: 2, value: row.code, style: alt ? S.TD_CODE_ALT : S.TD_CODE },
        { col: 3, value: row.name, style: alt ? S.TD_WRAP_ALT : S.TD_WRAP },
        { col: 4, value: REPORT_INCIDENT_LABELS[row.incidentType] ?? row.incidentType, style: alt ? S.TD_CENTER_ALT : S.TD_CENTER },
        { col: 5, value: REPORT_INCIDENT_LABELS[row.severity] ?? row.severity, style: sevStyle },
        { col: 6, value: REPORT_INCIDENT_LABELS[row.status] ?? row.status, style: statusStyle },
        { col: 7, value: sla.label, style: slaStyle },
        {
          col: 8,
          value: sla.durationHours !== null ? sla.durationHours : '—',
          style:
            sla.durationHours !== null
              ? alt
                ? S.TD_DEC_ALT
                : S.TD_DEC
              : alt
                ? S.TD_CENTER_ALT
                : S.TD_CENTER,
        },
        { col: 9, value: `Cấp ${row.escalationLevel ?? 0}`, style: (row.escalationLevel ?? 0) > 0 ? S.BADGE_WARN : alt ? S.TD_CENTER_ALT : S.TD_CENTER },
        { col: 10, value: REPORT_INCIDENT_LABELS[row.serviceImpact] ?? row.serviceImpact, style: row.serviceImpact === 'interrupted' ? S.BADGE_BAD : alt ? S.TD_CENTER_ALT : S.TD_CENTER },
        {
          col: 11,
          value: row.detectionChannel
            ? (REPORT_CHANNEL_LABELS[row.detectionChannel] ?? row.detectionChannel)
            : 'Chưa ghi nhận',
          style: alt ? S.TD_TEXT_ALT : S.TD_TEXT,
        },
        { col: 12, value: row.assignedTo?.trim() || 'Chưa phân công', style: row.assignedTo?.trim() ? (alt ? S.TD_TEXT_ALT : S.TD_TEXT) : S.BADGE_WARN },
        { col: 13, value: row.address || '—', style: alt ? S.TD_WRAP_ALT : S.TD_WRAP },
        { col: 14, value: row.description || '—', style: alt ? S.TD_WRAP_ALT : S.TD_WRAP },
        { col: 15, value: actionSummary || '—', style: alt ? S.TD_WRAP_ALT : S.TD_WRAP },
        { col: 16, value: row.linkedAssets || '—', style: alt ? S.TD_WRAP_ALT : S.TD_WRAP },
        { col: 17, value: formatReportVnTime(row.reportedAt) || '—', style: alt ? S.TD_CENTER_ALT : S.TD_CENTER },
        { col: 18, value: formatReportVnTime(row.dueAt) || '—', style: alt ? S.TD_CENTER_ALT : S.TD_CENTER },
        { col: 19, value: formatReportVnTime(row.resolvedAt) || '—', style: alt ? S.TD_CENTER_ALT : S.TD_CENTER },
        { col: 20, value: coordsStr, style: alt ? S.TD_CENTER_ALT : S.TD_CENTER },
        { col: 21, value: mapsUrl || '—', style: alt ? S.TD_TEXT_ALT : S.TD_TEXT },
      ],
    })
    r += 1
  })

  // Summary / Totals Footer Row
  const avgDuration = durationCount > 0 ? Number((totalDurationHours / durationCount).toFixed(2)) : 0
  const totalCells: SheetCell[] = []
  for (let c = 1; c <= maxCol; c += 1) {
    if (c === 1) {
      totalCells.push({
        col: c,
        value: `TỔNG HỢP: ${incidents.length} HỒ SƠ  (Đã hoàn tất: ${incidents.filter((i) => i.status === 'resolved').length} · Đang mở: ${incidents.filter((i) => i.status !== 'resolved').length})`,
        style: S.TOTAL_LABEL,
      })
    } else if (c === 8) {
      totalCells.push({
        col: c,
        value: durationCount > 0 ? avgDuration : '—',
        style: durationCount > 0 ? S.TOTAL_DEC : S.TOTAL_LABEL,
      })
    } else {
      totalCells.push({ col: c, value: '', style: S.TOTAL_LABEL })
    }
  }
  rows.push({ row: r, height: 26, cells: totalCells })
  merges.push(rangeRef(1, r, 7, r), rangeRef(9, r, maxCol, r))

  const lastFilterRow = Math.max(headerRowNum, r - 1)

  return {
    name: '2. Sổ chi tiết Sự cố',
    columns: colWidths,
    rows,
    merges,
    freezeRow: headerRowNum,
    autoFilterRef: rangeRef(1, headerRowNum, maxCol, lastFilterRow),
  }
}

function buildAssetOverviewSheet(
  report: ReportSummaryData,
  data: LayerDataState,
  options: ExecutiveReportExportOptions,
): WorksheetSpec {
  const rows: SheetRow[] = []
  const merges: string[] = []
  const maxCol = 5
  const periodStr = `${formatDateVi(report.filters.from)} – ${formatDateVi(report.filters.to)}`

  rows.push({
    row: 1,
    height: 32,
    cells: fillMergedRowCells(
      1,
      maxCol,
      'THỐNG KÊ HIỆN TRẠNG TÀI SẢN & CÔNG TRÌNH MẠNG LƯỚI CẤP NƯỚC',
      S.BANNER_TITLE,
    ),
  })
  merges.push(rangeRef(1, 1, maxCol, 1))

  rows.push({
    row: 2,
    height: 22,
    cells: fillMergedRowCells(
      1,
      maxCol,
      `${options.organizationName}  |  Kỳ báo cáo: ${periodStr}  |  Mã báo cáo: ${options.reportCode}`,
      S.BANNER_SUB,
    ),
  })
  merges.push(rangeRef(1, 2, maxCol, 2))

  let r = 4
  rows.push({
    row: r,
    height: 25,
    cells: fillMergedRowCells(
      1,
      maxCol,
      'I. CƠ CẤU TÀI SẢN CẬP NHẬT TRONG KỲ THEO TRẠNG THÁI VẬN HÀNH',
      S.SECTION_HEADER,
    ),
  })
  merges.push(rangeRef(1, r, maxCol, r))
  r += 1

  rows.push({
    row: r,
    height: 24,
    cells: [
      { col: 1, value: 'STT', style: S.TH_CENTER },
      { col: 2, value: 'Trạng thái vận hành tài sản', style: S.TH_LEFT },
      { col: 3, value: 'Số lượng cập nhật', style: S.TH_CENTER },
      { col: 4, value: 'Tỷ trọng (%)', style: S.TH_CENTER },
      { col: 5, value: 'Khuyến nghị quản lý kỹ thuật', style: S.TH_LEFT },
    ],
  })
  r += 1

  report.assetStatus.forEach((item, idx) => {
    const alt = idx % 2 === 1
    const pct = report.summary.assets
      ? Number(((item.value / report.summary.assets) * 100).toFixed(2))
      : 0
    rows.push({
      row: r,
      height: 22,
      cells: [
        { col: 1, value: idx + 1, style: alt ? S.TD_CENTER_ALT : S.TD_CENTER },
        { col: 2, value: ASSET_STATUS_LABELS[item.key] ?? item.key, style: alt ? S.TD_TEXT_ALT : S.TD_TEXT },
        { col: 3, value: item.value, style: alt ? S.TD_INT_ALT : S.TD_INT },
        { col: 4, value: pct, style: alt ? S.TD_DEC_ALT : S.TD_DEC },
        {
          col: 5,
          value:
            item.key === 'need_inspection'
              ? 'Lập lịch kiểm tra thực địa và cập nhật nhật ký bảo dưỡng'
              : item.key === 'maintenance'
                ? 'Theo dõi tiến độ bảo trì định kỳ'
                : item.key === 'pending_data'
                  ? 'Bổ sung đường kính, vật liệu, công suất hoặc địa chỉ còn thiếu'
                  : 'Đang vận hành bình thường trên mạng lưới',
          style: alt ? S.TD_TEXT_ALT : S.TD_TEXT,
        },
      ],
    })
    r += 1
  })

  rows.push({
    row: r,
    height: 24,
    cells: [
      { col: 1, value: '', style: S.TOTAL_LABEL },
      { col: 2, value: 'TỔNG CỘNG TÀI SẢN CẬP NHẬT TRONG KỲ', style: S.TOTAL_LABEL },
      { col: 3, value: report.summary.assets, style: S.TOTAL_INT },
      { col: 4, value: report.summary.assets > 0 ? 100 : 0, style: S.TOTAL_DEC },
      { col: 5, value: '', style: S.TOTAL_LABEL },
    ],
  })
  r += 2

  // Loaded network breakdown by asset type
  const loadedAssets = flattenAssets(data).filter((a) => a.properties.type !== 'label')
  rows.push({
    row: r,
    height: 25,
    cells: fillMergedRowCells(
      1,
      maxCol,
      `II. THỐNG KÊ HẠ TẦNG ĐANG NẠP TRÊN BẢN ĐỒ THEO LOẠI CÔNG TRÌNH (${loadedAssets.length} ĐỐI TƯỢNG)`,
      S.SECTION_HEADER,
    ),
  })
  merges.push(rangeRef(1, r, maxCol, r))
  r += 1

  rows.push({
    row: r,
    height: 24,
    cells: [
      { col: 1, value: 'STT', style: S.TH_CENTER },
      { col: 2, value: 'Nhóm công trình / Hạ tầng', style: S.TH_LEFT },
      { col: 3, value: 'Số đối tượng', style: S.TH_CENTER },
      { col: 4, value: 'Đang hoạt động', style: S.TH_CENTER },
      { col: 5, value: 'Cần kiểm tra / Bảo trì / Chờ bổ sung', style: S.TH_CENTER },
    ],
  })
  r += 1

  const typeKeys = ['water_plant', 'raw_water_lake', 'pipeline', 'canal', 'supply_zone', 'boundary'] as const
  typeKeys.forEach((key, idx) => {
    const group = loadedAssets.filter((a) => a.properties.type === key)
    const activeCount = group.filter((a) => a.properties.status === 'active').length
    const attentionCount = group.length - activeCount
    const alt = idx % 2 === 1
    rows.push({
      row: r,
      height: 22,
      cells: [
        { col: 1, value: idx + 1, style: alt ? S.TD_CENTER_ALT : S.TD_CENTER },
        { col: 2, value: ASSET_TYPE_LABELS[key] ?? key, style: alt ? S.TD_TEXT_ALT : S.TD_TEXT },
        { col: 3, value: group.length, style: alt ? S.TD_INT_ALT : S.TD_INT },
        { col: 4, value: activeCount, style: alt ? S.TD_INT_ALT : S.TD_INT },
        { col: 5, value: attentionCount, style: attentionCount > 0 ? S.BADGE_WARN : alt ? S.TD_INT_ALT : S.TD_INT },
      ],
    })
    r += 1
  })

  return {
    name: '3. Hiện trạng Tài sản',
    columns: [8, 36, 18, 18, 42],
    rows,
    merges,
  }
}

// Standard CRC-32 for PKZIP (.xlsx)
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function buildZipArchive(files: Array<{ path: string; content: string }>): Uint8Array {
  const encoder = new TextEncoder()
  const entries = files.map((file) => {
    const nameBytes = encoder.encode(file.path)
    const dataBytes = encoder.encode(file.content)
    return {
      nameBytes,
      dataBytes,
      crc: crc32(dataBytes),
      offset: 0,
    }
  })

  // Valid MS-DOS date/time (2026-12-06 12:00:00)
  const dosTime = (12 << 11) | (0 << 5) | 0
  const dosDate = ((2026 - 1980) << 9) | (12 << 5) | 6

  let localSize = 0
  for (const entry of entries) {
    entry.offset = localSize
    localSize += 30 + entry.nameBytes.length + entry.dataBytes.length
  }

  let centralSize = 0
  for (const entry of entries) {
    centralSize += 46 + entry.nameBytes.length
  }

  const totalSize = localSize + centralSize + 22
  const out = new Uint8Array(totalSize)
  const view = new DataView(out.buffer)
  let pos = 0

  for (const entry of entries) {
    view.setUint32(pos, 0x04034b50, true) // Local file header signature
    view.setUint16(pos + 4, 20, true) // Version needed (2.0)
    view.setUint16(pos + 6, 0x0800, true) // UTF-8 filename flag
    view.setUint16(pos + 8, 0, true) // Store method (0)
    view.setUint16(pos + 10, dosTime, true)
    view.setUint16(pos + 12, dosDate, true)
    view.setUint32(pos + 14, entry.crc, true)
    view.setUint32(pos + 18, entry.dataBytes.length, true)
    view.setUint32(pos + 22, entry.dataBytes.length, true)
    view.setUint16(pos + 26, entry.nameBytes.length, true)
    view.setUint16(pos + 28, 0, true)
    pos += 30
    out.set(entry.nameBytes, pos)
    pos += entry.nameBytes.length
    out.set(entry.dataBytes, pos)
    pos += entry.dataBytes.length
  }

  const centralStart = pos
  for (const entry of entries) {
    view.setUint32(pos, 0x02014b50, true) // Central directory header signature
    view.setUint16(pos + 4, 20, true) // Version made by
    view.setUint16(pos + 6, 20, true) // Version needed
    view.setUint16(pos + 8, 0x0800, true) // UTF-8 filename flag
    view.setUint16(pos + 10, 0, true) // Store method (0)
    view.setUint16(pos + 12, dosTime, true)
    view.setUint16(pos + 14, dosDate, true)
    view.setUint32(pos + 16, entry.crc, true)
    view.setUint32(pos + 20, entry.dataBytes.length, true)
    view.setUint32(pos + 24, entry.dataBytes.length, true)
    view.setUint16(pos + 28, entry.nameBytes.length, true)
    view.setUint16(pos + 30, 0, true)
    view.setUint16(pos + 32, 0, true)
    view.setUint16(pos + 34, 0, true)
    view.setUint16(pos + 36, 0, true)
    view.setUint32(pos + 38, 0, true)
    view.setUint32(pos + 42, entry.offset, true)
    pos += 46
    out.set(entry.nameBytes, pos)
    pos += entry.nameBytes.length
  }

  // End of central directory record
  view.setUint32(pos, 0x06054b50, true)
  view.setUint16(pos + 4, 0, true)
  view.setUint16(pos + 6, 0, true)
  view.setUint16(pos + 8, entries.length, true)
  view.setUint16(pos + 10, entries.length, true)
  view.setUint32(pos + 12, centralSize, true)
  view.setUint32(pos + 16, centralStart, true)
  view.setUint16(pos + 20, 0, true)

  return out
}

export function buildExecutiveReportXlsx(
  report: ReportSummaryData,
  incidents: ReportIncidentRow[],
  data: LayerDataState,
  options: ExecutiveReportExportOptions,
): Uint8Array {
  const sheets = [
    buildExecutiveSummarySheet(report, options),
    buildIncidentLedgerSheet(report, incidents, options),
    buildAssetOverviewSheet(report, data, options),
  ]

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheets
    .map(
      (_, idx) =>
        `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('\n  ')}
</Types>`

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheets
      .map(
        (sheet, idx) =>
          `<sheet name="${escapeAttr(sheet.name.slice(0, 31))}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`,
      )
      .join('\n    ')}
  </sheets>
</workbook>`

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheets
    .map(
      (_, idx) =>
        `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`,
    )
    .join('\n  ')}
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`

  const files: Array<{ path: string; content: string }> = [
    { path: '[Content_Types].xml', content: contentTypesXml },
    { path: '_rels/.rels', content: rootRelsXml },
    { path: 'xl/workbook.xml', content: workbookXml },
    { path: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { path: 'xl/styles.xml', content: buildStylesXml() },
    ...sheets.map((sheet, idx) => ({
      path: `xl/worksheets/sheet${idx + 1}.xml`,
      content: serializeWorksheet(sheet),
    })),
  ]

  return buildZipArchive(files)
}
