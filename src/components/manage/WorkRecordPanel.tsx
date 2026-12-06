import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  MapPinned,
  MessageSquareText,
  RefreshCw,
  UserRoundCheck,
  X,
} from 'lucide-react'
import type {
  AnyMapFeature,
  AssetFeature,
  IncidentAssignee,
  IncidentFeature,
  IncidentWorkflowStatus,
} from '../../types/gis'
import { isLocalDraft } from '../../services/localDraftStore'
import { formatAssetType } from '../../utils/asset'
import { formatIncidentType, getIncidentSeverityMeta, getIncidentStatusMeta } from '../../utils/status'
import { CustomSelect } from '../ui/CustomSelect'
import { assetChecklist } from './assetQuality'

export interface WorkRecordActions {
  onTransitionIncident?: (id: string, status: IncidentWorkflowStatus, note: string) => Promise<IncidentFeature | null>
  onAssignIncident?: (id: string, assigneeId: string, note: string) => Promise<IncidentFeature | null>
  onLoadIncidentAssignees?: () => Promise<IncidentAssignee[]>
  onAddIncidentComment?: (id: string, content: string) => Promise<unknown>
  canAssignIncident?: boolean
  onEditAsset?: (asset: AssetFeature) => void
  onReportAsset?: (asset: AssetFeature) => void
}

interface Props extends WorkRecordActions {
  feature: AnyMapFeature
  isSynchronized: boolean
  onOpenFeature: (feature: AnyMapFeature) => void
  onUpdated: (incident: IncidentFeature) => void
  onClose: () => void
  onReloadFeature?: () => Promise<void>
}

function dateTime(value?: string): string {
  if (!value) return 'Chưa ghi nhận'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Chưa ghi nhận' : date.toLocaleString('vi-VN')
}

const IMPACT_LABELS = {
  none: 'Chưa ảnh hưởng cấp nước',
  reduced: 'Giảm áp / giảm lưu lượng',
  interrupted: 'Gián đoạn cấp nước',
  unknown: 'Chưa xác định',
}
const CHANNEL_LABELS = {
  site_inspection: 'Kiểm tra hiện trường',
  phone: 'Điện thoại phản ánh',
  field_report: 'Nhân viên báo về',
}

const WORKFLOW_STEPS: Array<{ status: IncidentWorkflowStatus; label: string }> = [
  { status: 'new', label: '1. Tiếp nhận' },
  { status: 'in_progress', label: '2. Đang xử lý' },
  { status: 'resolved', label: '3. Hoàn tất' },
]

const QUICK_RESOLUTION_NOTES = [
  'Đã khóa van cô lập, hàn khắc phục điểm rò rỉ và khôi phục áp lực ổn định.',
  'Đã kiểm tra hiện trường, xả khí và điều tiết van phân khu; lưu lượng bình thường.',
  'Đã thay thế phụ kiện hư hỏng trên tuyến nhánh và nghiệm thu vận hành.',
]

