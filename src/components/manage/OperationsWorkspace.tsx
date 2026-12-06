import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Inbox,
  Layers,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import type {
  AnyMapFeature,
  AssetFeature,
  AssetType,
  DataSourceState,
  IncidentFeature,
  LayerDataState,
} from '../../types/gis'
import { ASSET_TYPE_LABELS, formatAssetType } from '../../utils/asset'
import { loadOperationsFeature, loadOperationsPage, loadOperationsSummary } from '../../services/operationsService'
import type { FeaturePage, IncidentWorkQueue, OperationsSummary, WorkspaceStatus } from '../../types/operations'
import { WorkRecordPanel, type WorkRecordActions } from './WorkRecordPanel'
import { AssetQualityWorkspace } from './AssetQualityWorkspace'
import { matchesWorkQueue } from './workQueues'
import { IncidentQueueRow, WorkQueueView } from './WorkQueueView'
import { isLocalDraft } from '../../services/localDraftStore'
import { flattenAssets, flattenIncidents } from '../../utils/metrics'
import { formatIncidentType, getAssetStatusMeta } from '../../utils/status'
import { CustomSelect, type CustomSelectOption } from '../ui/CustomSelect'
import './work-queue.css'

type WorkspaceTab = 'work' | 'assets' | 'incidents' | 'quality'

interface OperationsWorkspaceProps extends WorkRecordActions {
  data: LayerDataState
  dataSource: DataSourceState | null
  initiallyOpenIncidents?: boolean
  onAddAsset: () => void
  onAddIncident: () => void
  onOpenFeature: (feature: AnyMapFeature) => void
  onSelectFeature?: (feature: AnyMapFeature) => void
}

const PAGE_SIZE = 20

const TABS: Array<{ key: WorkspaceTab; label: string; icon: typeof Inbox }> = [
  { key: 'work', label: 'Hàng đợi', icon: Inbox },
  { key: 'assets', label: 'Tài sản', icon: Layers },
  { key: 'incidents', label: 'Sự cố', icon: AlertTriangle },
  { key: 'quality', label: 'Chất lượng hồ sơ', icon: ShieldCheck },
]

const ASSET_STATUS_OPTIONS: Array<CustomSelectOption<WorkspaceStatus>> = [
  { value: 'all', label: 'Tất cả trạng thái', dotClass: 'bg-slate-400' },
  { value: 'active', label: 'Đang hoạt động', dotClass: 'bg-emerald-500' },
  { value: 'maintenance', label: 'Bảo trì', dotClass: 'bg-amber-500' },
  { value: 'need_inspection', label: 'Cần kiểm tra', dotClass: 'bg-orange-500' },
  { value: 'pending_data', label: 'Chờ bổ sung', dotClass: 'bg-slate-400' },
]

const INCIDENT_STATUS_OPTIONS: Array<CustomSelectOption<WorkspaceStatus>> = [
  { value: 'all', label: 'Tất cả trạng thái', dotClass: 'bg-slate-400' },
  { value: 'open', label: 'Đang mở', dotClass: 'bg-amber-500' },
  { value: 'new', label: 'Mới ghi nhận', dotClass: 'bg-rose-500' },
  { value: 'in_progress', label: 'Đang xử lý', dotClass: 'bg-sky-500' },
  { value: 'resolved', label: 'Đã xử lý', dotClass: 'bg-emerald-500' },
]

const ASSET_TYPE_SELECT_OPTIONS: Array<CustomSelectOption<'all' | AssetType>> = [
  { value: 'all', label: 'Tất cả loại tài sản' },
  ...(Object.entries(ASSET_TYPE_LABELS) as Array<[AssetType, string]>).map(([value, label]) => ({
    value,
    label,
  })),
]

function compactSnapshot() {
  return window.matchMedia('(max-width: 1023px)').matches
}

function subscribeCompact(callback: () => void) {
  const media = window.matchMedia('(max-width: 1023px)')
  media.addEventListener('change', callback)
  return () => media.removeEventListener('change', callback)
}

function normalizeSearchValue(value: string): string {
  return value.trim().toLocaleLowerCase('vi')
}

function formatDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('vi-VN')
}

