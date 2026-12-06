import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { FileSpreadsheet, RefreshCw, X } from 'lucide-react'
import type { ExecutiveReportExportOptions } from '../../utils/reportExcelExport'

interface ReportExportModalProps {
  defaultPreparedBy: string
  reportCode: string
  incidentCount: number
  assetCount: number
  periodLabel: string
  exporting: boolean
  error?: string
  onClose: () => void
  onConfirm: (request: ExecutiveReportExportOptions) => Promise<void>
}

export default function ReportExportModal({
  defaultPreparedBy,
  reportCode,
  incidentCount,
  assetCount,
  periodLabel,
  exporting,
  error,
  onClose,
  onConfirm,
}: ReportExportModalProps) {
  const [reportTitle, setReportTitle] = useState(
    'Báo cáo điều hành hạ tầng & xử lý sự cố mạng lưới cấp nước',
  )
  const [organizationName, setOrganizationName] = useState(
    'Phòng Quản lý Vận hành Mạng lưới Cấp nước',
  )
  const [preparedBy, setPreparedBy] = useState(defaultPreparedBy)
  const [approverName, setApproverName] = useState('Ban Giám đốc')
  const [executiveNote, setExecutiveNote] = useState('')

  const titleId = useId()
  const dialogRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialogRef.current?.focus()
    return () => {
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (exporting) return
    await onConfirm({
      reportTitle: reportTitle.trim() || 'Báo cáo tổng hợp vận hành mạng lưới cấp nước',
      organizationName: organizationName.trim() || 'Đơn vị Quản lý Cấp nước',
      preparedBy: preparedBy.trim() || defaultPreparedBy,
      approverName: approverName.trim() || 'Ban Giám đốc',
      executiveNote: executiveNote.trim(),
      reportCode,
    })
  }

  return (
    <div
      className="fixed inset-0 z-[1500] flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !exporting) onClose()
      }}
    >
      <form
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={(event) => void handleSubmit(event)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !exporting) {
            event.preventDefault()
            event.stopPropagation()
            onClose()
          }
        }}
        className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl outline-none"
      >
        {/* Header */}
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-emerald-50/60 via-white to-water-50/40 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-emerald-200/80 bg-emerald-50 text-emerald-600">
              <FileSpreadsheet className="size-4" aria-hidden="true" />
            </span>
            <div>
              <h2 id={titleId} className="text-base font-bold text-slate-900">
                Xuất báo cáo Excel
              </h2>
              <p className="text-[11px] font-medium text-slate-500">
                Kỳ {periodLabel} · {incidentCount.toLocaleString('vi-VN')} sự cố ·{' '}
                {assetCount.toLocaleString('vi-VN')} tài sản
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            aria-label="Đóng hộp thoại xuất báo cáo"
            className="ghost-btn !h-8 !w-8 !rounded-xl !border-transparent !p-0 text-slate-400 hover:!border-slate-200 hover:!bg-slate-100 hover:!text-slate-800"
          >
            <X className="size-4" />
          </button>
        </header>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          <p className="text-sm text-slate-600">
            Tệp Excel gồm tổng hợp vận hành, sổ sự cố và hiện trạng tài sản.
          </p>
          <details className="rounded-xl border border-slate-200 bg-slate-50/50">
            <summary className="cursor-pointer px-3.5 py-2.5 text-xs font-semibold text-slate-700">
              Thông tin trình ký
            </summary>
            <fieldset disabled={exporting} className="grid min-w-0 gap-3 border-t border-slate-200 p-3.5 sm:grid-cols-2">
              <label className="sm:col-span-2">
                <span className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Tiêu đề báo cáo trên biểu mẫu
                </span>
                <input
                  type="text"
                  maxLength={140}
                  value={reportTitle}
                  onChange={(event) => setReportTitle(event.target.value)}
                  className="field-input !h-8 !rounded-lg !bg-white !px-2.5 !text-xs font-medium"
                />
              </label>

              <label>
                <span className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Đơn vị / Phòng ban lập
                </span>
                <input
                  type="text"
                  maxLength={100}
                  value={organizationName}
                  onChange={(event) => setOrganizationName(event.target.value)}
                  className="field-input !h-8 !rounded-lg !bg-white !px-2.5 !text-xs"
                />
              </label>

              <label>
                <span className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Người phê duyệt / Nhận báo cáo
                </span>
                <input
                  type="text"
                  maxLength={80}
                  value={approverName}
                  placeholder="VD: Giám đốc Công ty..."
                  onChange={(event) => setApproverName(event.target.value)}
                  className="field-input !h-8 !rounded-lg !bg-white !px-2.5 !text-xs"
                />
              </label>

              <label>
                <span className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Người lập biểu
                </span>
                <input
                  type="text"
                  maxLength={80}
                  value={preparedBy}
                  onChange={(event) => setPreparedBy(event.target.value)}
                  className="field-input !h-8 !rounded-lg !bg-white !px-2.5 !text-xs"
                />
              </label>

              <label>
                <span className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Ghi chú trình ký (tuỳ chọn)
                </span>
                <input
                  type="text"
                  maxLength={240}
                  value={executiveNote}
                  placeholder="VD: Báo cáo phục vụ họp giao ban tuần..."
                  onChange={(event) => setExecutiveNote(event.target.value)}
                  className="field-input !h-8 !rounded-lg !bg-white !px-2.5 !text-xs"
                />
              </label>
            </fieldset>
          </details>
          {error && (
            <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
              {error}
            </p>
          )}
        </div>

        {/* Footer */}
        <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={exporting}
              onClick={onClose}
              className="ghost-btn !h-9 !rounded-xl !bg-white !px-3.5 !text-xs"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={exporting}
              className="inline-flex h-9 items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 text-xs font-bold text-white shadow-sm transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:opacity-55"
            >
              {exporting ? (
                <RefreshCw className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FileSpreadsheet className="size-3.5" aria-hidden="true" />
              )}
              <span>{exporting ? 'Đang tổng hợp…' : 'Xuất Excel (.xlsx)'}</span>
            </button>
          </div>
        </footer>
      </form>
    </div>
  )
}
