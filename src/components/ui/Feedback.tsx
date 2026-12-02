import { AlertCircle, ArrowRight, BellRing, CheckCircle2, Info, X } from 'lucide-react'

export type ToastTone = 'success' | 'error' | 'info'

interface LoadingPanelProps {
  label?: string
  className?: string
}

interface ToastProps {
  title: string
  message?: string
  tone?: ToastTone
  actionLabel?: string
  onAction?: () => void
  onClose: () => void
  queuedCount?: number
  onHoverChange?: (hovered: boolean) => void
}

interface RegionErrorProps {
  title?: string
  message: string
  onRetry?: () => void
  className?: string
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-lg bg-slate-100 ${className}`} aria-hidden="true" />
}

const TOAST_TONES = {
  success: {
    icon: CheckCircle2,
    border: 'border-emerald-200 border-l-emerald-600',
    iconBg: 'bg-emerald-50 text-emerald-600',
    actionText: 'text-emerald-700 hover:text-emerald-900',
  },
  error: {
    icon: BellRing,
    border: 'border-rose-200 border-l-rose-600',
    iconBg: 'bg-rose-50 text-rose-600',
    actionText: 'text-rose-700 hover:text-rose-900',
  },
  info: {
    icon: Info,
    border: 'border-sky-200 border-l-sky-600',
    iconBg: 'bg-sky-50 text-sky-600',
    actionText: 'text-water-700 hover:text-water-900',
  },
} as const

export function LoadingPanel({ label = 'Đang tải dữ liệu...', className = '' }: LoadingPanelProps) {
  return (
    <div
      className={`panel flex min-h-[320px] flex-col justify-center overflow-hidden p-6 ${className}`}
      role="status"
      aria-live="polite"
    >
      <span className="sr-only">{label}</span>
      <div className="mx-auto w-full max-w-md animate-pulse space-y-4" aria-hidden="true">
        <Skeleton className="mx-auto h-4 w-36 !bg-water-100" />
        <Skeleton className="h-12 rounded-xl" />
        <div className="grid grid-cols-3 gap-3">
          <Skeleton className="h-20 rounded-xl" />
          <Skeleton className="h-20 rounded-xl" />
          <Skeleton className="h-20 rounded-xl" />
        </div>
        <Skeleton className="h-32 rounded-xl" />
      </div>
      <p className="mt-5 text-center text-sm font-semibold text-slate-500">{label}</p>
    </div>
  )
}

export function RegionError({
  title = 'Không thể tải khu vực này',
  message,
  onRetry,
  className = '',
}: RegionErrorProps) {
  return (
    <section
      className={`panel flex min-h-[240px] flex-col items-center justify-center p-6 text-center ${className}`}
      role="alert"
    >
      <span className="mb-3 inline-flex rounded-full bg-rose-50 p-3 text-rose-600">
        <AlertCircle className="size-6" />
      </span>
      <h2 className="font-bold text-slate-800">{title}</h2>
      <p className="mt-1 max-w-md text-sm leading-relaxed text-slate-500">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="primary-btn mt-4">
          Thử lại
        </button>
      )}
    </section>
  )
}

export function Toast({
  title,
  message,
  tone = 'success',
  actionLabel,
  onAction,
  onClose,
  queuedCount = 0,
  onHoverChange,
}: ToastProps) {
  const meta = TOAST_TONES[tone]
  const Icon = meta.icon
  const clickable = Boolean(onAction)

  return (
    <div
      onMouseEnter={() => onHoverChange?.(true)}
      onMouseLeave={() => onHoverChange?.(false)}
      className={`toast-slide-in-right fixed right-3 top-[86px] z-[1600] flex w-[calc(100%-1.5rem)] max-w-sm items-start gap-3 rounded-xl border border-l-4 bg-white/95 p-3.5 shadow-xl backdrop-blur-md transition sm:right-5 sm:top-[90px] ${meta.border} ${
        clickable ? 'hover:bg-white' : ''
      }`}
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
    >
      <span className={`mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg ${meta.iconBg}`}>
        <Icon className="size-4" />
      </span>
      <div
        className={`min-w-0 flex-1 ${clickable ? 'cursor-pointer' : ''}`}
        onClick={clickable ? onAction : undefined}
      >
        <div className="flex items-center gap-2">
          <p className="text-sm font-bold text-slate-800">{title}</p>
          {queuedCount > 0 && (
            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
              +{queuedCount}
            </span>
          )}
        </div>
        {message && <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-slate-600">{message}</p>}
        {actionLabel && onAction && (
          <button
            type="button"
            className={`mt-2 inline-flex items-center gap-1 text-xs font-bold ${meta.actionText}`}
            onClick={(event) => {
              event.stopPropagation()
              onAction()
            }}
          >
            {actionLabel}
            <ArrowRight className="size-3.5" />
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={onClose}
        className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
        aria-label="Đóng thông báo"
      >
        <X className="size-4" />
      </button>
    </div>
  )
}
