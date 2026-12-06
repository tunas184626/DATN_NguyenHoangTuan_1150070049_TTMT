import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  AlertCircle,
  BarChart3,
  CalendarRange,
  CheckCircle2,
  FileSpreadsheet,
  Filter,
  Inbox,
  Layers,
  MapPin,
  RefreshCw,
  RotateCcw,
  Table2,
  X,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { DataSourceMode, LayerDataState } from '../../types/gis'
import type { ReportFilters, ReportSummaryData } from '../../types/reports'
import { loadAllReportIncidents, loadReportSummary } from '../../services/reportService'
import { buildLocalReport, buildLocalReportIncidents } from '../../utils/reports'
import { buildExecutiveReportXlsx, type ExecutiveReportExportOptions } from '../../utils/reportExcelExport'
import { flattenAllFeatures } from '../../utils/metrics'
import ReportBusiness from './ReportBusiness'
import ReportExportModal from './ReportExportModal'
import ReportIncidentLedger from './ReportIncidentLedger'

interface ReportsViewProps {
  data: LayerDataState
  dataSourceMode: DataSourceMode
  preparedBy: string
}

interface ExportFeedback {
  ok: boolean
  text: string
}

const ASSET_STATUS_META: Record<string, { label: string; color: string; dot: string }> = {
  active: { label: 'Hoạt động', color: '#10b981', dot: 'bg-emerald-500' },
  maintenance: { label: 'Bảo trì', color: '#f59e0b', dot: 'bg-amber-500' },
  need_inspection: { label: 'Cần kiểm tra', color: '#f97316', dot: 'bg-orange-500' },
  pending_data: { label: 'Chờ dữ liệu', color: '#94a3b8', dot: 'bg-slate-400' },
}

const INCIDENT_SEVERITY_LABELS: Record<string, string> = {
  low: 'Thấp',
  medium: 'Trung bình',
  high: 'Cao',
}

const SEVERITY_GRADIENT_IDS: Record<string, string> = {
  low: 'url(#sevLowGrad)',
  medium: 'url(#sevMedGrad)',
  high: 'url(#sevHighGrad)',
}

const TOOLTIP_STYLE = {
  borderRadius: '12px',
  border: '1px solid rgba(226, 232, 240, 0.95)',
  backgroundColor: 'rgba(255, 255, 255, 0.97)',
  boxShadow: '0 10px 28px rgba(15, 23, 42, 0.1)',
  fontSize: '12px',
  fontWeight: 600,
  padding: '8px 12px',
}

function inputDate(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  return ['year', 'month', 'day']
    .map((type) => parts.find((part) => part.type === type)?.value)
    .join('-')
}

function defaultFilters(): ReportFilters {
  const to = inputDate(new Date())
  const calendar = new Date(`${to}T00:00:00Z`)
  const from = new Date(Date.UTC(calendar.getUTCFullYear(), calendar.getUTCMonth() - 5, 1))
  return { from: inputDate(from), to, region: '' }
}

type ReportPresetKey = '30d' | '3m' | '6m' | 'ytd'

const REPORT_PRESETS: Array<{ key: ReportPresetKey; label: string }> = [
  { key: '30d', label: '30 ngày' },
  { key: '3m', label: '3 tháng' },
  { key: '6m', label: '6 tháng' },
  { key: 'ytd', label: 'Năm nay' },
]

function buildPresetRange(preset: ReportPresetKey): { from: string; to: string } {
  const to = inputDate(new Date())
  const calendar = new Date(`${to}T00:00:00Z`)
  if (preset === '30d') {
    const from = new Date(calendar.getTime() - 29 * 86_400_000)
    return { from: inputDate(from), to }
  }
  if (preset === '3m') {
    const from = new Date(Date.UTC(calendar.getUTCFullYear(), calendar.getUTCMonth() - 2, 1))
    return { from: inputDate(from), to }
  }
  if (preset === 'ytd') {
    return { from: `${calendar.getUTCFullYear()}-01-01`, to }
  }
  const from = new Date(Date.UTC(calendar.getUTCFullYear(), calendar.getUTCMonth() - 5, 1))
  return { from: inputDate(from), to }
}

