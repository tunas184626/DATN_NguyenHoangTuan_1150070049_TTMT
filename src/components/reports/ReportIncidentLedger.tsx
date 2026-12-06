import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileSpreadsheet,
  Inbox,
} from 'lucide-react'
import type { LayerDataState } from '../../types/gis'
import type { ReportFilters, ReportIncidentPage } from '../../types/reports'
import { loadReportIncidents } from '../../services/reportService'
import {
  buildLocalReportIncidents,
  evaluateIncidentSla,
  REPORT_CHANNEL_LABELS,
  REPORT_INCIDENT_LABELS,
} from '../../utils/reports'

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

const SLA_BADGE_STYLE: Record<'good' | 'warn' | 'bad' | 'neutral', string> = {
  good: 'border-emerald-200/80 bg-emerald-50/80 text-emerald-700',
  warn: 'border-amber-200/80 bg-amber-50/80 text-amber-800',
  bad: 'border-rose-200/80 bg-rose-50 text-rose-700',
  neutral: 'border-slate-200/80 bg-slate-50 text-slate-500',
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

function buildPageList(current: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, i) => i + 1)
  }
  const items: Array<number | 'ellipsis'> = [1]
  const start = Math.max(2, current - 1)
  const end = Math.min(totalPages - 1, current + 1)
  if (start > 2) items.push('ellipsis')
  for (let p = start; p <= end; p += 1) items.push(p)
  if (end < totalPages - 1) items.push('ellipsis')
  items.push(totalPages)
  return items
}

