import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Flame,
  HelpCircle,
  Sparkles,
  UserRoundX,
  Waves,
} from 'lucide-react'
import type { ReportSummaryData } from '../../types/reports'
import { REPORT_INCIDENT_LABELS } from '../../utils/reports'

const IMPACT_META: Array<{
  key: string
  shortLabel: string
  barClass: string
  dotClass: string
  pillClass: string
}> = [
  {
    key: 'interrupted',
    shortLabel: 'Ngừng cấp',
    barClass: 'bg-rose-500',
    dotClass: 'bg-rose-500',
    pillClass: 'border-rose-200/70 bg-rose-50/50 text-rose-800',
  },
  {
    key: 'reduced',
    shortLabel: 'Giảm áp',
    barClass: 'bg-amber-500',
    dotClass: 'bg-amber-500',
    pillClass: 'border-amber-200/70 bg-amber-50/50 text-amber-900',
  },
  {
    key: 'none',
    shortLabel: 'Ổn định',
    barClass: 'bg-emerald-500',
    dotClass: 'bg-emerald-500',
    pillClass: 'border-emerald-200/70 bg-emerald-50/50 text-emerald-800',
  },
  {
    key: 'unknown',
    shortLabel: 'Chưa rõ',
    barClass: 'bg-slate-300',
    dotClass: 'bg-slate-400',
    pillClass: 'border-slate-200/80 bg-slate-50/70 text-slate-600',
  },
]

function SlaRing({ rate }: { rate: number | null }) {
  const pct = rate === null ? 0 : Math.max(0, Math.min(100, rate))
  const radius = 18
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference - (pct / 100) * circumference
  const strokeColor =
    rate === null
      ? '#cbd5e1'
      : pct >= 85
        ? '#10b981'
        : pct >= 60
          ? '#f59e0b'
          : '#f43f5e'

  return (
    <div className="relative flex size-11 shrink-0 items-center justify-center" aria-hidden="true">
      <svg className="size-11 -rotate-90" viewBox="0 0 44 44">
        <circle
          cx="22"
          cy="22"
          r={radius}
          fill="none"
          stroke="#f1f5f9"
          strokeWidth="4"
        />
        <circle
          cx="22"
          cy="22"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className="transition-all duration-500"
        />
      </svg>
      <CheckCircle2
        className={`absolute size-4 ${
          rate === null
            ? 'text-slate-400'
            : pct >= 85
              ? 'text-emerald-600'
              : pct >= 60
                ? 'text-amber-600'
                : 'text-rose-600'
        }`}
      />
    </div>
  )
}

