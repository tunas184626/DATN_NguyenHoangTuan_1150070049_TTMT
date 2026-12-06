import type { LayerDataState } from '../types/gis'
import type { ReportBusinessMetrics, ReportFilters, ReportIncidentRow, ReportSummaryData } from '../types/reports'
import { flattenAssets, flattenIncidents } from './metrics'

const REPORT_DAY_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
})

function reportDay(value: string): string | null {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  // Legacy date-only records represent the recorded calendar day, not midnight UTC.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return date.toISOString().slice(0, 10) === value ? value : null
  const parts = REPORT_DAY_FORMAT.formatToParts(date)
  return ['year', 'month', 'day'].map((type) => parts.find((part) => part.type === type)?.value).join('-')
}

function isInPeriod(value: string, filters: ReportFilters): boolean {
  const day = reportDay(value)
  return day !== null && day >= filters.from && day <= filters.to
}

function isInRegion(address: string, region: string): boolean {
  const query = region.trim().toLocaleLowerCase('vi-VN')
  return !query || address.toLocaleLowerCase('vi-VN').includes(query)
}

function latest(values: string[]): string | null {
  const valid = values
    .map((value) => new Date(value))
    .filter((date) => !Number.isNaN(date.getTime()))
    .sort((left, right) => right.getTime() - left.getTime())
  return valid[0]?.toISOString() ?? null
}

function buildMonths(from: string, to: string): string[] {
  const start = new Date(`${from}T00:00:00.000Z`)
  const end = new Date(`${to}T00:00:00.000Z`)
  const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1))
  const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1))
  const months: string[] = []

  while (cursor <= last && months.length < 120) {
    months.push(`${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`)
    cursor.setUTCMonth(cursor.getUTCMonth() + 1)
  }
  return months
}

export function buildLocalReport(data: LayerDataState, filters: ReportFilters): ReportSummaryData {
  const assets = flattenAssets(data).filter((feature) =>
    isInPeriod(feature.properties.lastUpdated, filters) && isInRegion(feature.properties.address, filters.region),
  )
  const incidents = flattenIncidents(data).filter((feature) =>
    isInPeriod(feature.properties.reportedAt ?? feature.properties.reportedDate, filters) && isInRegion(feature.properties.address, filters.region),
  )

  const assetStatus = ['active', 'maintenance', 'need_inspection', 'pending_data'].map((key) => ({
    key,
    value: assets.filter((feature) => feature.properties.status === key).length,
  }))
  const incidentSeverity = ['low', 'medium', 'high'].map((key) => ({
    key,
    value: incidents.filter((feature) => feature.properties.severity === key).length,
  }))
  const trend = buildMonths(filters.from, filters.to).map((month) => ({
    month,
    incidents: incidents.filter((feature) => reportDay(feature.properties.reportedAt ?? feature.properties.reportedDate)?.startsWith(month)).length,
  }))

  return {
    generatedAt: new Date().toISOString(),
    filters,
    summary: {
      assets: assets.length,
      incidents: incidents.length,
      openIncidents: incidents.filter((feature) => feature.properties.status !== 'resolved').length,
      resolvedIncidents: incidents.filter((feature) => feature.properties.status === 'resolved').length,
    },
    assetStatus,
    incidentSeverity,
    trend,
    business: buildReportBusiness(buildLocalReportIncidents(data, filters)),
    incidentType: countBy(incidents.map((feature) => feature.properties.incidentType)),
    serviceImpact: countBy(incidents.map((feature) => feature.properties.intake?.serviceImpact ?? 'unknown')),
    trace: {
      source: 'local',
      latestAssetUpdate: latest(assets.map((feature) => feature.properties.lastUpdated)),
      latestIncidentUpdate: latest(incidents.map((feature) => feature.properties.lastUpdated)),
    },
  }
}

