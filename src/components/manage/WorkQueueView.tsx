import {
  AlarmClock,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock3,
  Flame,
  Inbox,
  MapPin,
  RefreshCw,
  Search,
  UserRound,
  UserRoundPlus,
  Wrench,
  X,
} from 'lucide-react'
import type { AnyMapFeature, IncidentFeature } from '../../types/gis'
import type { IncidentWorkQueue, OperationsSummary } from '../../types/operations'
import { formatIncidentType, getIncidentSeverityMeta, getIncidentStatusMeta } from '../../utils/status'
import { isLocalDraft } from '../../services/localDraftStore'
import { matchesWorkQueue, WORK_QUEUES } from './workQueues'

export type QueueSummary = Pick<
  OperationsSummary,
  'assets' | 'incidents' | 'openIncidents' | 'unassignedIncidents' | 'overdueIncidents' | 'highPriorityIncidents' | 'inProgressIncidents'
>

interface WorkQueueViewProps {
  queue: IncidentWorkQueue
  onQueueChange: (queue: IncidentWorkQueue) => void
  summary: QueueSummary | null
  isSynchronized: boolean
  query: string
  onQueryChange: (query: string) => void
  features: AnyMapFeature[]
  drafts: AnyMapFeature[]
  loading: boolean
  error: string
  total: number | null
  page: number
  pageCount: number
  pageSize: number
  onPageChange: (page: number) => void
  onRefresh: () => void
  selectedId?: string
  onSelect: (feature: IncidentFeature) => void
}

const QUEUE_ICONS = {
  unassigned: UserRoundPlus,
  overdue: AlarmClock,
  high_priority: Flame,
  in_progress: Wrench,
}