function matchesSearch(feature: AnyMapFeature, query: string): boolean {
  if (!query) return true
  const properties = feature.properties
  const values = [properties.id, properties.name, properties.address, properties.description]
  if (properties.type === 'incident') {
    values.push(properties.incidentCode, formatIncidentType(properties.incidentType))
  } else {
    values.push(formatAssetType(properties.type))
  }
  return values.some((value) => normalizeSearchValue(value ?? '').includes(query))
}

function priorityForIncident(incident: IncidentFeature): number {
  if (incident.properties.status === 'resolved') return 10
  if (incident.properties.overdue) return 0
  if (incident.properties.severity === 'high') return 1
  if (incident.properties.status === 'new') return 2
  return 3
}

function AssetRow({
  feature,
  onOpen,
  selected = false,
}: {
  feature: AssetFeature
  onOpen: () => void
  selected?: boolean
}) {
  const p = feature.properties
  const statusMeta = getAssetStatusMeta(p.status)
  const typeLabel = formatAssetType(p.type)

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={`wq-asset-row${selected ? ' is-selected' : ''}`}
        aria-label={`Mở hồ sơ ${p.name}`}
        aria-pressed={selected}
      >
        <span className="wq-row-identity">
          <span className="wq-incident-icon" aria-hidden="true">
            <ClipboardList size={18} />
          </span>
          <span className="wq-identity-copy">
            <span className="wq-record-meta">
              {p.assetCode && <span className="wq-record-code">{p.assetCode}</span>}
              <span className="wq-type-pill">{typeLabel}</span>
              {isLocalDraft(feature) && <span className="wq-draft-tag">Chưa đồng bộ</span>}
            </span>
            <strong title={p.name}>{p.name}</strong>
            <span className="wq-location">
              <MapPin size={13} aria-hidden="true" />
              <span title={p.address}>{p.address || 'Chưa cập nhật địa chỉ'}</span>
            </span>
          </span>
        </span>

        <span>
          <span className={`status-chip whitespace-nowrap ${statusMeta.className}`}>
            {statusMeta.label}
          </span>
        </span>

        <span className="wq-asset-date">{formatDate(p.lastUpdated)}</span>

        <span className="wq-row-cta" aria-hidden="true">
          <span>Chi tiết</span>
          <ArrowRight size={14} />
        </span>
      </button>
    </li>
  )
}

