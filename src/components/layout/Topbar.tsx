import {
  BarChart3, ClipboardList, Droplets, Layers, ListChecks, LogIn, LogOut, MapPin, Plus,
  Search, TriangleAlert, Wrench, X,
} from 'lucide-react'
import type { AuthContextValue } from '../../auth/AuthContext'
import type { ViewMode } from '../../types/gis'
import './topbar.css'

type WorkspaceRole = NonNullable<AuthContextValue['profile']>['role'] | 'guest'

export interface TopbarSearchResult {
  id: string
  label: string
  meta: string
}

interface TopbarProps {
  searchQuery: string
  onSearchQueryChange: (value: string) => void
  results: TopbarSearchResult[]
  onSelectResult: (id: string) => void
  viewMode: ViewMode
  onViewModeChange: (mode: ViewMode) => void
  openIncidentCount: number
  onOpenIncidents: () => void
  hasUrgentIncident?: boolean
  userEmail?: string
  role?: WorkspaceRole
  onAddAsset?: () => void
  onReportIncident?: () => void
  onSignOut?: () => void
}

const ROLE_DISPLAY = {
  admin: { title: 'Điều hành', roleLabel: 'Quản trị viên', workLabel: 'Điều phối', Mark: null, WorkIcon: ListChecks },
  manager: { title: 'Vận hành', roleLabel: 'Quản lý', workLabel: 'Điều phối', Mark: Layers, WorkIcon: ListChecks },
  technician: { title: 'Hiện trường', roleLabel: 'Kỹ thuật viên', workLabel: 'Công việc', Mark: Wrench, WorkIcon: ClipboardList },
  guest: { title: 'Hạ tầng cấp nước', roleLabel: 'Khách', workLabel: 'Quản lý', Mark: Droplets, WorkIcon: ListChecks },
} as const

export function Topbar({
  searchQuery,
  onSearchQueryChange,
  results,
  onSelectResult,
  viewMode,
  onViewModeChange,
  openIncidentCount,
  onOpenIncidents,
  hasUrgentIncident = false,
  userEmail,
  role = 'guest',
  onAddAsset,
  onReportIncident,
  onSignOut,
}: TopbarProps) {
  const { title, roleLabel, workLabel, Mark, WorkIcon } = ROLE_DISPLAY[role]
  const views = [
    { mode: 'map', label: 'Bản đồ', Icon: MapPin },
    { mode: 'manage', label: workLabel, Icon: WorkIcon },
    { mode: 'report', label: 'Báo cáo', Icon: BarChart3 },
  ] as const
  const hasSearchQuery = searchQuery.trim().length > 0
  const incidentBadgeLabel = openIncidentCount > 99 ? '99+' : openIncidentCount
  const openIncidentsLabel = `Xem ${openIncidentCount} sự cố đang mở`
  const userInitial = (userEmail?.trim()[0] ?? 'U').toLocaleUpperCase('vi')

  return (
    <header className="workspace-topbar" data-role={role}>
      <button type="button" className="workspace-topbar__brand" onClick={() => onViewModeChange('map')}>
        <span className="workspace-topbar__mark" aria-hidden="true">
          {Mark ? <Mark size={22} strokeWidth={1.8} /> : <span className="workspace-topbar__drop" />}
        </span>
        <span className="workspace-topbar__title">{title}</span>
      </button>

      <nav className="workspace-topbar__nav" aria-label="Điều hướng chính">
        {views.map(({ mode, label, Icon }) => {
          const showBadge = mode === 'manage' && openIncidentCount > 0
          return (
            <div
              key={mode}
              className="workspace-topbar__nav-item"
              data-has-count={showBadge || undefined}
            >
              <button
                type="button"
                className="workspace-topbar__tab"
                aria-current={viewMode === mode ? 'page' : undefined}
                onClick={() => onViewModeChange(mode)}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{label}</span>
              </button>
              {showBadge && (
                <button
                  type="button"
                  className="workspace-topbar__incident-shortcut"
                  aria-label={openIncidentsLabel}
                  title={openIncidentsLabel}
                  onClick={onOpenIncidents}
                >
                  <span
                    key={openIncidentCount}
                    className="workspace-topbar__count"
                    data-urgent={hasUrgentIncident}
                    aria-hidden="true"
                  >
                    {incidentBadgeLabel}
                  </span>
                </button>
              )}
            </div>
          )
        })}
      </nav>

      {viewMode === 'map' && (
        <div className="workspace-topbar__search" role="search" aria-label="Bản đồ">
          <Search className="workspace-topbar__search-icon" size={17} aria-hidden="true" />
          <input
            aria-label="Tìm kiếm trên bản đồ"
            placeholder="Tìm công trình, tuyến ống, mã…"
            value={searchQuery}
            onChange={(event) => onSearchQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') onSearchQueryChange('')
            }}
          />
          {hasSearchQuery && (
            <>
              <button
                type="button"
                className="workspace-topbar__clear"
                onClick={() => onSearchQueryChange('')}
                aria-label="Xóa tìm kiếm"
              >
                <X size={16} aria-hidden="true" />
              </button>
              <div className="workspace-topbar__results">
                {results.length === 0 ? (
                  <p role="status">Không tìm thấy đối tượng phù hợp.</p>
                ) : (
                  <ul aria-label="Kết quả tìm kiếm">
                    {results.map((item, index) => (
                      <li key={`${item.id}-${index}`}>
                        <button type="button" onClick={() => onSelectResult(item.id)}>
                          <span>{item.label}</span>
                          <small>{item.meta}</small>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      )}

      <div className="workspace-topbar__tools">
        {onAddAsset && (
          <button
            type="button"
            className="workspace-topbar__secondary-action"
            onClick={onAddAsset}
            aria-label="Thêm tài sản"
            title="Thêm công trình hoặc tài sản hạ tầng mới"
          >
            <Plus size={16} aria-hidden="true" />
            <span>Thêm tài sản</span>
          </button>
        )}
        {onReportIncident && (
          <button
            type="button"
            className="workspace-topbar__action workspace-topbar__action--incident"
            onClick={onReportIncident}
            aria-label="Ghi nhận sự cố"
            title="Ghi nhận sự cố mạng lưới cấp nước"
          >
            <TriangleAlert size={16} aria-hidden="true" />
            <span>Báo sự cố</span>
          </button>
        )}
        {onSignOut ? (
          <div className="workspace-topbar__account">
            <span className="workspace-topbar__avatar" title={userEmail} aria-hidden="true">
              {userInitial}
            </span>
            {userEmail && (
              <div className="workspace-topbar__identity">
                <p title={userEmail}>{userEmail}</p>
                <small>{roleLabel}</small>
              </div>
            )}
            <button
              type="button"
              className="workspace-topbar__sign-out"
              title="Đăng xuất"
              aria-label="Đăng xuất"
              onClick={onSignOut}
            >
              <LogOut size={17} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <a className="workspace-topbar__sign-in" href="/login">
            <LogIn size={17} aria-hidden="true" />
            Đăng nhập
          </a>
        )}
      </div>
    </header>
  )
}
