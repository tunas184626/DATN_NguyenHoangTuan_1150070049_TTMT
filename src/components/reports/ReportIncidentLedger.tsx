import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Inbox,
  RefreshCw,
} from 'lucide-react'
import type { LayerDataState } from '../../types/gis'
import type { ReportFilters, ReportIncidentPage } from '../../types/reports'
import { loadAllReportIncidents, loadReportIncidents } from '../../services/reportService'
import { buildIncidentReportCsv, buildLocalReportIncidents, REPORT_INCIDENT_LABELS } from '../../utils/reports'

interface Props {
  data: LayerDataState
  filters: ReportFilters
  database: boolean
}

const PAGE_SIZE = 20
const label = (key: string) => REPORT_INCIDENT_LABELS[key] ?? key

const SEVERITY_STYLE: Record<string, { dot: string; text: string }> = {
  high: { dot: 'bg-rose-500', text: 'font-semibold text-rose-700' },
  medium: { dot: 'bg-amber-500', text: 'font-medium text-amber-800' },
  low: { dot: 'bg-sky-500', text: 'text-slate-600' },
}

const STATUS_STYLE: Record<string, string> = {
  resolved: 'border-emerald-200/90 bg-emerald-50 text-emerald-700',
  in_progress: 'border-sky-200/90 bg-sky-50 text-sky-700',
  new: 'border-amber-200/90 bg-amber-50 text-amber-800',
}

const IMPACT_DOT: Record<string, { dot: string; text: string }> = {
  interrupted: { dot: 'bg-rose-500', text: 'font-medium text-rose-700' },
  reduced: { dot: 'bg-amber-500', text: 'font-medium text-amber-700' },
  none: { dot: 'bg-emerald-500', text: 'text-emerald-700' },
  unknown: { dot: 'bg-slate-300', text: 'text-slate-400' },
}

const formatTime = (value: string | null) => {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Intl.DateTimeFormat('vi-VN', {
      dateStyle: 'short',
      timeZone: 'Asia/Ho_Chi_Minh',
    }).format(date)
  }
  return new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(date)
}