export function OperationsWorkspace({
  data,
  dataSource,
  initiallyOpenIncidents = false,
  onAddAsset,
  onAddIncident,
  onOpenFeature,
  onSelectFeature,
  ...recordActions
}: OperationsWorkspaceProps) {
  const [tab, setTab] = useState<WorkspaceTab>(() => {
    if (initiallyOpenIncidents) return 'incidents'
    try {
      const saved = sessionStorage.getItem('webgis-manage-tab-v1')
      if (saved === 'work' || saved === 'assets' || saved === 'incidents' || saved === 'quality') return saved
    } catch { /* ignore storage errors */ }
    return 'work'
  })
  useEffect(() => {
    try {
      sessionStorage.setItem('webgis-manage-tab-v1', tab)
    } catch { /* ignore storage errors */ }
  }, [tab])
  const [queue, setQueue] = useState<IncidentWorkQueue>('unassigned')
  const [selectedRecord, setSelectedRecord] = useState<AnyMapFeature | null>(null)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<WorkspaceStatus>(initiallyOpenIncidents ? 'open' : 'all')
  const [page, setPage] = useState(1)
  const deferredQuery = useDeferredValue(query)
  const [assetType, setAssetType] = useState<'all' | AssetType>('all')
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [remote, setRemote] = useState<{ key: string; page: FeaturePage; summary: OperationsSummary } | null>(null)
  const [remoteLoading, setRemoteLoading] = useState(false)
  const [remoteError, setRemoteError] = useState('')
  const panelRef = useRef<HTMLDivElement>(null)
  const compact = useSyncExternalStore(subscribeCompact, compactSnapshot, () => false)
  const isSynchronized = dataSource?.mode === 'api'
  const requestKey = JSON.stringify([tab, queue, deferredQuery.trim(), status, assetType, page, refreshVersion])

  useEffect(() => {
    if (!isSynchronized) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setRemoteLoading(true)
      setRemoteError('')
      void Promise.all([
        tab === 'quality'
          ? Promise.resolve<FeaturePage>({ type: 'FeatureCollection', features: [], meta: { total: 0, limit: PAGE_SIZE, offset: 0 } })
          : loadOperationsPage(
              {
                tab: tab === 'work' ? 'incidents' : tab,
                search: deferredQuery,
                status: tab === 'work' ? 'all' : status,
                type: assetType,
                page,
                pageSize: PAGE_SIZE,
                queue: tab === 'work' ? queue : undefined,
              },
              controller.signal,
            ),
        loadOperationsSummary(controller.signal),
      ])
        .then(([nextPage, summary]) => {
          if (controller.signal.aborted) return
          setRemote({ key: requestKey, page: nextPage, summary })
          const lastPage = Math.max(1, Math.ceil(nextPage.meta.total / PAGE_SIZE))
          if (page > lastPage) setPage(lastPage)
        })
        .catch((reason) => {
          if (!controller.signal.aborted) {
            setRemoteError(reason instanceof Error ? reason.message : 'Không thể tải dữ liệu máy chủ')
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setRemoteLoading(false)
        })
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [isSynchronized, tab, queue, deferredQuery, status, assetType, page, requestKey, data])

  const assets = useMemo(() => flattenAssets(data), [data])
  const incidents = useMemo(() => flattenIncidents(data), [data])
  const openIncidents = useMemo(
    () => incidents.filter((incident) => incident.properties.status !== 'resolved'),
    [incidents],
  )
  const highPriorityCount = useMemo(
    () => openIncidents.filter((incident) => incident.properties.severity === 'high').length,
    [openIncidents],
  )
  const overdueCount = useMemo(
    () => openIncidents.filter((incident) => matchesWorkQueue(incident, 'overdue')).length,
    [openIncidents],
  )

  const filteredFeatures = useMemo<AnyMapFeature[]>(() => {
    const normalizedQuery = normalizeSearchValue(deferredQuery)
    const source: AnyMapFeature[] = tab === 'assets' || tab === 'quality' ? assets : incidents
    return source
      .filter((feature) => {
        if (tab === 'work') return matchesWorkQueue(feature as IncidentFeature, queue)
        if (status === 'open') return feature.properties.type === 'incident' && feature.properties.status !== 'resolved'
        return status === 'all' || feature.properties.status === status
      })
      .filter((feature) => tab !== 'assets' || assetType === 'all' || feature.properties.type === assetType)
      .filter((feature) => matchesSearch(feature, normalizedQuery))
      .sort((left, right) => {
        if (left.properties.type === 'incident' && right.properties.type === 'incident') {
          const priority = priorityForIncident(left as IncidentFeature) - priorityForIncident(right as IncidentFeature)
          if (priority !== 0) return priority
        }
        return left.properties.name.localeCompare(right.properties.name, 'vi')
      })
  }, [assets, assetType, deferredQuery, incidents, status, tab, queue])

  const matchesRequest = remote?.key === requestKey
  const totalResults = isSynchronized ? (matchesRequest ? remote.page.meta.total : 0) : filteredFeatures.length
  const pageCount = Math.max(1, Math.ceil(totalResults / PAGE_SIZE))
  const activePage = isSynchronized ? page : Math.min(page, pageCount)
  const draftById = new Map([...assets, ...incidents].filter(isLocalDraft).map((feature) => [feature.properties.id, feature]))
  const pageFeatures = isSynchronized
    ? matchesRequest
      ? remote.page.features.map((feature) => draftById.get(feature.properties.id) ?? feature)
      : []
    : filteredFeatures.slice((activePage - 1) * PAGE_SIZE, activePage * PAGE_SIZE)
  const statusOptions = tab === 'assets' ? ASSET_STATUS_OPTIONS : INCIDENT_STATUS_OPTIONS
  const draftFeatures = filteredFeatures.filter(isLocalDraft)
  const loadingPage = tab !== 'quality' && isSynchronized && (remoteLoading || (!remoteError && !matchesRequest))
  const totals = isSynchronized
    ? remote?.summary ?? null
    : {
        assets: assets.length,
        incidents: incidents.length,
        openIncidents: openIncidents.length,
        overdueIncidents: overdueCount,
        highPriorityIncidents: highPriorityCount,
        unassignedIncidents: incidents.filter((incident) => matchesWorkQueue(incident, 'unassigned')).length,
        inProgressIncidents: incidents.filter((incident) => matchesWorkQueue(incident, 'in_progress')).length,
      }

  const cachedRecord =
    selectedRecord && [...assets, ...incidents].find((feature) => feature.properties.id === selectedRecord.properties.id)
  const activeRecord =
    cachedRecord && (cachedRecord.properties.version ?? 0) >= (selectedRecord?.properties.version ?? 0)
      ? cachedRecord
      : selectedRecord

  const selectRecord = (feature: AnyMapFeature) => {
    setSelectedRecord(feature)
    onSelectFeature?.(feature)
  }

  const changeTab = (nextTab: WorkspaceTab) => {
    setTab(nextTab)
    setStatus('all')
    setAssetType('all')
    setQuery('')
    setPage(1)
    setSelectedRecord(null)
  }

  const closeRecord = useCallback(() => setSelectedRecord(null), [])
  const activeRecordId = activeRecord?.properties.id

  useEffect(() => {
    const panel = panelRef.current
    if (!activeRecordId || !panel) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    panel.focus({ preventScroll: true })
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') {
        event.preventDefault()
        closeRecord()
        return
      }
      if (!compact || event.key !== 'Tab') return
      const controls = [...panel.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
      )].filter((element) => element.getClientRects().length > 0)
      const first = controls[0]
      const last = controls.at(-1)
      if (!first || !last) {
        event.preventDefault()
      } else if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === panel)) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      if (previous?.isConnected) previous.focus({ preventScroll: true })
    }
  }, [activeRecordId, closeRecord, compact])

  const recordPanel = activeRecord && (
    <WorkRecordPanel
      key={activeRecord.properties.id}
      feature={activeRecord}
      isSynchronized={isSynchronized}
      onOpenFeature={onOpenFeature}
      onClose={closeRecord}
      onReloadFeature={async () => {
        const updated = await loadOperationsFeature(activeRecord)
        setSelectedRecord(updated)
        onSelectFeature?.(updated)
        setRefreshVersion((value) => value + 1)
      }}
      onUpdated={(updated) => {
        setSelectedRecord(updated)
        onSelectFeature?.(updated)
        setRefreshVersion((value) => value + 1)
      }}
      {...recordActions}
    />
  )

  const tabCountFor = (key: WorkspaceTab): number | undefined => {
    if (!totals) return undefined
    if (key === 'work') return totals.openIncidents
    if (key === 'assets') return totals.assets
    if (key === 'incidents') return totals.incidents
    return undefined
  }

  const hasRecord = Boolean(recordPanel)

  return (
    <section className="wq-shell" aria-label="Quản lý vận hành">
      <div className="wq-container">
        <div className="wq-topbar">
          <nav className="wq-tabs" role="tablist" aria-label="Phân mục quản lý">
            {TABS.map(({ key, label, icon: TabIcon }) => {
              const tabCount = tabCountFor(key)
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  aria-current={tab === key ? 'page' : undefined}
                  onClick={() => changeTab(key)}
                >
                  <TabIcon size={15} className="wq-tab-icon" aria-hidden="true" />
                  <span>{label}</span>
                  {tabCount !== undefined && (
                    <span className={`wq-tab-count${key === 'work' && tabCount > 0 ? ' is-alert' : ''}`}>
                      {tabCount.toLocaleString('vi-VN')}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>

          <div className="wq-header-actions">
            <button type="button" className="wq-secondary" onClick={onAddAsset}>
              <Plus size={15} strokeWidth={2.3} aria-hidden="true" />
              <span>Thêm tài sản</span>
            </button>
            <button type="button" className="wq-primary" onClick={onAddIncident}>
              <AlertTriangle size={15} strokeWidth={2.2} aria-hidden="true" />
              <span>Ghi nhận sự cố</span>
            </button>
          </div>
        </div>

        <div className={`wq-body${hasRecord ? ' has-record' : ''}`}>
          <div className="wq-main-column">
            {tab === 'work' ? (
              <WorkQueueView
                queue={queue}
                onQueueChange={(next) => {
                  setQueue(next)
                  setPage(1)
                  setSelectedRecord(null)
                }}
                summary={totals}
                isSynchronized={isSynchronized}
                query={query}
                onQueryChange={(next) => {
                  setQuery(next)
                  setPage(1)
                }}
                features={pageFeatures}
                drafts={draftFeatures}
                loading={loadingPage}
                error={isSynchronized ? remoteError : ''}
                total={loadingPage || (isSynchronized && !matchesRequest) ? null : totalResults}
                page={activePage}
                pageCount={pageCount}
                pageSize={PAGE_SIZE}
                onPageChange={setPage}
                onRefresh={() => setRefreshVersion((value) => value + 1)}
                selectedId={activeRecord?.properties.id}
                onSelect={selectRecord}
              />
            ) : tab === 'quality' ? (
              <section className="wq-list" aria-label="Chất lượng hồ sơ tài sản">
                <AssetQualityWorkspace
                  assets={assets}
                  isSynchronized={isSynchronized}
                  selectedId={activeRecord?.properties.id}
                  onSelect={selectRecord}
                  refreshVersion={refreshVersion}
                />
              </section>
            ) : (
              <section className="wq-list" aria-label={tab === 'assets' ? 'Danh sách tài sản' : 'Danh sách sự cố'}>
                <div className="wq-list-toolbar">
                  <div className="wq-list-title">
                    <h2>{tab === 'assets' ? 'Danh mục tài sản hạ tầng' : status === 'open' ? 'Sự cố đang mở' : 'Tất cả sự cố cấp nước'}</h2>
                    <span className="wq-list-count">
                      {loadingPage || (isSynchronized && !matchesRequest)
                        ? '—'
                        : `${totalResults.toLocaleString('vi-VN')} hồ sơ`}
                    </span>
                  </div>

                  <div className="wq-search-tools">
                    <label className="wq-search">
                      <Search size={16} aria-hidden="true" />
                      <input
                        aria-label="Tìm trong danh sách"
                        type="search"
                        maxLength={100}
                        value={query}
                        onChange={(event) => {
                          setQuery(event.target.value)
                          setPage(1)
                        }}
                        placeholder={tab === 'assets' ? 'Tìm tên, mã hoặc địa chỉ tài sản...' : 'Tìm mã, tên hoặc địa chỉ sự cố...'}
                      />
                      {query && (
                        <button type="button" aria-label="Xóa tìm kiếm" onClick={() => { setQuery(''); setPage(1) }}>
                          <X size={15} aria-hidden="true" />
                        </button>
                      )}
                    </label>

                    {tab === 'assets' && (
                      <CustomSelect
                        ariaLabel="Loại tài sản"
                        value={assetType}
                        options={ASSET_TYPE_SELECT_OPTIONS}
                        icon={<Layers size={14} aria-hidden="true" />}
                        onChange={(next) => {
                          setAssetType(next)
                          setPage(1)
                        }}
                        className="min-w-[180px]"
                      />
                    )}

                    <CustomSelect
                      ariaLabel="Lọc theo trạng thái"
                      value={status}
                      options={statusOptions}
                      icon={<SlidersHorizontal size={14} aria-hidden="true" />}
                      onChange={(next) => {
                        setStatus(next)
                        setPage(1)
                      }}
                      className="min-w-[182px]"
                    />

                    <button
                      type="button"
                      className="wq-icon-button"
                      aria-label="Làm mới danh sách"
                      title="Làm mới danh sách"
                      disabled={loadingPage}
                      onClick={() => setRefreshVersion((value) => value + 1)}
                    >
                      <RefreshCw size={16} className={loadingPage ? 'wq-spin' : ''} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {tab === 'assets' && (
                  <div className="wq-quick-filters" aria-label="Lọc nhanh tài sản cần chú ý">
                    <span className="wq-quick-label">Lọc nhanh:</span>
                    {ASSET_STATUS_OPTIONS.filter((option) =>
                      ['all', 'need_inspection', 'maintenance', 'pending_data'].includes(option.value),
                    ).map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={status === option.value}
                        className={`wq-filter-chip${status === option.value ? ' is-active' : ''}`}
                        onClick={() => {
                          setStatus(option.value)
                          setPage(1)
                          setSelectedRecord(null)
                        }}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                )}

                {isSynchronized && remoteError && (
                  <div role="alert" className="wq-inline-alert">
                    <span>{remoteError}.</span>
                    <button type="button" onClick={() => setRefreshVersion((value) => value + 1)}>
                      Thử lại
                    </button>
                  </div>
                )}

                {tab === 'incidents' ? (
                  <div className="wq-column-head" aria-hidden="true">
                    <span>Hồ sơ sự cố</span>
                    <span>Trạng thái</span>
                    <span>Mức độ</span>
                    <span>Hạn xử lý</span>
                    <span>Phụ trách</span>
                    <span className="wq-head-right">Thao tác</span>
                  </div>
                ) : (
                  <div className="wq-asset-head" aria-hidden="true">
                    <span>Tài sản hạ tầng</span>
                    <span>Trạng thái</span>
                    <span>Cập nhật</span>
                    <span className="wq-head-right">Thao tác</span>
                  </div>
                )}

                <div className="wq-results" role="tabpanel" aria-busy={loadingPage}>
                  {loadingPage ? (
                    <div className="wq-skeletons" role="status" aria-label="Đang tải danh sách">
                      {Array.from({ length: 5 }, (_, index) => (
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
                  ) : pageFeatures.length > 0 ? (
                    <ul className="wq-rows">
                      {pageFeatures.map((feature) =>
                        feature.properties.type === 'incident' ? (
                          <IncidentQueueRow
                            key={feature.properties.id}
                            feature={feature as IncidentFeature}
                            selected={activeRecord?.properties.id === feature.properties.id}
                            onSelect={() => selectRecord(feature)}
                          />
                        ) : (
                          <AssetRow
                            key={feature.properties.id}
                            feature={feature as AssetFeature}
                            selected={activeRecord?.properties.id === feature.properties.id}
                            onOpen={() => selectRecord(feature)}
                          />
                        ),
                      )}
                    </ul>
                  ) : (
                    <div className="wq-empty">
                      <span className="wq-empty-icon">
                        <Search size={24} />
                      </span>
                      <h3>Không tìm thấy hồ sơ phù hợp</h3>
                      <p>Thử đổi từ khóa tìm kiếm hoặc đặt lại bộ lọc trạng thái.</p>
                      <button
                        type="button"
                        className="wq-secondary"
                        onClick={() => {
                          setQuery('')
                          setStatus('all')
                          setAssetType('all')
                          setPage(1)
                        }}
                      >
                        Xóa bộ lọc
                      </button>
                    </div>
                  )}
                </div>

                <footer className="wq-list-footer">
                  <span className="wq-result-count" role="status">
                    {loadingPage
                      ? 'Đang tải…'
                      : `Hiển thị ${pageFeatures.length ? ((activePage - 1) * PAGE_SIZE + 1).toLocaleString('vi-VN') : 0}–${((activePage - 1) * PAGE_SIZE + pageFeatures.length).toLocaleString('vi-VN')} trên tổng ${totalResults.toLocaleString('vi-VN')} hồ sơ`}
                  </span>
                  {pageCount > 1 && (
                    <div className="wq-pagination">
                      <button
                        type="button"
                        className="wq-icon-button"
                        aria-label="Trang trước"
                        disabled={loadingPage || activePage <= 1}
                        onClick={() => setPage((value) => Math.max(1, value - 1))}
                      >
                        <ChevronLeft size={16} aria-hidden="true" />
                      </button>
                      <span>Trang {activePage} / {pageCount}</span>
                      <button
                        type="button"
                        className="wq-icon-button"
                        aria-label="Trang sau"
                        disabled={loadingPage || activePage >= pageCount}
                        onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
                      >
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </footer>
              </section>
            )}
          </div>

          {hasRecord && (
            <>
              {compact && <div className="wq-backdrop" aria-hidden="true" onClick={closeRecord} />}
              <div
                ref={panelRef}
                className="wq-record"
                tabIndex={-1}
                role={compact ? 'dialog' : 'region'}
                aria-modal={compact ? true : undefined}
                aria-label="Chi tiết hồ sơ"
              >
                {recordPanel}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  )
}