function countBy(keys: string[]): Array<{ key: string; value: number }> {
  const counts = new Map<string, number>()
  keys.forEach((key) => counts.set(key, (counts.get(key) ?? 0) + 1))
  return Array.from(counts, ([key, value]) => ({ key, value })).sort((a, b) => b.value - a.value || a.key.localeCompare(b.key))
}

export function buildLocalReportIncidents(data: LayerDataState, filters: ReportFilters): ReportIncidentRow[] {
  const assetNameMap = new Map(
    flattenAssets(data).map((asset) => [asset.properties.id, asset.properties.name] as const),
  )
  return flattenIncidents(data)
    .filter(
      (feature) =>
        isInPeriod(feature.properties.reportedAt ?? feature.properties.reportedDate, filters) &&
        isInRegion(feature.properties.address, filters.region),
    )
    .map(({ geometry, properties: p }) => {
      const coords = geometry?.type === 'Point' ? geometry.coordinates : null
      const lng = typeof coords?.[0] === 'number' && Number.isFinite(coords[0]) ? coords[0] : null
      const lat = typeof coords?.[1] === 'number' && Number.isFinite(coords[1]) ? coords[1] : null
      const linkedIds = p.assetIds ?? (p.assetId ? [p.assetId] : [])
      const linkedNames = linkedIds
        .map((id) => assetNameMap.get(id) ?? id)
        .filter(Boolean)
        .join('; ')
      const latestNote = p.notes?.length ? p.notes[p.notes.length - 1] ?? null : null

      return {
        id: p.id,
        code: p.incidentCode,
        name: p.name,
        incidentType: p.incidentType,
        severity: p.severity,
        status: p.status,
        description: p.description ?? '',
        address: p.address,
        assignedTo: p.assignedTo || p.assignedUserId || null,
        reportedAt: p.reportedAt ?? p.reportedDate,
        dueAt: p.dueAt ?? null,
        // lastUpdated also changes for comments/assignments, so it cannot stand in for resolution time.
        resolvedAt: p.resolvedAt ?? null,
        serviceImpact: p.intake?.serviceImpact ?? 'unknown',
        escalationLevel: p.escalationLevel ?? 0,
        latitude: lat,
        longitude: lng,
        detectionChannel: p.intake?.detectionChannel ?? null,
        initialResponse: p.intake?.initialResponse || null,
        resolutionNote: p.status === 'resolved' ? latestNote : null,
        linkedAssets: linkedNames || null,
      }
    })
    .sort(
      (a, b) =>
        new Date(b.reportedAt).getTime() - new Date(a.reportedAt).getTime() ||
        a.id.localeCompare(b.id),
    )
}

export function buildReportBusiness(rows: ReportIncidentRow[], now = Date.now()): ReportBusinessMetrics {
  const open = rows.filter((row) => row.status !== 'resolved')
  const resolved = rows.filter((row) => row.status === 'resolved')
  const timestamp = (value: string | null) => value ? new Date(value).getTime() : NaN
  const hasTime = (value: string | null) => Boolean(value?.includes('T')) && Number.isFinite(timestamp(value))
  const timed = resolved.filter((row) => hasTime(row.resolvedAt)
    && hasTime(row.reportedAt) && timestamp(row.resolvedAt) >= timestamp(row.reportedAt))
  const eligible = timed.filter((row) => hasTime(row.dueAt))
  const onTime = eligible.filter((row) => timestamp(row.resolvedAt) <= timestamp(row.dueAt)).length
  return {
    overdueOpen: open.filter((row) => timestamp(row.dueAt) < now).length,
    unassignedOpen: open.filter((row) => !row.assignedTo?.trim()).length,
    highPriorityOpen: open.filter((row) => row.severity === 'high').length,
    openMissingDeadline: open.filter((row) => !Number.isFinite(timestamp(row.dueAt))).length,
    resolvedOnTime: onTime, resolvedLate: eligible.length - onTime,
    resolvedSlaEligible: eligible.length, resolvedMissingTiming: resolved.length - eligible.length,
    resolutionSample: timed.length,
    averageResolutionMinutes: timed.length > 0
      ? timed.reduce((sum, row) => sum + (timestamp(row.resolvedAt) - timestamp(row.reportedAt)) / 60_000, 0) / timed.length : null,
    slaOnTimeRate: eligible.length > 0 ? onTime / eligible.length * 100 : null,
  }
}