export default function ReportIncidentLedger({ data, filters, database }: Props) {
  const [page, setPage] = useState(1)
  const [serverPage, setServerPage] = useState<ReportIncidentPage | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exportNote, setExportNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [retry, setRetry] = useState(0)
  const [snapshotTime] = useState(() => Date.now())
  const exportController = useRef<AbortController | null>(null)
  const localRows = useMemo(() => buildLocalReportIncidents(data, filters), [data, filters])

  useEffect(() => {
    if (!database) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setLoading(true)
      setServerPage(null)
      setError('')
      try {
        const next = await loadReportIncidents(
          filters,
          (page - 1) * PAGE_SIZE,
          PAGE_SIZE,
          controller.signal,
        )
        if (!controller.signal.aborted) {
          const maxPage = Math.max(1, Math.ceil(next.meta.total / PAGE_SIZE))
          if (page > maxPage) setPage(maxPage)
          else setServerPage(next)
        }
      } catch (reason) {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : 'Không thể tải sổ sự cố')
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [database, filters, page, retry])

  useEffect(() => () => exportController.current?.abort(), [])

  const rows = database
    ? (serverPage?.rows ?? [])
    : localRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const total = database ? serverPage?.meta.total : localRows.length
  const pages = total === undefined ? 1 : Math.max(1, Math.ceil(total / PAGE_SIZE))
  const rangeStart = rows.length > 0 ? (page - 1) * PAGE_SIZE + 1 : 0
  const rangeEnd = (page - 1) * PAGE_SIZE + rows.length

  const exportCsv = async () => {
    setExporting(true)
    setExportNote(null)
    const controller = new AbortController()
    exportController.current = controller
    try {
      const allRows = database
        ? await loadAllReportIncidents(filters, controller.signal)
        : localRows
      if (controller.signal.aborted) return
      const url = URL.createObjectURL(
        new Blob([buildIncidentReportCsv(allRows)], { type: 'text/csv;charset=utf-8' }),
      )
      const link = document.createElement('a')
      link.href = url
      link.download = `So-su-co-${database ? 'API' : 'du-lieu-thiet-bi'}-${filters.from}-${filters.to}.csv`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setExportNote({
        ok: true,
        text: `Đã xuất ${allRows.length.toLocaleString('vi-VN')} hồ sơ ra CSV.`,
      })
    } catch (reason) {
      if (!controller.signal.aborted) {
        setExportNote({
          ok: false,
          text: reason instanceof Error ? reason.message : 'Xuất CSV thất bại.',
        })
      }
    } finally {
      if (!controller.signal.aborted) setExporting(false)
    }
  }

  return (
    <section className="report-no-print overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-panel">
      {/* Minimalist Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-water-50 text-water-700">
            <FileSpreadsheet className="size-4" aria-hidden="true" />
          </span>
          <h3 className="text-sm font-bold text-slate-800">Sổ sự cố</h3>
          {total !== undefined && (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
              {total.toLocaleString('vi-VN')}
            </span>
          )}
          <span className="hidden rounded-md border border-slate-200/80 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-400 sm:inline">
            UTC+7
          </span>
        </div>

        <button
          className="ghost-btn !h-8 !gap-1.5 !rounded-xl !border-slate-200 !bg-slate-50/70 !px-3 !text-xs hover:!border-water-300 hover:!bg-water-50 hover:!text-water-900 disabled:opacity-50"
          type="button"
          disabled={exporting || loading}
          onClick={() => void exportCsv()}
        >
          {exporting ? (
            <RefreshCw className="size-3.5 animate-spin text-water-700" />
          ) : (
            <Download className="size-3.5 text-water-700" />
          )}
          {exporting ? 'Đang xuất…' : 'Xuất CSV'}
        </button>
      </header>

      {exportNote && (
        <div
          role="status"
          className={`flex items-center gap-2 border-b px-4 py-2 text-xs font-medium sm:px-5 ${
            exportNote.ok
              ? 'border-emerald-200/80 bg-emerald-50/70 text-emerald-800'
              : 'border-rose-200/80 bg-rose-50/70 text-rose-800'
          }`}
        >
          {exportNote.ok ? (
            <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="size-3.5 shrink-0 text-rose-600" />
          )}
          {exportNote.text}
        </div>
      )}

      {error ? (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-rose-50/50 p-5 text-xs text-rose-800">
          <span className="flex items-center gap-2 font-medium">
            <AlertCircle className="size-4 shrink-0 text-rose-600" />
            {error}
          </span>
          <button
            type="button"
            className="ghost-btn !h-8 !px-3 !text-xs"
            onClick={() => setRetry((current) => current + 1)}
          >
            Thử lại
          </button>
        </div>
      ) : loading ? (
        <div className="divide-y divide-slate-100 p-4 sm:px-5" role="status" aria-label="Đang tải">
          {Array.from({ length: 5 }, (_, idx) => (
            <div key={idx} className="flex items-center justify-between gap-4 py-3">
              <div className="space-y-1.5">
                <div className="h-3.5 w-40 animate-pulse rounded bg-slate-200/80" />
                <div className="h-3 w-56 animate-pulse rounded bg-slate-100" />
              </div>
              <div className="flex items-center gap-3">
                <div className="h-5 w-16 animate-pulse rounded-full bg-slate-100" />
                <div className="h-4 w-20 animate-pulse rounded bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
          <span className="flex size-11 items-center justify-center rounded-2xl bg-slate-50 text-slate-400 ring-1 ring-slate-200/70">
            <Inbox className="size-5" aria-hidden="true" />
          </span>
          <p className="mt-2.5 text-sm font-semibold text-slate-600">Chưa có hồ sơ phù hợp</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[940px] text-left text-xs">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-2.5 sm:pl-5">Mã &amp; Địa điểm</th>
                <th className="px-3 py-2.5">Loại</th>
                <th className="px-3 py-2.5">Trạng thái</th>
                <th className="px-3 py-2.5">Phụ trách</th>
                <th className="px-3 py-2.5">Ghi nhận</th>
                <th className="px-3 py-2.5">Hạn SLA</th>
                <th className="px-3 py-2.5">Hoàn tất</th>
                <th className="px-4 py-2.5 sm:pr-5">Ảnh hưởng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100/90 bg-white">
              {rows.map((row) => {
                const sev = SEVERITY_STYLE[row.severity] ?? {
                  dot: 'bg-slate-400',
                  text: 'text-slate-600',
                }
                const statusBadge =
                  STATUS_STYLE[row.status] ?? 'border-slate-200 bg-slate-50 text-slate-700'
                const impact = IMPACT_DOT[row.serviceImpact] ?? {
                  dot: 'bg-slate-300',
                  text: 'text-slate-500',
                }
                const isOverdue =
                  row.status !== 'resolved' &&
                  Boolean(row.dueAt && new Date(row.dueAt).getTime() < snapshotTime)

                return (
                  <tr key={row.id} className="align-middle transition hover:bg-water-50/35">
                    <td className="max-w-[260px] px-4 py-2.5 sm:pl-5">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-700">
                          {row.code}
                        </span>
                        <span className="truncate font-semibold text-slate-800" title={row.name}>
                          {row.name}
                        </span>
                      </div>
                      {row.address && (
                        <p className="mt-0.5 truncate text-[11px] text-slate-400" title={row.address}>
                          {row.address}
                        </p>
                      )}
                    </td>

                    <td className="whitespace-nowrap px-3 py-2.5">
                      <p className="font-medium text-slate-700">{label(row.incidentType)}</p>
                      <p className={`mt-0.5 inline-flex items-center gap-1 text-[11px] ${sev.text}`}>
                        <span className={`size-1.5 rounded-full ${sev.dot}`} />
                        {label(row.severity)}
                      </p>
                    </td>

                    <td className="whitespace-nowrap px-3 py-2.5">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusBadge}`}
                      >
                        {label(row.status)}
                      </span>
                    </td>

                    <td className="max-w-[140px] truncate px-3 py-2.5">
                      {row.assignedTo ? (
                        <span className="font-medium text-slate-700">{row.assignedTo}</span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>

                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-slate-500">
                      {formatTime(row.reportedAt)}
                    </td>

                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px]">
                      {isOverdue ? (
                        <span className="rounded-md bg-rose-50 px-1.5 py-0.5 font-semibold text-rose-700 ring-1 ring-rose-200/70">
                          {formatTime(row.dueAt)}
                        </span>
                      ) : (
                        <span className="text-slate-500">{formatTime(row.dueAt)}</span>
                      )}
                    </td>

                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-slate-500">
                      {formatTime(row.resolvedAt)}
                    </td>

                    <td className="whitespace-nowrap px-4 py-2.5 text-[11px] sm:pr-5">
                      <span className={`inline-flex items-center gap-1.5 ${impact.text}`}>
                        <span className={`size-1.5 rounded-full ${impact.dot}`} />
                        {label(row.serviceImpact)}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <footer className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/40 px-4 py-2 text-xs text-slate-400 sm:px-5">
        <span>
          {total === undefined
            ? '…'
            : total === 0
              ? '0 hồ sơ'
              : `${rangeStart.toLocaleString('vi-VN')}–${rangeEnd.toLocaleString('vi-VN')} / ${total.toLocaleString('vi-VN')}`}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Trang trước"
            className="ghost-btn !h-7 !w-7 !rounded-lg !p-0 disabled:opacity-35"
            disabled={page <= 1 || loading}
            onClick={() => setPage((current) => current - 1)}
          >
            <ChevronLeft className="size-4" />
          </button>
          <span className="min-w-[3rem] text-center font-mono text-[11px] font-semibold text-slate-600">
            {page}/{pages}
          </span>
          <button
            type="button"
            aria-label="Trang sau"
            className="ghost-btn !h-7 !w-7 !rounded-lg !p-0 disabled:opacity-35"
            disabled={page >= pages || loading || total === undefined}
            onClick={() => setPage((current) => current + 1)}
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      </footer>
    </section>
  )
}