export default function ReportBusiness({
  report,
  className = '',
}: {
  report: ReportSummaryData
  className?: string
}) {
  const metrics = report.business
  const missingImpact = report.serviceImpact.find((item) => item.key === 'unknown')?.value ?? 0
  const interruptedCount = report.serviceImpact.find((item) => item.key === 'interrupted')?.value ?? 0

  const duration =
    metrics.averageResolutionMinutes === null
      ? '—'
      : `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(
          metrics.averageResolutionMinutes / 60,
        )}h`

  const alerts: Array<{
    id: string
    badge: string
    title: string
    tone: 'rose' | 'amber' | 'sky'
    icon: typeof AlertTriangle
  }> = []

  if (metrics.overdueOpen > 0) {
    alerts.push({
      id: 'overdue',
      badge: `${metrics.overdueOpen}`,
      title: 'Sự cố mở quá hạn SLA',
      tone: 'rose',
      icon: AlertTriangle,
    })
  }
  if (metrics.unassignedOpen > 0) {
    alerts.push({
      id: 'unassigned',
      badge: `${metrics.unassignedOpen}`,
      title: 'Chưa giao người phụ trách',
      tone: 'amber',
      icon: UserRoundX,
    })
  }
  if (interruptedCount > 0) {
    alerts.push({
      id: 'interrupted',
      badge: `${interruptedCount}`,
      title: 'Gây gián đoạn cấp nước',
      tone: 'rose',
      icon: Waves,
    })
  }
  if (metrics.resolvedLate > 0) {
    alerts.push({
      id: 'late',
      badge: `${metrics.resolvedLate}`,
      title: 'Hoàn tất trễ hạn',
      tone: 'amber',
      icon: Clock3,
    })
  }
  if (metrics.resolvedMissingTiming > 0 || metrics.openMissingDeadline > 0) {
    alerts.push({
      id: 'timing',
      badge: `${metrics.resolvedMissingTiming + metrics.openMissingDeadline}`,
      title: 'Hồ sơ thiếu mốc giờ / SLA',
      tone: 'sky',
      icon: Flame,
    })
  }

  const totalIncidents = report.summary.incidents
  const totalByType = report.incidentType.reduce((sum, item) => sum + item.value, 0)

  return (
    <div className={`space-y-3 print:hidden ${className}`}>
      {/* Compact SLA Strip */}
      <section
        className="grid grid-cols-2 gap-3 xl:grid-cols-4"
        aria-label="Hiệu quả xử lý sự cố"
      >
        {/* Card 1: SLA Radial Gauge */}
        <article className="group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-gradient-to-br from-white via-white to-emerald-50/40 p-4 shadow-panel transition hover:-translate-y-0.5 hover:shadow-md">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold text-slate-500">Đúng hạn SLA</h3>
              <p className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">
                {metrics.slaOnTimeRate === null ? '—' : `${metrics.slaOnTimeRate.toFixed(1)}%`}
              </p>
              <span className="mt-1 inline-block text-[11px] font-medium text-slate-400">
                {metrics.resolvedOnTime}/{metrics.resolvedSlaEligible} đạt chuẩn
              </span>
            </div>
            <SlaRing rate={metrics.slaOnTimeRate} />
          </div>
        </article>

        {/* Card 2: Average Resolution */}
        <article className="group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-gradient-to-br from-white via-white to-sky-50/40 p-4 shadow-panel transition hover:-translate-y-0.5 hover:shadow-md">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold text-slate-500">Khắc phục TB</h3>
              <p className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">
                {duration}
              </p>
              <span className="mt-1 inline-block text-[11px] font-medium text-slate-400">
                {metrics.resolutionSample} mẫu hợp lệ
              </span>
            </div>
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-sky-100 bg-sky-50/80 text-sky-600">
              <Clock3 className="size-5" aria-hidden="true" />
            </span>
          </div>
        </article>

        {/* Card 3: Overdue Open */}
        <article
          className={`group relative overflow-hidden rounded-2xl border p-4 shadow-panel transition hover:-translate-y-0.5 hover:shadow-md ${
            metrics.overdueOpen > 0
              ? 'border-rose-200/80 bg-gradient-to-br from-white via-white to-rose-50/50'
              : 'border-slate-200/80 bg-white'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold text-slate-500">Mở quá hạn</h3>
              <p
                className={`mt-1 text-2xl font-extrabold tracking-tight ${
                  metrics.overdueOpen > 0 ? 'text-rose-600' : 'text-slate-900'
                }`}
              >
                {metrics.overdueOpen}
              </p>
              <span className="mt-1 inline-block text-[11px] font-medium text-slate-400">
                {metrics.highPriorityOpen > 0 ? `${metrics.highPriorityOpen} mức cao` : 'Trong ngưỡng'}
              </span>
            </div>
            <span
              className={`flex size-11 shrink-0 items-center justify-center rounded-2xl border ${
                metrics.overdueOpen > 0
                  ? 'border-rose-100 bg-rose-50 text-rose-600'
                  : 'border-slate-100 bg-slate-50 text-slate-400'
              }`}
            >
              <AlertTriangle className="size-5" aria-hidden="true" />
            </span>
          </div>
        </article>

        {/* Card 4: Unassigned */}
        <article
          className={`group relative overflow-hidden rounded-2xl border p-4 shadow-panel transition hover:-translate-y-0.5 hover:shadow-md ${
            metrics.unassignedOpen > 0
              ? 'border-amber-200/80 bg-gradient-to-br from-white via-white to-amber-50/50'
              : 'border-slate-200/80 bg-white'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold text-slate-500">Chờ phân công</h3>
              <p
                className={`mt-1 text-2xl font-extrabold tracking-tight ${
                  metrics.unassignedOpen > 0 ? 'text-amber-600' : 'text-slate-900'
                }`}
              >
                {metrics.unassignedOpen}
              </p>
              <span className="mt-1 inline-block text-[11px] font-medium text-slate-400">
                {metrics.resolvedLate > 0 ? `${metrics.resolvedLate} trễ hạn` : 'Đã điều phối'}
              </span>
            </div>
            <span
              className={`flex size-11 shrink-0 items-center justify-center rounded-2xl border ${
                metrics.unassignedOpen > 0
                  ? 'border-amber-100 bg-amber-50 text-amber-600'
                  : 'border-slate-100 bg-slate-50 text-slate-400'
              }`}
            >
              <UserRoundX className="size-5" aria-hidden="true" />
            </span>
          </div>
        </article>
      </section>

      {/* Insights Split: Segmented Impact & Types (Left) + Crisp Alerts (Right) */}
      <section className="grid gap-3 lg:grid-cols-12">
        {/* Impact Stacked Bar + Type Chips */}
        <article className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-panel lg:col-span-7">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-800">Ảnh hưởng cấp nước</h3>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                {totalIncidents} hồ sơ
              </span>
            </div>

            {/* Proportional Multi-Segment Bar */}
            <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100 p-0.5">
              {totalIncidents > 0 ? (
                IMPACT_META.map(({ key, barClass }) => {
                  const count = report.serviceImpact.find((item) => item.key === key)?.value ?? 0
                  if (!count) return null
                  return (
                    <div
                      key={key}
                      className={`h-full first:rounded-l-full last:rounded-r-full transition-all duration-500 ${barClass}`}
                      style={{ width: `${(count / totalIncidents) * 100}%` }}
                    />
                  )
                })
              ) : (
                <div className="h-full w-full rounded-full bg-slate-200/70" />
              )}
            </div>

            {/* 4 Minimal Stat Pills */}
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {IMPACT_META.map(({ key, shortLabel, dotClass, pillClass }) => {
                const count = report.serviceImpact.find((item) => item.key === key)?.value ?? 0
                const pct = totalIncidents ? Math.round((count / totalIncidents) * 100) : 0
                return (
                  <div
                    key={key}
                    className={`rounded-xl border px-2.5 py-2 ${pillClass}`}
                  >
                    <div className="flex items-center gap-1.5 text-[11px] font-medium opacity-85">
                      <span className={`size-2 shrink-0 rounded-full ${dotClass}`} />
                      <span className="truncate">{shortLabel}</span>
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-1">
                      <strong className="text-base font-extrabold">{count}</strong>
                      <span className="text-[10px] font-semibold opacity-70">{pct}%</span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Incident Type Chips */}
          <div className="border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Loại sự cố
              </span>
              {report.incidentType.length > 0 ? (
                report.incidentType.map((item) => {
                  const pct = totalByType ? Math.round((item.value / totalByType) * 100) : 0
                  return (
                    <span
                      key={item.key}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-slate-50/70 px-2.5 py-1 text-xs font-semibold text-slate-700"
                    >
                      {REPORT_INCIDENT_LABELS[item.key] ?? item.key}
                      <span className="rounded-full bg-white px-1.5 py-0.2 text-[11px] font-extrabold text-water-700 shadow-sm">
                        {item.value}
                      </span>
                      <span className="text-[10px] font-medium text-slate-400">{pct}%</span>
                    </span>
                  )
                })
              ) : (
                <span className="text-xs text-slate-400">Chưa phát sinh</span>
              )}
            </div>
          </div>
        </article>

        {/* Crisp Action Watchlist */}
        <article className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-4 shadow-panel lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-800">Điểm nóng cần chú ý</h3>
              <details className="relative">
                <summary
                  title="Quy tắc tính SLA"
                  className="flex cursor-pointer list-none items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-500 hover:border-slate-300 hover:text-slate-700 [&::-webkit-details-marker]:hidden"
                >
                  <HelpCircle className="size-3" />
                  Quy tắc
                </summary>
                <div className="absolute right-0 top-7 z-20 w-64 rounded-xl border border-slate-200 bg-white p-3 text-[11px] leading-relaxed text-slate-600 shadow-xl">
                  <p>• <strong>SLA</strong>: hoàn tất ≤ hạn xử lý.</p>
                  <p className="mt-1">
                    • <strong>Thiếu mốc</strong>: {metrics.resolvedMissingTiming}/{report.summary.resolvedIncidents} hoàn tất · {missingImpact}/{totalIncidents} ảnh hưởng.
                  </p>
                  <p className="mt-1 text-slate-400">Múi giờ chuẩn: UTC+7.</p>
                </div>
              </details>
            </div>

            {alerts.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {alerts.map(({ id, badge, title, tone, icon: Icon }) => {
                  const toneStyle =
                    tone === 'rose'
                      ? 'border-rose-200/70 bg-rose-50/45 text-rose-900'
                      : tone === 'amber'
                        ? 'border-amber-200/70 bg-amber-50/45 text-amber-950'
                        : 'border-sky-200/70 bg-sky-50/45 text-sky-900'
                  const badgeStyle =
                    tone === 'rose'
                      ? 'bg-rose-600 text-white'
                      : tone === 'amber'
                        ? 'bg-amber-500 text-white'
                        : 'bg-sky-600 text-white'

                  return (
                    <li
                      key={id}
                      className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-xs font-medium ${toneStyle}`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <Icon className="size-3.5 shrink-0 opacity-75" aria-hidden="true" />
                        <span className="truncate">{title}</span>
                      </span>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-extrabold ${badgeStyle}`}>
                        {badge}
                      </span>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <div className="mt-3 flex items-center gap-3 rounded-2xl border border-emerald-200/70 bg-gradient-to-r from-emerald-50/70 to-teal-50/40 p-4 text-emerald-900">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white text-emerald-600 shadow-sm">
                  <Sparkles className="size-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-xs font-bold">Vận hành ổn định</p>
                  <p className="text-[11px] text-emerald-700/80">
                    {totalIncidents === 0 ? 'Không có sự cố trong kỳ' : 'Không có hồ sơ quá hạn hoặc tồn đọng'}
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-400">
            <span>Ưu tiên cao đang mở: <strong className="text-slate-700">{metrics.highPriorityOpen}</strong></span>
            <span>Hoàn tất trễ: <strong className="text-slate-700">{metrics.resolvedLate}</strong></span>
          </div>
        </article>
      </section>
    </div>
  )
}