export const REPORT_INCIDENT_LABELS: Record<string, string> = {
  leak: 'Rò rỉ', pressure_loss: 'Giảm áp', pipe_burst: 'Vỡ ống', turbid_water: 'Nước đục', need_inspection: 'Cần kiểm tra',
  new: 'Mới ghi nhận', in_progress: 'Đang xử lý', resolved: 'Hoàn tất',
  low: 'Thấp', medium: 'Trung bình', high: 'Cao',
  none: 'Không ảnh hưởng', reduced: 'Giảm cấp nước', interrupted: 'Ngừng cấp nước', unknown: 'Chưa xác định',
}

export function buildReportRecommendations(report: ReportSummaryData): string[] {
  const metrics = report.business
  const actions: string[] = []
  if (metrics.overdueOpen) actions.push(`Rà soát ${metrics.overdueOpen} sự cố quá hạn; cập nhật tiến độ và phương án khôi phục cấp nước.`)
  if (metrics.unassignedOpen) actions.push(`Phân công người phụ trách cho ${metrics.unassignedOpen} sự cố đang mở chưa có người nhận.`)
  const interrupted = report.serviceImpact.find((item) => item.key === 'interrupted')?.value ?? 0
  if (interrupted) actions.push(`Đối soát ${interrupted} hồ sơ có ngừng cấp nước trong kỳ; xác nhận phạm vi ảnh hưởng và kết quả khôi phục.`)
  if (metrics.resolvedMissingTiming || metrics.openMissingDeadline) actions.push(`Bổ sung dữ liệu thời gian: ${metrics.resolvedMissingTiming} hồ sơ hoàn tất chưa đủ để tính tỷ lệ đúng hạn, ${metrics.openMissingDeadline} hồ sơ mở thiếu hạn xử lý.`)
  if (metrics.resolvedLate) actions.push(`Phân tích nguyên nhân ${metrics.resolvedLate} sự cố hoàn tất trễ hạn để điều chỉnh điều phối và vật tư.`)
  return actions
}

export const REPORT_CHANNEL_LABELS: Record<string, string> = {
  site_inspection: 'Kiểm tra hiện trường',
  phone: 'Tiếp nhận điện thoại',
  field_report: 'Nhân viên báo cáo',
}

export type IncidentSlaTone = 'good' | 'warn' | 'bad' | 'neutral'

export function evaluateIncidentSla(
  row: ReportIncidentRow,
  now = Date.now(),
): { label: string; tone: IncidentSlaTone; durationHours: number | null } {
  const ts = (value: string | null | undefined) => (value ? new Date(value).getTime() : NaN)
  const hasFullTime = (value: string | null | undefined) =>
    Boolean(value?.includes('T')) && Number.isFinite(ts(value))

  const reportedMs = ts(row.reportedAt)
  const dueMs = ts(row.dueAt)
  const resolvedMs = ts(row.resolvedAt)

  const durationHours =
    row.status === 'resolved' &&
    hasFullTime(row.reportedAt) &&
    hasFullTime(row.resolvedAt) &&
    resolvedMs >= reportedMs
      ? Number(((resolvedMs - reportedMs) / 3_600_000).toFixed(2))
      : null

  if (row.status === 'resolved') {
    if (durationHours === null || !hasFullTime(row.dueAt)) {
      return { label: 'Thiếu mốc giờ', tone: 'neutral', durationHours }
    }
    if (resolvedMs <= dueMs) {
      return { label: 'Đúng hạn SLA', tone: 'good', durationHours }
    }
    const lateHours = ((resolvedMs - dueMs) / 3_600_000).toFixed(1)
    return { label: `Trễ hạn (+${lateHours}h)`, tone: 'warn', durationHours }
  }

  if (!Number.isFinite(dueMs)) {
    return { label: 'Chưa gắn SLA', tone: 'neutral', durationHours: null }
  }
  if (dueMs < now) {
    const overdueHours = Math.max(0.1, (now - dueMs) / 3_600_000).toFixed(1)
    return { label: `Quá hạn (${overdueHours}h)`, tone: 'bad', durationHours: null }
  }
  return { label: 'Trong hạn', tone: 'good', durationHours: null }
}