export default function ReportIncidentLedger({
  data,
  filters,
  database,
}: Props) {
  const [page, setPage] = useState(1)
  const [serverPage, setServerPage] = useState<ReportIncidentPage | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [snapshotTime] = useState(() => Date.now())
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

  const rows = database
    ? (serverPage?.rows ?? [])
    : localRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const total = database ? serverPage?.meta.total : localRows.length
  const pages = total === undefined ? 1 : Math.max(1, Math.ceil(total / PAGE_SIZE))
  const rangeStart = rows.length > 0 ? (page - 1) * PAGE_SIZE + 1 : 0
  const rangeEnd = (page - 1) * PAGE_SIZE + rows.length
  const pageItems = buildPageList(page, pages)

  return (
    <section className="report-no-print overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-panel">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-white via-white to-emerald-50/35 px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-emerald-100 bg-emerald-50 text-emerald-600">
            <FileSpreadsheet className="size-4" aria-hidden="true" />
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900">Sổ chi tiết sự cố</h3>
            {total !== undefined && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                {total.toLocaleString('vi-VN')} hồ sơ
              </span>
            )}
            <span className="hidden rounded-md border border-emerald-200/70 bg-emerald-50/60 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700 sm:inline">
              Đủ 21 trường chi tiết
            </span>
          </div>
        </div>

      </header>

      {error ? (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-rose-50/50 p-5 text-xs text-rose-800">
          <span className="flex items-center gap-2 font-medium">
            <AlertCircle className="size-4 shrink-0 text-rose-600" />
            {error}
          </span>
          <button
            type="button"
            className="ghost-btn !h-8 !rounded-xl !px-3 !text-xs"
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
          <table className="w-full min-w-[1180px] text-left text-xs">
            <thead className="border-b border-slate-100 bg-slate-50/75 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <tr>
                <th className="w-10 px-3 py-2.5 text-center sm:pl-5">#</th>
                <th className="px-3 py-2.5">Hồ sơ &amp; Địa điểm</th>
                <th className="px-3 py-2.5">Hiện trạng &amp; Khắc phục</th>
                <th className="px-3 py-2.5">Phân loại</th>
                <th className="px-3 py-2.5">Trạng thái</th>
                <th className="px-3 py-2.5">Đánh giá SLA</th>
                <th className="px-3 py-2.5">Phụ trách</th>
                <th className="px-3 py-2.5">Mốc giờ (UTC+7)</th>
                <th className="px-4 py-2.5 sm:pr-5">Ảnh hưởng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100/90 bg-white">
              {rows.map((row, index) => {
                const stt = (page - 1) * PAGE_SIZE + index + 1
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
                const sla = evaluateIncidentSla(row, snapshotTime)
                const hasCoords =
                  typeof row.latitude === 'number' &&
                  typeof row.longitude === 'number' &&
                  Number.isFinite(row.latitude) &&
                  Number.isFinite(row.longitude)

                return (
                  <tr key={row.id} className="align-top transition hover:bg-water-50/35">
                    <td className="px-3 py-3 text-center font-mono text-[11px] text-slate-400 sm:pl-5">
                      {stt}
                    </td>

                    <td className="max-w-[240px] px-3 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-700">
                          {row.code}
                        </span>
                        <span className="truncate font-semibold text-slate-800" title={row.name}>
                          {row.name}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                        <span className="truncate" title={row.address || 'Chưa cập nhật địa chỉ'}>
                          {row.address || 'Chưa cập nhật địa chỉ'}
                        </span>
                        {hasCoords && (
                          <a
                            href={`https://www.google.com/maps?q=${row.latitude},${row.longitude}`}
                            target="_blank"
                            rel="noreferrer"
                            title="Mở vị trí trên Google Maps"
                            className="shrink-0 text-water-700 hover:text-water-900"
                          >
                            <ExternalLink className="size-3" />
                          </a>
                        )}
                      </div>
                      {row.linkedAssets && (
                        <p
                          className="mt-0.5 truncate text-[10.5px] font-medium text-teal-700"
                          title={row.linkedAssets}
                        >
                          Tài sản: {row.linkedAssets}
                        </p>
                      )}
                    </td>

                    <td className="max-w-[260px] px-3 py-3">
                      <p
                        className="line-clamp-2 text-xs leading-snug text-slate-700"
                        title={row.description}
                      >
                        {row.description || '—'}
                      </p>
                      {(row.resolutionNote || row.initialResponse) && (
                        <p
                          className="mt-1 line-clamp-1 text-[11px] text-emerald-700"
                          title={row.resolutionNote || row.initialResponse || ''}
                        >
                          ↳ {row.resolutionNote || row.initialResponse}
                        </p>
                      )}
                    </td>

                    <td className="whitespace-nowrap px-3 py-3">
                      <p className="font-medium text-slate-700">{label(row.incidentType)}</p>
                      <p className={`mt-0.5 inline-flex items-center gap-1 text-[11px] ${sev.text}`}>
                        <span className={`size-1.5 rounded-full ${sev.dot}`} />
                        {label(row.severity)}
                      </p>
                    </td>

                    <td className="whitespace-nowrap px-3 py-3">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusBadge}`}
                      >
                        {label(row.status)}
                      </span>
                      {row.detectionChannel && (
                        <p className="mt-1 text-[10.5px] text-slate-400">
                          {REPORT_CHANNEL_LABELS[row.detectionChannel] ?? row.detectionChannel}
                        </p>
                      )}
                    </td>

                    <td className="whitespace-nowrap px-3 py-3">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${SLA_BADGE_STYLE[sla.tone]}`}
                      >
                        {sla.label}
                      </span>
                      {sla.durationHours !== null && (
                        <p className="mt-1 font-mono text-[10.5px] text-slate-500">
                          Xử lý: {sla.durationHours}h
                        </p>
                      )}
                    </td>

                    <td className="max-w-[130px] truncate px-3 py-3">
                      {row.assignedTo ? (
                        <span className="font-medium text-slate-700">{row.assignedTo}</span>
                      ) : (
                        <span className="text-amber-600">Chưa giao</span>
                      )}
                    </td>

                    <td className="whitespace-nowrap px-3 py-3 font-mono text-[10.5px] leading-relaxed text-slate-500">
                      <p>Mở: {formatTime(row.reportedAt)}</p>
                      <p>Hạn: {formatTime(row.dueAt)}</p>
                      {row.resolvedAt && (
                        <p className="font-semibold text-emerald-700">
                          Đóng: {formatTime(row.resolvedAt)}
                        </p>
                      )}
                    </td>

                    <td className="whitespace-nowrap px-4 py-3 text-[11px] sm:pr-5">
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

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/40 px-4 py-2.5 text-xs text-slate-400 sm:px-5">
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
          {pageItems.map((item, idx) =>
            item === 'ellipsis' ? (
              <span key={`e-${idx}`} className="px-1 text-slate-300">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                onClick={() => setPage(item)}
                disabled={loading}
                className={`h-7 min-w-7 rounded-lg px-1.5 font-mono text-[11px] font-bold transition ${
                  item === page
                    ? 'bg-water-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {item}
              </button>
            ),
          )}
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