function deadlineLabel(value?: string) {
  if (!value) return 'Chưa có hạn'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Chưa có hạn'
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export function IncidentQueueRow({
  feature,
  selected,
  onSelect,
}: {
  feature: IncidentFeature
  selected: boolean
  onSelect: () => void
}) {
  const p = feature.properties
  const overdue = matchesWorkQueue(feature, 'overdue')
  const priority = getIncidentSeverityMeta(p.severity)
  const statusMeta = getIncidentStatusMeta(p.status)
  const assigned = p.assignedTo?.trim()
  const incidentTypeLabel = formatIncidentType(p.incidentType)

  return (
    <li>
      <button
        type="button"
        className={`wq-row wq-row-severity-${p.severity}${overdue ? ' is-overdue-row' : ''}${selected ? ' is-selected' : ''}`}
        aria-label={`Mở hồ sơ ${p.incidentCode}: ${p.name}`}
        aria-pressed={selected}
        onClick={onSelect}
      >
        <span className="wq-row-identity">
          <span className={`wq-incident-icon wq-severity-${p.severity}`} aria-hidden="true">
            {p.incidentType === 'need_inspection' ? <Search size={18} /> : <AlertTriangle size={18} />}
          </span>
          <span className="wq-identity-copy">
            <span className="wq-record-meta">
              <span className="wq-record-code">{p.incidentCode}</span>
              <span className="wq-type-pill">{incidentTypeLabel}</span>
              {isLocalDraft(feature) && <span className="wq-draft-tag">Chưa đồng bộ</span>}
            </span>
            <strong title={p.name}>{p.name}</strong>
            <span className="wq-location">
              <MapPin size={13} aria-hidden="true" />
              <span title={p.address}>{p.address || 'Chưa cập nhật địa chỉ'}</span>
            </span>
          </span>
        </span>

        <span className="wq-cell-status">
          <span className={`wq-status-pill wq-status-${p.status}`}>
            {statusMeta.label}
          </span>
        </span>

        <span className="wq-cell-priority">
          <span className={`wq-priority wq-severity-${p.severity}`}>
            <span aria-hidden="true" />
            {priority.label}
          </span>
        </span>

        <span className={`wq-row-deadline${overdue ? ' is-overdue' : ''}`}>
          <span className="wq-deadline-time">
            <Clock3 size={14} aria-hidden="true" />
            <time dateTime={p.dueAt && !Number.isNaN(Date.parse(p.dueAt)) ? p.dueAt : undefined}>
              {deadlineLabel(p.dueAt)}
            </time>
          </span>
          {overdue ? (
            <span className="wq-overdue-badge">Quá hạn xử lý</span>
          ) : p.dueAt ? (
            <span className="wq-ontime-badge">Trong hạn</span>
          ) : null}
        </span>

        <span className="wq-row-assignee">
          <span className={`wq-avatar${assigned ? ' is-assigned' : ''}`} aria-hidden="true">
            {assigned
              ? assigned.split(/\s+/).map((part) => part[0]).slice(-2).join('').toLocaleUpperCase('vi')
              : <UserRound size={14} />}
          </span>
          <span className={assigned ? 'wq-assignee-name' : 'wq-unassigned-label'} title={assigned || 'Chưa phân công'}>
            {assigned || 'Chưa phân công'}
          </span>
        </span>

        <span className="wq-row-cta" aria-hidden="true">
          <span>Chi tiết</span>
          <ArrowRight size={14} />
        </span>
      </button>
    </li>
  )
}

export function WorkQueueView({
  queue,
  onQueueChange,
  summary,
  isSynchronized,
  query,
  onQueryChange,
  features,
  drafts,
  loading,
  error,
  total,
  page,
  pageCount,
  pageSize,
  onPageChange,
  onRefresh,
  selectedId,
  onSelect,
}: WorkQueueViewProps) {
  const activeQueue = WORK_QUEUES.find((item) => item.key === queue)!
  const rows = features.filter((feature): feature is IncidentFeature => feature.properties.type === 'incident')
  const draftRows = drafts.filter((feature): feature is IncidentFeature => feature.properties.type === 'incident')
  const hasSearch = query.trim().length > 0

  const suggestedQueues = WORK_QUEUES.filter(
    (item) => item.key !== queue && (summary?.[item.countKey] ?? 0) > 0,
  )

  const renderRow = (feature: IncidentFeature) => (
    <IncidentQueueRow
      key={feature.properties.id}
      feature={feature}
      selected={selectedId === feature.properties.id}
      onSelect={() => onSelect(feature)}
    />
  )

  return (
    <>
      <div className="wq-cards" role="group" aria-label="Nhóm công việc">
        {WORK_QUEUES.map((item) => {
          const Icon = QUEUE_ICONS[item.key]
          const count = summary?.[item.countKey]
          const isActive = queue === item.key
          return (
            <button
              key={item.key}
              type="button"
              className={`wq-card${isActive ? ' is-active' : ''}`}
              data-queue={item.key}
              aria-pressed={isActive}
              aria-label={`${item.label}: ${count?.toLocaleString('vi-VN') ?? 'đang tải'} hồ sơ`}
              title={item.hint}
              onClick={() => onQueueChange(item.key)}
            >
              <span className="wq-card-top">
                <span className="wq-card-icon">
                  <Icon size={20} strokeWidth={2} aria-hidden="true" />
                </span>
                {isActive ? (
                  <span className="wq-card-active-pill">
                    <CheckCircle2 size={13} aria-hidden="true" />
                    Đang xem
                  </span>
                ) : (
                  <ArrowRight size={16} className="wq-card-arrow" aria-hidden="true" />
                )}
              </span>
              <span className="wq-card-bottom">
                <span className="wq-card-copy">
                  <span className="wq-card-label">{item.label}</span>
                  <span className="wq-card-hint">{item.hint}</span>
                </span>
                <strong>{count?.toLocaleString('vi-VN') ?? '—'}</strong>
              </span>
            </button>
          )
        })}
      </div>

      <section className="wq-list" aria-label="Danh sách hồ sơ công việc">
        <div className="wq-list-toolbar">
          <div className="wq-list-title">
            <h2>{activeQueue.label}</h2>
            <span className="wq-list-count">{total?.toLocaleString('vi-VN') ?? '—'} hồ sơ</span>
            <span className="wq-list-hint">{activeQueue.hint}</span>
          </div>
          <div className="wq-search-tools">
            <label className="wq-search">
              <Search size={16} aria-hidden="true" />
              <input
                aria-label="Tìm hồ sơ công việc"
                type="search"
                maxLength={100}
                value={query}
                onChange={(event) => onQueryChange(event.target.value)}
                placeholder="Tìm mã sự cố, tên, địa chỉ..."
              />
              {query && (
                <button type="button" aria-label="Xóa tìm kiếm" onClick={() => onQueryChange('')}>
                  <X size={15} aria-hidden="true" />
                </button>
              )}
            </label>
            <button
              type="button"
              className="wq-icon-button"
              aria-label="Làm mới hàng đợi"
              title="Làm mới danh sách"
              disabled={loading}
              onClick={onRefresh}
            >
              <RefreshCw size={16} className={loading ? 'wq-spin' : ''} aria-hidden="true" />
            </button>
          </div>
        </div>

        {isSynchronized && draftRows.length > 0 && (
          <details className="wq-local-drafts">
            <summary>Bản lưu trên thiết bị chưa đồng bộ ({draftRows.length})</summary>
            <ul>{draftRows.map(renderRow)}</ul>
          </details>
        )}

        <div className="wq-column-head" aria-hidden="true">
          <span>Hồ sơ sự cố</span>
          <span>Trạng thái</span>
          <span>Mức độ</span>
          <span>Hạn xử lý</span>
          <span>Phụ trách</span>
          <span className="wq-head-right">Thao tác</span>
        </div>

        <div className="wq-results" aria-busy={loading}>
          {loading ? (
            <div className="wq-skeletons" role="status" aria-label="Đang tải hồ sơ">
              {Array.from({ length: 4 }, (_, index) => (
                <div key={index} className="wq-skeleton-row" aria-hidden="true">
                  <span />
                  <div>
                    <i />
                    <i />
                  </div>
                  <span />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="wq-empty wq-error" role="alert">
              <span className="wq-empty-icon">
                <CircleAlert size={26} strokeWidth={1.7} aria-hidden="true" />
              </span>
              <h3>Chưa tải được hồ sơ</h3>
              <details>
                <summary>Chi tiết lỗi</summary>
                <p>{error}</p>
              </details>
              <button type="button" className="wq-secondary" onClick={onRefresh}>
                <RefreshCw size={14} aria-hidden="true" />
                Thử lại
              </button>
            </div>
          ) : rows.length > 0 ? (
            <ul key={queue} className="wq-rows">
              {rows.map(renderRow)}
            </ul>
          ) : (
            <div className="wq-empty">
              <span className="wq-empty-icon">
                {hasSearch ? <Search size={26} strokeWidth={1.7} aria-hidden="true" /> : <Inbox size={26} strokeWidth={1.7} aria-hidden="true" />}
              </span>
              <h3>{hasSearch ? 'Không tìm thấy hồ sơ phù hợp' : `Không có hồ sơ trong mục "${activeQueue.label}"`}</h3>
              {hasSearch ? (
                <button type="button" className="wq-secondary" onClick={() => onQueryChange('')}>
                  Xóa từ khóa tìm kiếm
                </button>
              ) : suggestedQueues.length > 0 ? (
                <div className="wq-empty-suggestions">
                  <p>Chuyển nhanh sang nhóm đang có hồ sơ cần xử lý:</p>
                  <div className="wq-empty-actions">
                    {suggestedQueues.map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        className="wq-secondary"
                        onClick={() => onQueueChange(item.key)}
                      >
                        {item.label} ({summary?.[item.countKey]?.toLocaleString('vi-VN')})
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <p>Hiện chưa có sự cố nào cần xử lý trong nhóm này.</p>
              )}
            </div>
          )}
        </div>

        <footer className="wq-list-footer">
          <span className="wq-result-count" role="status">
            {loading
              ? 'Đang tải…'
              : total === null
                ? '— hồ sơ'
                : `Hiển thị ${rows.length ? ((page - 1) * pageSize + 1).toLocaleString('vi-VN') : 0}–${((page - 1) * pageSize + rows.length).toLocaleString('vi-VN')} trên tổng ${total.toLocaleString('vi-VN')} hồ sơ`}
          </span>
          {pageCount > 1 && (
            <div className="wq-pagination">
              <button
                type="button"
                className="wq-icon-button"
                aria-label="Trang trước"
                disabled={loading || page <= 1}
                onClick={() => onPageChange(page - 1)}
              >
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
              <span>Trang {page} / {pageCount}</span>
              <button
                type="button"
                className="wq-icon-button"
                aria-label="Trang sau"
                disabled={loading || page >= pageCount}
                onClick={() => onPageChange(page + 1)}
              >
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
          )}
        </footer>
      </section>
    </>
  )
}