function formatDateTime(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function formatDate(value: string): string {
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('vi-VN').format(date)
}

function hashReport(value: string): string {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).toUpperCase().padStart(8, '0')
}

function getReportCode(report: ReportSummaryData, issuedAt: string): string {
  const stamp = issuedAt.replace(/\D/g, '').slice(0, 12)
  const fingerprint = hashReport(
    JSON.stringify({
      filters: report.filters,
      summary: report.summary,
      assetStatus: report.assetStatus,
      incidentSeverity: report.incidentSeverity,
      trend: report.trend,
      business: report.business,
      incidentType: report.incidentType,
      serviceImpact: report.serviceImpact,
      snapshot: report.generatedAt,
    }),
  ).slice(0, 8)
  return `BC-${stamp}-${fingerprint}`
}

function hasValues(items: Array<{ value: number }>): boolean {
  return items.some((item) => item.value > 0)
}

export default function ReportsView({ data, dataSourceMode, preparedBy }: ReportsViewProps) {
  const [draftFilters, setDraftFilters] = useState<ReportFilters>(defaultFilters)
  const [appliedFilters, setAppliedFilters] = useState<ReportFilters>(() => ({ ...draftFilters }))
  const [serverReport, setServerReport] = useState<ReportSummaryData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [issuedAt] = useState(() => new Date().toISOString())
  const [view, setView] = useState<'summary' | 'ledger'>('summary')
  const [exporting, setExporting] = useState(false)
  const [showExportModal, setShowExportModal] = useState(false)
  const [exportFeedback, setExportFeedback] = useState<ExportFeedback | null>(null)
  const [regionOpen, setRegionOpen] = useState(false)

  const requestVersion = useRef(0)
  const initialFilters = useRef(appliedFilters)
  const exportController = useRef<AbortController | null>(null)

  const localReport = useMemo(() => buildLocalReport(data, appliedFilters), [appliedFilters, data])
  const report = serverReport ?? localReport
  const code = useMemo(() => getReportCode(report, issuedAt), [issuedAt, report])
  const isDatabase = report.trace.source === 'database'

  const assetChart = useMemo(
    () =>
      report.assetStatus.map((item) => ({
        ...item,
        label: ASSET_STATUS_META[item.key]?.label ?? item.key,
        color: ASSET_STATUS_META[item.key]?.color ?? '#64748b',
        dot: ASSET_STATUS_META[item.key]?.dot ?? 'bg-slate-400',
      })),
    [report.assetStatus],
  )

  const severityChart = useMemo(
    () =>
      report.incidentSeverity.map((item) => ({
        ...item,
        label: INCIDENT_SEVERITY_LABELS[item.key] ?? item.key,
        fill: SEVERITY_GRADIENT_IDS[item.key] ?? 'url(#sevLowGrad)',
      })),
    [report.incidentSeverity],
  )

  const trendChart = useMemo(
    () =>
      report.trend.map((item) => ({
        ...item,
        label: `T${Number(item.month.slice(5, 7))}/${item.month.slice(2, 4)}`,
      })),
    [report.trend],
  )

  const trendStats = useMemo(() => {
    if (!trendChart.length) return { peak: 0, avg: '0' }
    const peak = Math.max(...trendChart.map((d) => d.incidents))
    const sum = trendChart.reduce((acc, d) => acc + d.incidents, 0)
    const avg = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(
      sum / trendChart.length,
    )
    return { peak, avg }
  }, [trendChart])

  const regionSuggestions = useMemo(
    () =>
      Array.from(
        new Set(
          flattenAllFeatures(data)
            .map((feature) => feature.properties.address)
            .filter(Boolean),
        ),
      ).sort((left, right) => left.localeCompare(right, 'vi')),
    [data],
  )

  const filteredRegions = useMemo(() => {
    const q = draftFilters.region.trim().toLocaleLowerCase('vi')
    const matched = q
      ? regionSuggestions.filter(
          (item) => item.toLocaleLowerCase('vi').includes(q) && item !== draftFilters.region.trim(),
        )
      : regionSuggestions
    return matched.slice(0, 6)
  }, [draftFilters.region, regionSuggestions])

  const fetchReport = useCallback(
    async (filters: ReportFilters) => {
      const version = ++requestVersion.current
      exportController.current?.abort()
      setExporting(false)
      setExportFeedback(null)
      setAppliedFilters(filters)
      setServerReport(null)
      setError('')
      if (dataSourceMode !== 'api') return

      setLoading(true)
      try {
        const next = await loadReportSummary(filters)
        if (requestVersion.current === version) setServerReport(next)
      } catch (reason) {
        if (requestVersion.current === version) {
          setError(
            reason instanceof Error
              ? `${reason.message}. Đang dùng dữ liệu trên thiết bị.`
              : 'Không thể đồng bộ máy chủ. Đang dùng dữ liệu trên thiết bị.',
          )
        }
      } finally {
        if (requestVersion.current === version) setLoading(false)
      }
    },
    [dataSourceMode],
  )

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchReport(initialFilters.current)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [fetchReport])

  useEffect(() => () => exportController.current?.abort(), [])

  const applyWithFilters = (next: ReportFilters) => {
    if (!next.from || !next.to) {
      setError('Vui lòng chọn từ ngày và đến ngày.')
      return
    }
    if (next.from > next.to) {
      setError('Ngày kết thúc phải sau ngày bắt đầu.')
      return
    }
    const from = new Date(next.from)
    const to = new Date(next.to)
    if (
      (to.getUTCFullYear() - from.getUTCFullYear()) * 12 +
        to.getUTCMonth() -
        from.getUTCMonth() >=
      120
    ) {
      setError('Hỗ trợ tối đa 120 tháng.')
      return
    }
    void fetchReport({ ...next, region: next.region.trim() })
  }

  const handleApply = () => {
    setRegionOpen(false)
    applyWithFilters(draftFilters)
  }

  const handleReset = () => {
    const next = defaultFilters()
    setDraftFilters(next)
    setRegionOpen(false)
    void fetchReport(next)
  }

  const handleSelectPreset = (preset: ReportPresetKey) => {
    const range = buildPresetRange(preset)
    const next: ReportFilters = { ...range, region: draftFilters.region.trim() }
    setDraftFilters(next)
    setRegionOpen(false)
    void fetchReport(next)
  }

  const hasPendingFilterChanges =
    draftFilters.from !== appliedFilters.from ||
    draftFilters.to !== appliedFilters.to ||
    draftFilters.region.trim() !== appliedFilters.region

  const runExport = async (options: ExecutiveReportExportOptions) => {
    if (exporting || loading) return
    setExporting(true)
    setExportFeedback(null)
    const controller = new AbortController()
    exportController.current = controller
    try {
      const allRows = isDatabase
        ? await loadAllReportIncidents(appliedFilters, controller.signal)
        : buildLocalReportIncidents(data, appliedFilters)
      if (controller.signal.aborted) return

      const bytes = buildExecutiveReportXlsx(report, allRows, data, options)
      const scopeTag = isDatabase ? 'API' : 'cuc-bo'
      const blob = new Blob([bytes.buffer as ArrayBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `Bao-cao-Dieu-hanh-${scopeTag}-${appliedFilters.from}-${appliedFilters.to}.xlsx`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setExportFeedback({
        ok: true,
        text: `Đã xuất báo cáo Excel (${allRows.length.toLocaleString('vi-VN')} sự cố).`,
      })
      setShowExportModal(false)
    } catch (reason) {
      if (!controller.signal.aborted) {
        setExportFeedback({
          ok: false,
          text: reason instanceof Error ? reason.message : 'Xuất báo cáo thất bại.',
        })
      }
    } finally {
      if (!controller.signal.aborted) setExporting(false)
    }
  }

  const sourceLabel = isDatabase ? 'Trực tuyến' : 'Cục bộ'
  const resolvedRate =
    report.summary.incidents > 0
      ? Math.round((report.summary.resolvedIncidents / report.summary.incidents) * 100)
      : null

  const kpiCards = [
    {
      label: 'Tài sản',
      value: report.summary.assets,
      pill: null as { text: string; className: string } | null,
      icon: Layers,
      gradient: 'from-white via-white to-water-50/55',
      iconWrap: 'border-water-100 bg-water-50 text-water-700',
      valueColor: 'text-slate-900',
    },
    {
      label: 'Tổng sự cố',
      value: report.summary.incidents,
      pill: report.filters.region
        ? {
            text: report.filters.region,
            className: 'bg-slate-100 text-slate-600',
          }
        : null,
      icon: Activity,
      gradient: 'from-white via-white to-indigo-50/45',
      iconWrap: 'border-indigo-100 bg-indigo-50/80 text-indigo-600',
      valueColor: 'text-slate-900',
    },
    {
      label: 'Đang mở',
      value: report.summary.openIncidents,
      pill:
        report.business.overdueOpen > 0
          ? {
              text: `${report.business.overdueOpen} quá hạn`,
              className: 'bg-rose-100 text-rose-700',
            }
          : null,
      icon: AlertCircle,
      gradient: 'from-white via-white to-amber-50/50',
      iconWrap: 'border-amber-100 bg-amber-50 text-amber-600',
      valueColor: report.summary.openIncidents > 0 ? 'text-amber-600' : 'text-slate-900',
    },
    {
      label: 'Hoàn tất',
      value: report.summary.resolvedIncidents,
      pill:
        resolvedRate !== null
          ? {
              text: `${resolvedRate}%`,
              className: 'bg-emerald-100 text-emerald-700',
            }
          : null,
      icon: CheckCircle2,
      gradient: 'from-white via-white to-emerald-50/55',
      iconWrap: 'border-emerald-100 bg-emerald-50 text-emerald-600',
      valueColor: 'text-emerald-600',
    },
  ]

  return (
    <div className="report-print-root h-full overflow-y-auto pr-0.5">
      {/* Sleek Minimal Command & Filter Toolbar */}
      <section className="report-no-print mb-3 rounded-2xl border border-slate-200/80 bg-white shadow-panel">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base font-extrabold tracking-tight text-slate-900 sm:text-lg">
              Báo cáo vận hành
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                isDatabase
                  ? 'border-emerald-200/80 bg-emerald-50 text-emerald-700'
                  : 'border-amber-200/80 bg-amber-50 text-amber-800'
              }`}
            >
              <span
                className={`size-1.5 rounded-full ${
                  isDatabase ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              {sourceLabel}
            </span>
            <span className="hidden rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 md:inline-block">
              {formatDate(report.filters.from)} – {formatDate(report.filters.to)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <nav
              className="flex gap-0.5 rounded-xl border border-slate-200/80 bg-slate-100/80 p-0.5"
              aria-label="Nội dung báo cáo"
            >
              <button
                type="button"
                aria-pressed={view === 'summary'}
                onClick={() => setView('summary')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  view === 'summary'
                    ? 'bg-white text-water-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <BarChart3 className="size-3.5" aria-hidden="true" />
                Tổng quan
              </button>
              <button
                type="button"
                aria-pressed={view === 'ledger'}
                onClick={() => setView('ledger')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  view === 'ledger'
                    ? 'bg-white text-water-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Table2 className="size-3.5" aria-hidden="true" />
                Sổ chi tiết
                <span
                  className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] font-extrabold ${
                    view === 'ledger'
                      ? 'bg-water-100 text-water-800'
                      : 'bg-slate-200/80 text-slate-600'
                  }`}
                >
                  {report.summary.incidents}
                </span>
              </button>
            </nav>

            <button
              type="button"
              onClick={() => {
                setExportFeedback(null)
                setShowExportModal(true)
              }}
              disabled={loading || exporting}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-emerald-600/90 bg-gradient-to-r from-emerald-600 to-teal-600 px-3 text-xs font-bold text-white shadow-sm transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FileSpreadsheet className="size-3.5" aria-hidden="true" />
              Xuất Excel
            </button>
          </div>
        </div>

        {/* Row 2: One-Line Filter Strip with Custom Region Dropdown */}
        <div className="rounded-b-2xl bg-slate-50/50 px-4 py-2.5 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1" role="group" aria-label="Kỳ báo cáo nhanh">
              {REPORT_PRESETS.map((preset) => {
                const range = buildPresetRange(preset.key)
                const active =
                  appliedFilters.from === range.from && appliedFilters.to === range.to
                return (
                  <button
                    key={preset.key}
                    type="button"
                    disabled={loading}
                    onClick={() => handleSelectPreset(preset.key)}
                    className={`h-8 rounded-xl border px-2.5 text-xs font-semibold transition ${
                      active
                        ? 'border-water-600 bg-water-600 text-white shadow-sm'
                        : 'border-slate-200/90 bg-white text-slate-600 hover:border-water-300 hover:text-water-800'
                    }`}
                  >
                    {preset.label}
                  </button>
                )
              })}
            </div>

            <span className="hidden h-5 w-px bg-slate-200/90 lg:block" aria-hidden="true" />

            <div className="flex items-center gap-1.5">
              <label className="relative flex items-center" aria-label="Từ ngày">
                <CalendarRange
                  className="pointer-events-none absolute left-2.5 size-3.5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="date"
                  aria-label="Từ ngày"
                  className="field-input !h-8 !w-[136px] !rounded-xl !py-1 !pl-8 !pr-2 !text-xs"
                  value={draftFilters.from}
                  onChange={(event) =>
                    setDraftFilters((current) => ({ ...current, from: event.target.value }))
                  }
                />
              </label>
              <span className="text-xs text-slate-300" aria-hidden="true">
                –
              </span>
              <label className="flex items-center" aria-label="Đến ngày">
                <input
                  type="date"
                  aria-label="Đến ngày"
                  className="field-input !h-8 !w-[124px] !rounded-xl !px-2.5 !py-1 !text-xs"
                  value={draftFilters.to}
                  onChange={(event) =>
                    setDraftFilters((current) => ({ ...current, to: event.target.value }))
                  }
                />
              </label>
            </div>

            {/* Custom Region Autocomplete (Replaces native browser datalist) */}
            <div
              className="relative min-w-[155px] flex-1"
              onBlur={(event) => {
                if (
                  !(event.relatedTarget instanceof Node) ||
                  !event.currentTarget.contains(event.relatedTarget)
                ) {
                  setRegionOpen(false)
                }
              }}
            >
              <MapPin
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                aria-label="Lọc theo khu vực"
                autoComplete="off"
                className="field-input !h-8 w-full !rounded-xl !py-1 !pl-8 !pr-7 !text-xs"
                value={draftFilters.region}
                placeholder="Khu vực..."
                onFocus={() => setRegionOpen(true)}
                onChange={(event) => {
                  setDraftFilters((current) => ({ ...current, region: event.target.value }))
                  setRegionOpen(true)
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    handleApply()
                  } else if (event.key === 'Escape') {
                    setRegionOpen(false)
                  }
                }}
              />
              {draftFilters.region && (
                <button
                  type="button"
                  aria-label="Xóa khu vực lọc"
                  onClick={() => {
                    const cleared = { ...draftFilters, region: '' }
                    setDraftFilters(cleared)
                    if (appliedFilters.region) applyWithFilters(cleared)
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="size-3" />
                </button>
              )}

              {regionOpen && filteredRegions.length > 0 && (
                <div className="absolute left-0 right-0 top-9 z-40 max-h-52 overflow-y-auto rounded-xl border border-slate-200/95 bg-white p-1.5 shadow-[0_12px_28px_-4px_rgba(15,23,42,0.14)]">
                  {filteredRegions.map((region) => (
                    <button
                      key={region}
                      type="button"
                      onClick={() => {
                        const next = { ...draftFilters, region }
                        setDraftFilters(next)
                        setRegionOpen(false)
                        applyWithFilters(next)
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:bg-teal-50/80 hover:text-teal-900"
                    >
                      <MapPin className="size-3 shrink-0 text-teal-600" aria-hidden="true" />
                      <span className="truncate">{region}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleApply}
                disabled={loading}
                className={`primary-btn !h-8 !gap-1.5 !rounded-xl !px-3 !text-xs disabled:cursor-wait disabled:opacity-60 ${
                  hasPendingFilterChanges ? 'ring-2 ring-water-300 ring-offset-1' : ''
                }`}
              >
                {loading ? (
                  <RefreshCw className="size-3.5 animate-spin" />
                ) : (
                  <Filter className="size-3.5" />
                )}
                {loading ? 'Đang tải…' : hasPendingFilterChanges ? 'Lọc *' : 'Lọc'}
              </button>
              <button
                type="button"
                onClick={handleReset}
                disabled={loading}
                aria-label="Đặt lại bộ lọc"
                title="Đặt lại bộ lọc"
                className="ghost-btn !h-8 !w-8 !rounded-xl !bg-white !p-0 text-slate-500 hover:text-slate-800"
              >
                <RotateCcw className="size-3.5" />
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-2 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900"
            >
              <AlertCircle className="size-3.5 shrink-0 text-amber-600" />
              {error}
            </div>
          )}

          {exportFeedback?.ok && (
            <div
              role="status"
              className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3 py-1.5 text-xs font-medium text-emerald-900"
            >
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600" />
                {exportFeedback.text}
              </span>
              <button
                type="button"
                aria-label="Đóng thông báo xuất báo cáo"
                onClick={() => setExportFeedback(null)}
                className="rounded p-0.5 opacity-60 hover:opacity-100"
              >
                <X className="size-3.5" />
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Main Sheet */}
      <div className="report-print-sheet space-y-3 pb-4">
        {/* Formal Header (Print Only) */}
        <header className="report-print-header panel hidden items-start justify-between gap-4 p-4 print:flex">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-water-700">
              WebGIS hệ thống cấp nước
            </p>
            <h2 className="mt-1 text-xl font-extrabold text-slate-900">
              Báo cáo tổng hợp hạ tầng và sự cố
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {formatDate(report.filters.from)} – {formatDate(report.filters.to)} ·{' '}
              {report.filters.region || 'Tất cả khu vực'}
            </p>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-slate-600">
            <dt className="font-semibold">Mã báo cáo</dt>
            <dd className="font-mono font-bold text-slate-800">{code}</dd>
            <dt className="font-semibold">Người lập</dt>
            <dd>{preparedBy}</dd>
            <dt className="font-semibold">Thời điểm lập</dt>
            <dd>{formatDateTime(issuedAt)}</dd>
            <dt className="font-semibold">Nguồn</dt>
            <dd>{isDatabase ? 'Đồng bộ máy chủ' : 'Dữ liệu trên thiết bị'}</dd>
          </dl>
        </header>

        {/* Hero KPI Row */}
        <section
          className={`report-kpis grid grid-cols-2 gap-3 md:grid-cols-4 ${
            view === 'ledger' ? 'hidden print:grid' : ''
          }`}
        >
          {kpiCards.map(({ label, value, pill, icon: Icon, gradient, iconWrap, valueColor }) => (
            <article
              key={label}
              className={`panel rounded-2xl border-slate-200/80 bg-gradient-to-br ${gradient} p-4 shadow-panel transition hover:-translate-y-0.5 hover:shadow-md`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-xs font-semibold text-slate-500">{label}</span>
                  {pill && (
                    <span
                      className={`max-w-[110px] truncate rounded-full px-2 py-0.5 text-[10px] font-bold print:hidden ${pill.className}`}
                    >
                      {pill.text}
                    </span>
                  )}
                </div>
                <span
                  className={`flex size-9 shrink-0 items-center justify-center rounded-2xl border print:hidden ${iconWrap}`}
                  aria-hidden="true"
                >
                  <Icon className="size-4" />
                </span>
              </div>
              <p className={`mt-2.5 text-3xl font-extrabold tracking-tight ${valueColor}`}>
                {value.toLocaleString('vi-VN')}
              </p>
            </article>
          ))}
        </section>

        {/* Mini KPI Strip on Ledger Tab */}
        {view === 'ledger' && (
          <div className="report-no-print grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {[
              ['Tổng sự cố', report.summary.incidents, 'text-slate-900', 'bg-white'],
              ['Đang mở', report.summary.openIncidents, 'text-amber-600', 'bg-amber-50/35'],
              ['Quá hạn', report.business.overdueOpen, 'text-rose-600', 'bg-rose-50/35'],
              ['Hoàn tất', report.summary.resolvedIncidents, 'text-emerald-600', 'bg-emerald-50/35'],
            ].map(([title, count, tone, bg]) => (
              <div
                key={String(title)}
                className={`flex items-center justify-between rounded-2xl border border-slate-200/80 ${bg} px-4 py-2.5 shadow-panel`}
              >
                <span className="text-xs font-semibold text-slate-500">{title}</span>
                <strong className={`text-lg font-extrabold ${tone}`}>
                  {Number(count).toLocaleString('vi-VN')}
                </strong>
              </div>
            ))}
          </div>
        )}

        {/* Ledger Table */}
        {view === 'ledger' && (
          <ReportIncidentLedger
            key={`${JSON.stringify(appliedFilters)}-${report.trace.source}`}
            data={data}
            filters={appliedFilters}
            database={isDatabase}
          />
        )}

        {/* Charts Grid */}
        <section
          className={`report-charts grid grid-cols-1 gap-3 lg:grid-cols-2 ${
            view === 'ledger' ? 'hidden print:grid' : ''
          }`}
        >
          {/* Chart 1: Donut with Center Stat & Custom Side Legend */}
          <article className="panel rounded-2xl border-slate-200/80 p-4 shadow-panel">
            <header className="mb-2 flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-slate-800">Trạng thái tài sản</p>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 print:hidden">
                {report.summary.assets.toLocaleString('vi-VN')}
              </span>
            </header>
            <div className="h-[240px]">
              {hasValues(assetChart) ? (
                <div className="grid h-full grid-cols-[1fr_1.05fr] items-center gap-3">
                  <div className="relative h-full min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={assetChart}
                          dataKey="value"
                          nameKey="label"
                          cx="50%"
                          cy="50%"
                          innerRadius={54}
                          outerRadius={80}
                          paddingAngle={3}
                          strokeWidth={0}
                        >
                          {assetChart.map((item) => (
                            <Cell key={item.key} fill={item.color} />
                          ))}
                        </Pie>
                        <Tooltip contentStyle={TOOLTIP_STYLE} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-xl font-extrabold tracking-tight text-slate-900">
                        {report.summary.assets.toLocaleString('vi-VN')}
                      </span>
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Tài sản
                      </span>
                    </div>
                  </div>

                  <ul className="space-y-2.5 pr-1">
                    {assetChart.map((item) => {
                      const pct = report.summary.assets
                        ? Math.round((item.value / report.summary.assets) * 100)
                        : 0
                      return (
                        <li key={item.key} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="flex items-center gap-1.5 font-medium text-slate-600">
                              <span className={`size-2 shrink-0 rounded-full ${item.dot}`} />
                              <span className="truncate">{item.label}</span>
                            </span>
                            <span className="font-mono text-xs font-bold text-slate-800">
                              {item.value.toLocaleString('vi-VN')}
                            </span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full transition-all duration-500"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: item.color,
                              }}
                            />
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-1.5 rounded-2xl bg-slate-50/70 text-slate-400">
                  <Inbox className="size-5 opacity-60" aria-hidden="true" />
                  <span className="text-xs font-medium">Chưa có dữ liệu</span>
                </div>
              )}
            </div>
          </article>

          {/* Chart 2: Gradient BarChart with Direct Value Labels */}
          <article className="panel rounded-2xl border-slate-200/80 p-4 shadow-panel">
            <header className="mb-2 flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-slate-800">Mức độ sự cố</p>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 print:hidden">
                {report.summary.incidents.toLocaleString('vi-VN')}
              </span>
            </header>
            <div className="h-[240px]">
              {hasValues(severityChart) ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={severityChart}
                    barSize={48}
                    margin={{ top: 20, right: 8, left: -20, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="sevLowGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#38bdf8" />
                        <stop offset="100%" stopColor="#0284c7" />
                      </linearGradient>
                      <linearGradient id="sevMedGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#fbbf24" />
                        <stop offset="100%" stopColor="#d97706" />
                      </linearGradient>
                      <linearGradient id="sevHighGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#fb7185" />
                        <stop offset="100%" stopColor="#e11d48" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis
                      dataKey="label"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: '#64748b', fontSize: 12, fontWeight: 600 }}
                    />
                    <YAxis
                      allowDecimals={false}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: '#94a3b8', fontSize: 11 }}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(241, 245, 249, 0.65)', radius: 10 }}
                      contentStyle={TOOLTIP_STYLE}
                    />
                    <Bar dataKey="value" name="Sự cố" radius={[10, 10, 4, 4]}>
                      {severityChart.map((entry) => (
                        <Cell key={entry.key} fill={entry.fill} />
                      ))}
                      <LabelList
                        dataKey="value"
                        position="top"
                        style={{ fill: '#334155', fontSize: '12px', fontWeight: 700 }}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-1.5 rounded-2xl bg-slate-50/70 text-slate-400">
                  <Inbox className="size-5 opacity-60" aria-hidden="true" />
                  <span className="text-xs font-medium">Chưa có dữ liệu</span>
                </div>
              )}
            </div>
          </article>

          {/* Chart 3: Smooth Ocean-Gradient AreaChart */}
          <article className="panel rounded-2xl border-slate-200/80 p-4 shadow-panel lg:col-span-2">
            <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-bold text-slate-800">Xu hướng sự cố theo tháng</p>
              <div className="flex items-center gap-1.5 print:hidden">
                <span className="rounded-full bg-water-50 px-2.5 py-0.5 text-[11px] font-semibold text-water-800">
                  Đỉnh: {trendStats.peak}
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                  TB: {trendStats.avg}/tháng
                </span>
              </div>
            </header>
            <div className="h-[250px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendChart} margin={{ top: 12, right: 12, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="reportIncidentGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#0ea5e9" stopOpacity={0.32} />
                      <stop offset="65%" stopColor="#1ca2c4" stopOpacity={0.08} />
                      <stop offset="100%" stopColor="#1ca2c4" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#64748b', fontSize: 12, fontWeight: 500 }}
                  />
                  <YAxis
                    allowDecimals={false}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#94a3b8', fontSize: 11 }}
                  />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Area
                    type="monotone"
                    dataKey="incidents"
                    name="Sự cố"
                    stroke="#0284c7"
                    strokeWidth={2.75}
                    fill="url(#reportIncidentGradient)"
                    dot={{ r: 3.5, fill: '#ffffff', stroke: '#0284c7', strokeWidth: 2 }}
                    activeDot={{ r: 5.5, fill: '#0284c7', stroke: '#ffffff', strokeWidth: 2.5 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </article>
        </section>

        {/* SLA & Operational Insights */}
        {view === 'summary' && <ReportBusiness report={report} />}

        {/* Minimal Footer on Screen, Full Audit Footer on Print */}
        <footer className="report-print-footer panel grid gap-2 rounded-2xl border-slate-200/70 bg-slate-50/50 px-4 py-2 text-[11px] text-slate-400 md:grid-cols-2">
          <p>
            <span className="print:hidden">
              Cập nhật {formatDateTime(report.generatedAt)} · {preparedBy}
            </span>
            <span className="hidden print:inline">
              <strong className="text-slate-700">Truy vết dữ liệu:</strong> tổng hợp {formatDateTime(report.generatedAt)}; tài sản mới nhất {formatDateTime(report.trace.latestAssetUpdate)}; sự cố mới nhất {formatDateTime(report.trace.latestIncidentUpdate)}.
            </span>
          </p>
          <p className="md:text-right">
            <span className="font-mono print:hidden">{code}</span>
            <span className="hidden print:inline">
              <strong className="text-slate-700">Đối soát:</strong> {code} · Người lập: {preparedBy} · Đúng hạn SLA:{' '}
              {report.business.slaOnTimeRate === null
                ? '—'
                : `${report.business.slaOnTimeRate.toFixed(1)}% (${report.business.resolvedOnTime}/${report.business.resolvedSlaEligible})`}{' '}
              · {isDatabase ? 'Phạm vi toàn bộ máy chủ.' : 'Phạm vi cục bộ trên thiết bị.'}
            </span>
          </p>
        </footer>
      </div>

      {showExportModal && (
        <ReportExportModal
          defaultPreparedBy={preparedBy}
          reportCode={code}
          incidentCount={report.summary.incidents}
          assetCount={report.summary.assets}
          periodLabel={`${formatDate(report.filters.from)} – ${formatDate(report.filters.to)}`}
          exporting={exporting}
          error={exportFeedback?.ok === false ? exportFeedback.text : undefined}
          onClose={() => setShowExportModal(false)}
          onConfirm={runExport}
        />
      )}
    </div>
  )
}