export function WorkRecordPanel({
  feature,
  isSynchronized,
  onOpenFeature,
  onUpdated,
  onClose,
  onReloadFeature,
  onTransitionIncident,
  onAssignIncident,
  onLoadIncidentAssignees,
  onAddIncidentComment,
  canAssignIncident,
  onEditAsset,
  onReportAsset,
}: Props) {
  const incident = feature.properties.type === 'incident' ? (feature as IncidentFeature) : null
  const asset = !incident ? (feature as AssetFeature) : null

  const [assignees, setAssignees] = useState<IncidentAssignee[]>([])
  const [assigneeDraft, setAssigneeDraft] = useState<string | null>(null)
  const assignee = assigneeDraft ?? incident?.properties.assignedUserId ?? ''
  const [assigneeLoading, setAssigneeLoading] = useState(false)
  const [assigneeError, setAssigneeError] = useState('')
  const [assigneeRefresh, setAssigneeRefresh] = useState(0)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const canLoadAssignees = Boolean(incident && isSynchronized && !isLocalDraft(feature) && canAssignIncident)

  useEffect(() => {
    if (!canLoadAssignees || !onLoadIncidentAssignees) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      setAssigneeLoading(true)
      setAssigneeError('')
      onLoadIncidentAssignees()
        .then((items) => {
          if (!cancelled) setAssignees(items)
        })
        .catch((reason: unknown) => {
          if (!cancelled) {
            setAssigneeError(reason instanceof Error ? reason.message : 'Không tải được danh sách người xử lý')
          }
        })
        .finally(() => {
          if (!cancelled) setAssigneeLoading(false)
        })
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [canLoadAssignees, onLoadIncidentAssignees, assigneeRefresh])

  async function run(
    action: string,
    callback: () => Promise<unknown>,
    message: string,
    clearNoteAfter = true,
  ) {
    if (busy) return
    setBusy(action)
    setError('')
    setSuccess('')
    try {
      await callback()
      if (clearNoteAfter) setNote('')
      setSuccess(message)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không thể lưu thay đổi. Vui lòng thử lại.')
    } finally {
      setBusy('')
    }
  }

  async function transition(status: IncidentWorkflowStatus) {
    if (!incident || !onTransitionIncident) return
    const updated = await onTransitionIncident(incident.properties.id, status, note.trim())
    if (!updated) throw new Error('Thay đổi chưa được lưu. Vui lòng tải lại và thử lại.')
    onUpdated(updated)
  }

  const hasAssignedPerson = Boolean(
    incident?.properties.assignedUserId || incident?.properties.assignedTo?.trim(),
  )
  const needsServerAssignee = Boolean(incident && isSynchronized && !isLocalDraft(feature) && !hasAssignedPerson)
  const canAssignAndStartInOneStep = Boolean(
    needsServerAssignee && assignee.trim() && onAssignIncident && onTransitionIncident,
  )
  const currentStepIndex = incident
    ? WORKFLOW_STEPS.findIndex((step) => step.status === incident.properties.status)
    : -1

  return (
    <aside className="panel flex min-h-0 flex-col overflow-hidden xl:w-[410px] xl:shrink-0" aria-label="Hồ sơ công việc">
      <header className="flex items-start justify-between gap-3 border-b border-slate-200/80 bg-gradient-to-r from-water-50/70 via-white to-slate-50 p-4">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wide text-water-700">
            {incident ? 'Hồ sơ xử lý sự cố' : 'Hồ sơ tài sản'}
          </p>
          <h2 className="mt-1 break-words text-base font-bold text-slate-900">
            {incident?.properties.incidentCode ??
              feature.properties.assetCode ??
              formatAssetType((feature as AssetFeature).properties.type)}
          </h2>
          <p className="mt-0.5 break-words text-sm text-slate-600">{feature.properties.name}</p>
        </div>
        <button
          type="button"
          className="ghost-btn shrink-0 !p-2"
          aria-label="Đóng hồ sơ công việc"
          onClick={onClose}
        >
          <X className="size-4" />
        </button>
      </header>

      <div className="min-h-0 space-y-4 overflow-auto p-4">
        {isLocalDraft(feature) && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            Hồ sơ lưu trên thiết bị. Thao tác được lưu tại đây, chưa gửi lên máy chủ.
          </p>
        )}

        <div className="flex gap-2">
          <button type="button" onClick={() => onOpenFeature(feature)} className="ghost-btn flex-1 text-xs font-semibold">
            <MapPinned className="mr-1.5 size-4 text-water-700" />
            Định vị trên bản đồ
          </button>
          {isSynchronized && !isLocalDraft(feature) && onReloadFeature && (
            <button
              type="button"
              className="ghost-btn shrink-0 px-3 text-xs font-semibold"
              disabled={Boolean(busy)}
              onClick={() =>
                void run(
                  'reload',
                  onReloadFeature,
                  'Đã tải phiên bản mới nhất. Nội dung ghi chú đang soạn được giữ lại.',
                  false,
                )
              }
              title="Làm mới dữ liệu từ máy chủ"
            >
              <RefreshCw className={`mr-1.5 size-3.5 ${busy === 'reload' ? 'animate-spin' : ''}`} />
              Tải lại
            </button>
          )}
        </div>

        {incident ? (
          <>
            {/* 3-Step Visual Stepper */}
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-200/90 bg-slate-50 p-1.5">
              {WORKFLOW_STEPS.map((step, index) => {
                const isCurrent = step.status === incident.properties.status
                const isDone = index < currentStepIndex
                const pillClass = isCurrent
                  ? step.status === 'resolved'
                    ? 'border-emerald-300 bg-emerald-600 text-white shadow-sm'
                    : step.status === 'in_progress'
                      ? 'border-amber-300 bg-amber-500 text-white shadow-sm'
                      : 'border-rose-300 bg-rose-600 text-white shadow-sm'
                  : isDone
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-transparent bg-transparent text-slate-400'
                return (
                  <div
                    key={step.status}
                    className={`flex items-center justify-center rounded-lg border px-1.5 py-1.5 text-[11px] font-bold transition ${pillClass}`}
                  >
                    {step.label}
                  </div>
                )
              })}
            </div>

            <div className="flex flex-wrap gap-2">
              <span className={`status-chip ${getIncidentStatusMeta(incident.properties.status).className}`}>
                {getIncidentStatusMeta(incident.properties.status).label}
              </span>
              <span className={`status-chip ${getIncidentSeverityMeta(incident.properties.severity).className}`}>
                Mức {getIncidentSeverityMeta(incident.properties.severity).label}
              </span>
            </div>

            <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 p-3 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Loại sự cố</dt>
                <dd className="mt-0.5 font-semibold text-slate-800">
                  {formatIncidentType(incident.properties.incidentType)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Người phụ trách</dt>
                <dd className="mt-0.5 font-semibold text-slate-800">
                  {incident.properties.assignedTo || 'Chưa phân công'}
                </dd>
              </div>
              <div className="col-span-2 rounded-lg border border-slate-200/80 bg-white p-2.5">
                <dt className="text-xs text-slate-500">Hạn xử lý (SLA)</dt>
                <dd
                  className={`mt-0.5 font-bold ${
                    incident.properties.overdue && incident.properties.status !== 'resolved'
                      ? 'text-rose-700'
                      : 'text-slate-800'
                  }`}
                >
                  {dateTime(incident.properties.dueAt)}
                  {incident.properties.overdue && incident.properties.status !== 'resolved' && ' · Quá hạn'}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-xs text-slate-500">Vị trí hiện trường</dt>
                <dd className="mt-0.5 text-slate-700">
                  {incident.properties.address ||
                    incident.properties.origin?.featureName ||
                    'Theo tọa độ đã ghi nhận'}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-xs text-slate-500">Hiện trạng</dt>
                <dd className="mt-0.5 whitespace-pre-wrap text-slate-700">{incident.properties.description}</dd>
              </div>
            </dl>

            {incident.properties.intake && (
              <div className="space-y-1.5 rounded-xl border border-slate-200 p-3 text-xs">
                <h3 className="font-bold uppercase tracking-wide text-slate-600">Thông tin tiếp nhận</h3>
                <p className="text-slate-600">
                  {CHANNEL_LABELS[incident.properties.intake.detectionChannel]} ·{' '}
                  {dateTime(incident.properties.intake.detectedAt)}
                </p>
                <p className="font-semibold text-slate-800">
                  {IMPACT_LABELS[incident.properties.intake.serviceImpact]}
                </p>
                {incident.properties.intake.initialResponse && (
                  <p className="whitespace-pre-wrap text-slate-600">
                    Xử lý ban đầu: {incident.properties.intake.initialResponse}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-3 rounded-xl border border-water-200/80 bg-water-50/25 p-3.5">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <ClipboardList className="size-4 text-water-700" />
                Điều phối &amp; Cập nhật tiến độ
              </h3>

              {canAssignIncident && incident.properties.status !== 'resolved' && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700" htmlFor="work-assignee">
                    Người phụ trách xử lý
                  </label>
                  {canLoadAssignees ? (
                    <>
                      <div className="flex gap-2">
                        <CustomSelect
                          id="work-assignee"
                          size="sm"
                          value={assignee}
                          placeholder={assigneeLoading ? 'Đang tải danh bạ...' : 'Chọn nhân sự phụ trách...'}
                          options={assignees.map((item) => ({
                            value: item.id,
                            label: item.displayName,
                            sublabel:
                              item.role === 'technician'
                                ? 'Kỹ thuật viên'
                                : item.role === 'manager'
                                  ? 'Quản lý'
                                  : 'Quản trị',
                          }))}
                          onChange={(value) => setAssigneeDraft(value)}
                          disabled={assigneeLoading || Boolean(busy)}
                          className="flex-1"
                        />
                        <button
                          type="button"
                          className="ghost-btn shrink-0 !bg-white px-3 text-xs font-semibold"
                          disabled={
                            !assignee ||
                            assignee === incident.properties.assignedUserId ||
                            Boolean(busy) ||
                            !onAssignIncident
                          }
                          onClick={() =>
                            void run(
                              'assign',
                              async () => {
                                const updated = await onAssignIncident?.(
                                  incident.properties.id,
                                  assignee,
                                  note.trim(),
                                )
                                if (!updated) throw new Error('Phân công chưa được lưu')
                                onUpdated(updated)
                              },
                              'Đã lưu phân công người xử lý.',
                              false,
                            )
                          }
                        >
                          <UserRoundCheck className="mr-1.5 size-3.5" />
                          Phân công
                        </button>
                      </div>
                      {assigneeError && (
                        <p role="alert" className="text-xs text-rose-700">
                          {assigneeError}{' '}
                          <button
                            type="button"
                            onClick={() => setAssigneeRefresh((value) => value + 1)}
                            className="font-semibold underline"
                          >
                            Thử lại
                          </button>
                        </p>
                      )}
                      {!assigneeLoading && !assigneeError && assignees.length === 0 && (
                        <p className="text-xs text-slate-500">Chưa có nhân sự hoạt động trong danh bạ máy chủ.</p>
                      )}
                    </>
                  ) : (
                    <p className="rounded-lg bg-white p-2.5 text-xs text-slate-500">
                      Phân công nhân sự áp dụng khi hồ sơ được đồng bộ trên máy chủ.
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  className={`block text-xs font-semibold ${
                    incident.properties.status === 'in_progress' ? 'text-rose-700' : 'text-slate-700'
                  }`}
                  htmlFor="work-note"
                >
                  {incident.properties.status === 'in_progress'
                    ? 'Kết quả khắc phục / Nhật ký hiện trường *'
                    : 'Ghi chú điều phối / Nhật ký xử lý'}
                </label>
                <textarea
                  id="work-note"
                  className="field-input min-h-20 resize-y !bg-white text-xs"
                  maxLength={2000}
                  placeholder={
                    incident.properties.status === 'resolved'
                      ? 'Nhập lý do nếu cần mở lại sự cố...'
                      : 'Mô tả biện pháp kiểm tra, xử lý tại hiện trường...'
                  }
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  disabled={Boolean(busy)}
                />
                {incident.properties.status !== 'resolved' && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="text-[11px] font-medium text-slate-500">Mẫu biên bản:</span>
                    {QUICK_RESOLUTION_NOTES.map((sample, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setNote(sample)}
                        title={sample}
                        className="max-w-full truncate rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-water-300 hover:bg-water-50 hover:text-water-800"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-1">
                {incident.properties.status === 'new' && onTransitionIncident && (
                  <button
                    type="button"
                    className="primary-btn w-full justify-center font-bold"
                    disabled={Boolean(busy) || (needsServerAssignee && !canAssignAndStartInOneStep)}
                    onClick={() =>
                      void run(
                        'start',
                        async () => {
                          if (canAssignAndStartInOneStep && onAssignIncident) {
                            const assigned = await onAssignIncident(
                              incident.properties.id,
                              assignee.trim(),
                              note.trim(),
                            )
                            if (assigned) onUpdated(assigned)
                          }
                          await transition('in_progress')
                        },
                        canAssignAndStartInOneStep
                          ? 'Đã phân công nhân sự và chuyển sang Đang xử lý.'
                          : 'Đã chuyển sang trạng thái Đang xử lý.',
                      )
                    }
                  >
                    <RefreshCw className={`mr-2 size-4 ${busy === 'start' ? 'animate-spin' : ''}`} />
                    {canAssignAndStartInOneStep ? 'Phân công & Bắt đầu xử lý' : 'Bắt đầu xử lý'}
                  </button>
                )}

                {incident.properties.status === 'new' && needsServerAssignee && !assignee.trim() && (
                  <p className="text-xs font-medium text-amber-800">
                    Chọn người phụ trách ở mục trên để bắt đầu xử lý sự cố.
                  </p>
                )}

                {incident.properties.status === 'in_progress' && onTransitionIncident && (
                  <>
                    <button
                      type="button"
                      className="inline-flex min-h-10 w-full items-center justify-center rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={Boolean(busy) || !note.trim()}
                      onClick={() =>
                        void run('resolve', () => transition('resolved'), 'Đã đóng sự cố và lưu kết quả khắc phục.')
                      }
                    >
                      <CheckCircle2 className="mr-2 size-4" />
                      Hoàn tất xử lý
                    </button>
                    {!note.trim() && (
                      <p className="text-xs text-slate-500">
                        Chọn mẫu biên bản hoặc nhập kết quả khắc phục để hoàn tất.
                      </p>
                    )}
                  </>
                )}

                {onAddIncidentComment && incident.properties.status !== 'resolved' && (
                  <button
                    type="button"
                    className="ghost-btn w-full !bg-white text-xs font-semibold"
                    disabled={!note.trim() || Boolean(busy)}
                    onClick={() =>
                      void run(
                        'comment',
                        () => onAddIncidentComment(incident.properties.id, note.trim()),
                        'Đã ghi thêm nhật ký vào lịch sử hồ sơ.',
                        incident.properties.status !== 'in_progress',
                      )
                    }
                  >
                    <MessageSquareText className="mr-1.5 size-3.5" />
                    Chỉ lưu nhật ký trung gian
                  </button>
                )}

                {incident.properties.status === 'resolved' && onTransitionIncident && (
                  <button
                    type="button"
                    className="ghost-btn w-full !bg-white text-xs font-semibold"
                    disabled={Boolean(busy) || !note.trim()}
                    onClick={() => void run('reopen', () => transition('in_progress'), 'Đã mở lại sự cố.')}
                  >
                    <AlertTriangle className="mr-2 size-4 text-amber-600" />
                    Mở lại sự cố (cần ghi lý do)
                  </button>
                )}
              </div>
            </div>
          </>
        ) : (
          <>
            {asset && (
              <div className="rounded-xl border border-slate-200 p-3">
                <h3 className="text-sm font-bold text-slate-800">Rà soát thông tin hồ sơ</h3>
                <ul className="mt-3 space-y-2">
                  {assetChecklist(asset).map((check) => (
                    <li key={check.label} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-600">{check.label}</span>
                      <span className={`font-semibold ${check.present ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {check.present ? 'Đã có' : 'Cần bổ sung'}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-[11px] leading-5 text-slate-500">
                  Bổ sung thông số → kiểm tra hiện trường → cập nhật trạng thái trong hồ sơ.
                </p>
              </div>
            )}
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Loại tài sản</dt>
                <dd className="mt-1 font-semibold text-slate-800">
                  {formatAssetType((feature as AssetFeature).properties.type)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Địa chỉ</dt>
                <dd className="mt-1 text-slate-700">{feature.properties.address || 'Cần bổ sung vị trí mô tả'}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Mô tả hồ sơ</dt>
                <dd className="mt-1 whitespace-pre-wrap text-slate-700">
                  {feature.properties.description || 'Chưa có mô tả'}
                </dd>
              </div>
              {[
                ['Đường kính', asset?.properties.diameter],
                ['Vật liệu', asset?.properties.material],
                ['Chiều dài', asset?.properties.length],
                ['Công suất', asset?.properties.capacity],
                ['Diện tích', asset?.properties.area],
                ['Dung tích', asset?.properties.volume],
              ]
                .filter(([, value]) => value)
                .map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs text-slate-500">{label}</dt>
                    <dd className="mt-1 font-semibold text-slate-700">{value}</dd>
                  </div>
                ))}
            </dl>
            <div className="space-y-2 border-t border-slate-100 pt-4">
              {onEditAsset && (
                <button
                  type="button"
                  className="primary-btn w-full justify-center"
                  onClick={() => onEditAsset(feature as AssetFeature)}
                >
                  Cập nhật hồ sơ tài sản
                </button>
              )}
              {onReportAsset && (
                <button
                  type="button"
                  className="ghost-btn w-full justify-center"
                  onClick={() => onReportAsset(feature as AssetFeature)}
                >
                  <AlertTriangle className="mr-2 size-4 text-rose-600" />
                  Ghi nhận sự cố tài sản này
                </button>
              )}
            </div>
          </>
        )}

        {busy && (
          <p role="status" className="text-xs font-medium text-water-700">
            Đang đồng bộ cập nhật...
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            {error}
            {isSynchronized &&
              !isLocalDraft(feature) &&
              ' · Nếu hồ sơ vừa được cập nhật từ phiên khác, hãy bấm Tải lại rồi thực hiện lại.'}
          </p>
        )}
        {success && (
          <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
            {success}
          </p>
        )}
      </div>
    </aside>
  )
}