export function formatReportVnTime(value: string | null | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-')
    return `${d}/${m}/${y}`
  }
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
}

// Protect spreadsheet users from formula injection and keep Vietnamese readable in Excel.
export function reportCsvCell(value: string): string {
  let index = 0
  while (index < value.length && (value.charCodeAt(index) <= 32 || /\s/.test(value[index]))) index += 1
  const safe = /^[=+\-@]/.test(value.slice(index)) ? `'${value}` : value
  return `"${safe.replaceAll('"', '""')}"`
}

export function buildIncidentReportCsv(rows: ReportIncidentRow[]): string {
  const header = [
    'STT',
    'Mã sự cố',
    'Tên sự cố',
    'Loại',
    'Mức độ',
    'Trạng thái',
    'Đánh giá SLA',
    'Thời gian xử lý (giờ)',
    'Cấp cảnh báo',
    'Ảnh hưởng cấp nước',
    'Kênh tiếp nhận',
    'Phụ trách',
    'Địa chỉ',
    'Mô tả hiện trạng',
    'Xử lý ban đầu',
    'Kết quả khắc phục',
    'Tài sản liên quan',
    'Ghi nhận (VN UTC+7)',
    'Hạn xử lý (VN UTC+7)',
    'Hoàn tất (VN UTC+7)',
    'Tọa độ WGS84',
    'Link Google Maps',
    'Ghi nhận (UTC)',
  ]
  const label = (value: string) => REPORT_INCIDENT_LABELS[value] ?? value
  const utc = (value: string | null) => {
    if (!value) return ''
    const date = new Date(value)
    return value.includes('T') && !Number.isNaN(date.getTime()) ? date.toISOString() : value
  }
  const now = Date.now()

  return (
    '\uFEFF' +
    [
      header,
      ...rows.map((row, idx) => {
        const sla = evaluateIncidentSla(row, now)
        const hasCoords =
          typeof row.latitude === 'number' &&
          typeof row.longitude === 'number' &&
          Number.isFinite(row.latitude) &&
          Number.isFinite(row.longitude)
        const coordsText = hasCoords
          ? `${row.latitude!.toFixed(6)}, ${row.longitude!.toFixed(6)}`
          : ''
        const mapsUrl = hasCoords
          ? `https://www.google.com/maps?q=${row.latitude},${row.longitude}`
          : ''

        return [
          String(idx + 1),
          row.code,
          row.name,
          label(row.incidentType),
          label(row.severity),
          label(row.status),
          sla.label,
          sla.durationHours !== null ? String(sla.durationHours) : '',
          `Cấp ${row.escalationLevel ?? 0}`,
          label(row.serviceImpact),
          row.detectionChannel ? (REPORT_CHANNEL_LABELS[row.detectionChannel] ?? row.detectionChannel) : '',
          row.assignedTo ?? '',
          row.address,
          row.description ?? '',
          row.initialResponse ?? '',
          row.resolutionNote ?? '',
          row.linkedAssets ?? '',
          formatReportVnTime(row.reportedAt),
          formatReportVnTime(row.dueAt),
          formatReportVnTime(row.resolvedAt),
          coordsText,
          mapsUrl,
          utc(row.reportedAt),
        ]
      }),
    ]
      .map((cells) => cells.map(reportCsvCell).join(','))
      .join('\r\n')
  )
}
