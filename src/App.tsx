import { isLocalDraft, isServerFeature, mergeLocalDrafts } from './services/localDraftStore'
import { MapResizeController } from './components/map/MapResizeController'
import { IncidentAlertMarkers } from './components/map/IncidentAlertMarkers'
import { CadBlueprintDetailPanel } from './components/map/CadBlueprintDetailPanel'
import { CadVectorDetailPanel } from './components/map/CadVectorDetailPanel'
import { WorkspaceSettings } from './components/layout/WorkspaceSettings'
import { Topbar, type TopbarSearchResult } from './components/layout/Topbar'
import {
  LayerSidebar,
  type CadVectorGroupKey,
  type CadVectorLayerGroup,
  type CadVectorViewPresetKey,
  type LayerVisibilityState,
} from './components/layout/LayerSidebar'
import { readMapExperience, MAP_EXPERIENCE_KEY, type MapExperience } from './utils/mapPreferences'
import { GeographicFocusMask } from './components/map/GeographicFocusMask'
import { GeographicBaseMap } from './components/map/GeographicBaseMap'
import { GeographicCadOverlay } from './components/map/GeographicCadOverlay'
import { memo, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  BookOpen,
  Compass,
  Droplets,
  Factory,
  Gauge,
  Layers,
  ListChecks,
  LocateFixed,
  Route,
  Waves,
  X,
} from 'lucide-react'
import { lazy, Suspense, useCallback, useRef } from 'react'
import { useAuth } from './auth/AuthContext'
import LoginPage from './components/auth/LoginPage'
import { AssetFormModal } from './components/assets/AssetFormModal'
import { LoadingPanel, RegionError, Toast, type ToastTone } from './components/ui/Feedback'
import type {
  AnyMapFeature,
  AssetFeature,
  AssetStatus,
  CadBlueprintAsset,
  CadVectorData,
  CadVectorFeature,
  CadVectorLayerIndexItem,
  CadVectorType,
  IncidentFeature,
  IncidentSeverity,
  IncidentAnchor,
  IncidentReportTarget,
  IncidentAttachment,
  IncidentAssignee,
  IncidentHistoryItem,
  IncidentLinkedAsset,
  IncidentWorkflowStatus,
  LayerDataState,
  LayerKey,
  MapMode,
  NewAssetInput,
  NewIncidentInput,
  UpdateAssetInput,
  ViewMode,
} from './types/gis'
import { useWebGISData } from './hooks/useWebGISData'
import type { ViewportAssetsResult } from './data/dataService'
import { CAD_LAYOUT_OPTIONS } from './data/cadLayoutOptions'
import { cadBlueprintAssets, CAD_BLUEPRINT_CONFIG } from './data/cadBlueprintAssets'
import { CURATED_MAIN_WORKS, type CuratedMainWork } from './data/curatedMainWorks'
import { LAYER_COLORS, LAYER_LABELS, mapFeatureTypeLabel } from './utils/asset'
import { buildSearchItems, flattenLayerData, getFeatureById } from './utils/features'
import { computeDashboardStats } from './utils/metrics'
import {
  calculateFeatureLineLengthKm,
  getFeatureBounds,
  getFeatureCenter,
} from './utils/geo'
import {
  formatIncidentType,
  getIncidentSeverityMeta,
  getIncidentStatusMeta,
} from './utils/status'
import {
  cadVectorTypePriority,
  cadVectorTypeLabelForUi,
  getCadFeatureText,
  getFeatureDisplayName,
  isCadTextFeature,
  isPipeDiameterText,
  normalizeSearchText,
  type CadLabelVisibilityOptions,
} from './utils/textUtils'
import {
  GeoJSON,
  MapContainer,
  Marker,
  ZoomControl,
  useMap,
} from 'react-leaflet'
import { CircleMarker, circleMarker, divIcon, type GeoJSON as LeafletGeoJSON, type Layer, type LeafletMouseEvent, type Path } from 'leaflet'
import type { Feature } from 'geojson'

const CadBlueprintMap = lazy(() =>
  import('./components/map/CadBlueprintMap').then((module) => ({ default: module.CadBlueprintMap })),
)
const CadVectorMap = lazy(() =>
  import('./components/map/CadVectorMap').then((module) => ({ default: module.CadVectorMap })),
)
const CadLayoutPreview = lazy(() =>
  import('./components/map/CadLayoutPreview').then((module) => ({ default: module.CadLayoutPreview })),
)
const ReportsView = lazy(() => import('./components/reports/ReportsView'))
const IncidentDetailTabs = lazy(() =>
  import('./components/incidents/IncidentDetailTabs').then((module) => ({ default: module.IncidentDetailTabs })),
)
const AssetDetailTabs = lazy(() =>
  import('./components/assets/AssetDetailTabs').then((module) => ({ default: module.AssetDetailTabs })),
)
const IncidentIntakeModal = lazy(() => import('./components/incidents/IncidentIntakeModal').then((module) => ({ default: module.IncidentIntakeModal })))
const OperationsWorkspace = lazy(() =>
  import('./components/manage/OperationsWorkspace').then((module) => ({ default: module.OperationsWorkspace })),
)

const BASE_MAP_CENTER: [number, number] = [10.8845, 106.4255]
const BASE_MAP_ZOOM = 13

const STORAGE_UI_KEY = 'webgis-ui-v1'
const CAD_ASSET_STORAGE_KEY = 'webgis-cad-blueprint-assets-v1'
const CAD_CURATED_WORKS_STORAGE_KEY = 'webgis-curated-main-works-v2'
const CAD_BASE_LAYER_KEY = '__baseCadLayer'
const CAD_HTCN_CONTEXT_LAYER_KEY = '__htcnPmvContext'
const CAD_CURATED_MAIN_WORKS_LAYER_KEY = '__curatedMainWorks'
const CAD_LAYOUT_ARTIFACT_LAYER_KEY = '__layoutArtifacts'

const MAP_ASSET_LAYER_ORDER: LayerKey[] = [
  'boundaries',
  'supplyZones',
  'canals',
  'pipelines',
  'rawWaterLakes',
  'waterPlant',
  'labels',
]

const CAD_VECTOR_TYPE_FILTERS: Array<{ value: CadVectorType | 'all'; label: string }> = [
  { value: 'all', label: 'Tất cả' },
  { value: 'pipeline', label: 'Tuyến ống' },
  { value: 'water_plant', label: 'Nhà máy nước' },
  { value: 'raw_water_lake', label: 'Hồ nước thô' },
  { value: 'main_work_candidate', label: 'Công trình chính' },
  { value: 'irrigation_canal', label: 'Kênh thủy lợi' },
  { value: 'irrigation_area', label: 'Vùng thủy lợi' },
  { value: 'canal', label: 'Kênh/sông' },
  { value: 'boundary', label: 'Ranh giới' },
  { value: 'pipe_diameter_label', label: 'Nhãn đường kính' },
  { value: 'location_label', label: 'Nhãn địa danh' },
  { value: 'layout_artifact', label: 'Khung/layout CAD' },
  { value: 'cad_point', label: 'Điểm CAD' },
  { value: 'cad_line', label: 'Đường CAD' },
  { value: 'cad_polygon', label: 'Vùng CAD' },
  { value: 'unknown', label: 'Chưa phân loại' },
]

interface StoredUiState {
  collapsedSidebar: boolean
  collapsedDetail: boolean
  visibleLayers: LayerVisibilityState
}

function createDefaultUiState(): StoredUiState {
  const compactLayout = typeof window !== 'undefined' && window.innerWidth < 1024
  return {
    collapsedSidebar: compactLayout,
    collapsedDetail: true,
    visibleLayers: {
      waterPlant: true,
      rawWaterLakes: true,
      pipelines: true,
      canals: true,
      supplyZones: true,
      boundaries: true,
      labels: true,
      incidents: true,
    },
  }
}

function loadStoredUiState(): StoredUiState {
  const fallback = createDefaultUiState()
  try {
    const raw = localStorage.getItem(STORAGE_UI_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<StoredUiState>
    const state = {
      ...fallback,
      ...parsed,
      visibleLayers: {
        ...fallback.visibleLayers,
        ...parsed.visibleLayers,
      },
    }
    if (window.innerWidth < 1024) {
      state.collapsedSidebar = true
    }
    state.collapsedDetail = true
    return state
  } catch {
    return fallback
  }
}

interface FlyToRequest {
  feature: AnyMapFeature
  zoom?: number
}

type CadVectorViewCategory = 'all' | 'water_plants' | 'raw_water_lakes' | 'irrigation_system'

type CadVectorPresetBusinessLayerKey =
  | 'baseCad'
  | 'curatedMainWorks'
  | 'pipelines'
  | 'irrigation'
  | 'boundary'
  | 'background'

type CadVectorPresetRawGroupKey = 'htcnContext' | 'layoutArtifacts' | 'unknown'

interface CadVectorViewPresetConfig {
  key: CadVectorViewPresetKey
  label: string
  description: string
  category: CadVectorViewCategory
  visibleBusinessLayers: Record<CadVectorPresetBusinessLayerKey, boolean>
  visibleRawGroups: Record<CadVectorPresetRawGroupKey, boolean>
  showLayoutArtifacts: boolean
  showCadLabels: boolean
  showDiameterLabels: boolean
  showUnknown: boolean
  fitStrategy: CadVectorViewPresetKey
}

interface DashboardCardsProps {
  data: LayerDataState
  mapMode: MapMode
  cadVectorData: CadVectorData | null
  curatedMainWorks: CuratedMainWork[]
  cadVectorViewPreset: CadVectorViewPresetKey
  onQuickJump?: (group: 'all' | 'waterPlant' | 'rawWaterLakes' | 'pipelines' | 'needInspection' | 'openIncidents') => void
}

interface IncidentListProps {
  incidents: IncidentFeature[]
  selectedId: string | null
  onSelectIncident: (id: string) => void
}

interface DetailPanelProps {
  collapsed: boolean
  onToggle: () => void
  feature: AnyMapFeature | null
  cadVectorFeature: CadVectorFeature | null
  cadAsset: CadBlueprintAsset | null
  cadEditMode: boolean
  onToggleCadEdit: () => void
  positionUpdateTargetId: string | null
  onStartCadVectorPositionUpdate: (feature: CadVectorFeature) => void
  onCancelCadVectorPositionUpdate?: () => void
  onOpenUpdate: (feature: AssetFeature) => void
  onOpenIncident: (target: IncidentReportTarget) => void
  onTransitionIncident: (id: string, status: IncidentWorkflowStatus, note: string) => Promise<void>
  onAssignIncident: (id: string, assignee: string, note: string) => Promise<void>
  onEscalateIncident: (id: string, note: string) => Promise<void>
  onAddIncidentComment: (id: string, content: string) => Promise<void>
  onLoadIncidentAssignees: () => Promise<IncidentAssignee[]>
  onLoadIncidentAssets: (id: string) => Promise<IncidentLinkedAsset[]>
  onUpdateIncidentAssets: (id: string, assetIds: string[], note: string) => Promise<void>
  onLoadIncidentHistory: (id: string) => Promise<IncidentHistoryItem[]>
  onLoadIncidentAttachments: (id: string) => Promise<IncidentAttachment[]>
  onUploadIncidentAttachment: (id: string, file: File) => Promise<IncidentAttachment>
  canAssignIncident: boolean
  availableAssets: AssetFeature[]
}

interface MapPanelProps {
  data: LayerDataState
  visibleLayers: LayerVisibilityState
  selectedFeatureId: string | null
  selectedPoint: [number, number] | null
  onSelectFeature: (id: string, clickedPoint?: [number, number]) => void
  onZoomToFeature: (id: string) => void
  flyToRequest: FlyToRequest | null
  onFlyHandled: () => void
  mapVersion: number
  fitNetworkVersion: number
  onFitNetwork: () => void
  viewportLoading: boolean
  viewportTruncated: boolean
  viewportError: string | null
  onViewportChange: (bbox: [number, number, number, number], zoom: number) => void
  geographicCadVisible: boolean
  geographicCadFocus: [number, number] | null
  onGeographicCadVisibleChange: (visible: boolean) => void
  focusEnabled: boolean
  projectFeatures: AnyMapFeature[]
  onOpenSettings: () => void
}

interface ToastState {
  id: number
  title: string
  message?: string
  tone?: ToastTone
  featureId?: string
  targetView?: ViewMode
  actionLabel?: string
}

function incidentStatusBadgeClass(status: IncidentWorkflowStatus): string {
  return `status-chip ${getIncidentStatusMeta(status).className}`
}

function severityBadgeClass(severity: IncidentSeverity): string {
  return `status-chip ${getIncidentSeverityMeta(severity).className}`
}

const CAD_VECTOR_GROUP_META: Record<
  CadVectorGroupKey,
  { label: string; description: string; defaultExpanded: boolean }
> = {
  curatedMainWorks: {
    label: 'Công trình chính chuẩn hóa',
    description: '5 đối tượng nghiệp vụ chính theo yêu cầu hướng dẫn.',
    defaultExpanded: true,
  },
  htcnContext: {
    label: 'HTCN PMV tham chiếu',
    description: 'Dữ liệu HTCN PMV đầy đủ, chỉ dùng làm nền tham chiếu mờ.',
    defaultExpanded: false,
  },
  layoutArtifact: {
    label: 'Dữ liệu layout/khung bản vẽ',
    description: 'Khung giấy, title block, viewport và bảng chú thích CAD.',
    defaultExpanded: false,
  },
  waterPlants: {
    label: 'Nhà máy nước',
    description: 'Nhà máy nước trong danh sách công trình chính chuẩn hóa.',
    defaultExpanded: true,
  },
  rawWaterLakes: {
    label: 'Hồ nước thô',
    description: 'Hồ nước thô 7ha, 13ha trong danh sách chuẩn hóa.',
    defaultExpanded: true,
  },
  irrigation: {
    label: 'Hệ thống kênh thủy lợi',
    description: 'Kênh, vùng và điểm thủy lợi từ bản đồ khu tưới.',
    defaultExpanded: true,
  },
  pipeline: {
    label: 'Tuyến ống cấp nước',
    description: 'Các tuyến ống chính và nhánh từ layer Pipe/ống.',
    defaultExpanded: true,
  },
  diameterLabels: {
    label: 'Nhãn đường kính ống',
    description: 'OD90, OD160, OD315, OD630 và các nhãn Diameter_Text.',
    defaultExpanded: false,
  },
  boundary: {
    label: 'Ranh giới/khu vực',
    description: 'Ranh giới hành chính, vùng dân cư, vùng cấp nước.',
    defaultExpanded: false,
  },
  background: {
    label: 'Đường giao thông/nền bản đồ',
    description: 'Đường, cầu cống và lớp nền CAD hỗ trợ đọc bản vẽ.',
    defaultExpanded: false,
  },
  unclassified: {
    label: 'Layer chưa phân loại',
    description: 'Các layer CAD còn lại, mặc định giảm rối bản đồ.',
    defaultExpanded: false,
  },
}

const DEFAULT_CAD_LABEL_OPTIONS: CadLabelVisibilityOptions = {
  showMainWorkLabels: true,
  showDiameterLabels: false,
  showIrrigationLabels: false,
  showLocationLabels: false,
  showAllLabels: false,
  hideCorruptedText: true,
}

const viewPresets: Record<CadVectorViewPresetKey, CadVectorViewPresetConfig> = {
  overview: {
    key: 'overview',
    label: 'Tổng quan',
    description: 'Đủ 3 nhóm chính: nhà máy nước, hồ nước thô và kênh thủy lợi.',
    category: 'all',
    visibleBusinessLayers: {
      baseCad: true,
      curatedMainWorks: true,
      pipelines: true,
      irrigation: true,
      boundary: true,
      background: true,
    },
    visibleRawGroups: {
      htcnContext: false,
      layoutArtifacts: false,
      unknown: false,
    },
    showLayoutArtifacts: false,
    showCadLabels: false,
    showDiameterLabels: false,
    showUnknown: false,
    fitStrategy: 'overview',
  },
  water_plants: {
    key: 'water_plants',
    label: 'Nhà máy nước',
    description: 'NMN Hòa Khánh Tây và NMN Đức Hòa 3, có nền CAD/ống tham chiếu.',
    category: 'water_plants',
    visibleBusinessLayers: {
      baseCad: true,
      curatedMainWorks: true,
      pipelines: true,
      irrigation: false,
      boundary: true,
      background: true,
    },
    visibleRawGroups: {
      htcnContext: false,
      layoutArtifacts: false,
      unknown: false,
    },
    showLayoutArtifacts: false,
    showCadLabels: false,
    showDiameterLabels: false,
    showUnknown: false,
    fitStrategy: 'water_plants',
  },
  raw_water_lakes: {
    key: 'raw_water_lakes',
    label: 'Hồ nước thô',
    description: 'Hồ 7ha xã Hậu Nghĩa và hồ 13ha xã Mỹ Hạnh.',
    category: 'raw_water_lakes',
    visibleBusinessLayers: {
      baseCad: true,
      curatedMainWorks: true,
      pipelines: true,
      irrigation: true,
      boundary: true,
      background: true,
    },
    visibleRawGroups: {
      htcnContext: false,
      layoutArtifacts: false,
      unknown: false,
    },
    showLayoutArtifacts: false,
    showCadLabels: false,
    showDiameterLabels: false,
    showUnknown: false,
    fitStrategy: 'raw_water_lakes',
  },
  irrigation_system: {
    key: 'irrigation_system',
    label: 'Kênh thủy lợi',
    description: 'Hệ thống kênh thủy lợi từ bản vẽ khu tưới.',
    category: 'irrigation_system',
    visibleBusinessLayers: {
      baseCad: true,
      curatedMainWorks: false,
      pipelines: false,
      irrigation: true,
      boundary: true,
      background: true,
    },
    visibleRawGroups: {
      htcnContext: false,
      layoutArtifacts: false,
      unknown: false,
    },
    showLayoutArtifacts: false,
    showCadLabels: false,
    showDiameterLabels: false,
    showUnknown: false,
    fitStrategy: 'irrigation_system',
  },
}

const CAD_VECTOR_VIEW_PRESETS = Object.values(viewPresets)

function classifyCadVectorLayerGroup(layer: CadVectorLayerIndexItem): CadVectorGroupKey {
  const layerName = layer.layerName.toUpperCase()
  const inferredType = layer.inferredType
  const typeCounts = layer.typeCounts ?? {}
  const sourceGroup = layer.sourceGroup ?? layer.sourceGroups?.[0]
  const paperOnly = (layer.cadSpaceCounts?.paper ?? 0) > 0 && (layer.cadSpaceCounts?.model ?? 0) === 0

  if (inferredType === 'layout_artifact' || typeCounts.layout_artifact) {
    return 'layoutArtifact'
  }

  if (sourceGroup === 'irrigation' || typeCounts.irrigation_canal || typeCounts.irrigation_area || typeCounts.irrigation_point || typeCounts.irrigation_label) {
    return 'irrigation'
  }

  if (sourceGroup === 'main_works') {
    return 'htcnContext'
  }

  if (inferredType === 'water_plant' || typeCounts.water_plant) {
    return 'waterPlants'
  }

  if (inferredType === 'raw_water_lake' || typeCounts.raw_water_lake) {
    return 'rawWaterLakes'
  }

  if (inferredType === 'main_work_candidate' || typeCounts.main_work_candidate) {
    return 'htcnContext'
  }

  if (
    inferredType === 'pipe_diameter_label' ||
    typeCounts.pipe_diameter_label ||
    layerName.includes('DIAMETER_TEXT') ||
    /\bOD\d+|\bD\d+/.test(layerName)
  ) {
    return 'diameterLabels'
  }

  if (inferredType === 'location_label' || layerName.includes('CNTV-TEXT')) {
    return 'unclassified'
  }

  if (paperOnly) {
    return 'layoutArtifact'
  }

  if (
    inferredType === 'pipeline' ||
    typeCounts.pipeline ||
    layerName.includes('PIPE') ||
    /(^|[^A-Z0-9])ONG([^A-Z0-9]|$)/.test(layerName) ||
    layerName.includes('TUYEN ONG')
  ) {
    return 'pipeline'
  }

  if (
    inferredType === 'canal' ||
    typeCounts.canal ||
    layerName.includes('SONG') ||
    /(^|[^A-Z0-9])HO([^A-Z0-9]|$)/.test(layerName) ||
    layerName.includes('KENH') ||
    layerName.includes('THUY')
  ) {
    return 'irrigation'
  }

  if (
    layerName.includes('DUONG') ||
    layerName.includes('NEN') ||
    layerName.includes('CAU') ||
    layerName.includes('CONG') ||
    layerName.startsWith('XR_NEN')
  ) {
    return 'background'
  }

  if (
    inferredType === 'boundary' ||
    inferredType === 'supply_zone' ||
    inferredType === 'cad_polygon' ||
    layerName.includes('RANH') ||
    layerName.includes('BOUNDARY') ||
    layerName.includes('VUNG') ||
    layerName.includes('KHU')
  ) {
    return 'boundary'
  }

  return 'unclassified'
}

function buildCadVectorLayerGroups(layerIndex: CadVectorLayerIndexItem[]): CadVectorLayerGroup[] {
  const groups = new Map<CadVectorGroupKey, CadVectorLayerIndexItem[]>()

  for (const layer of layerIndex) {
    const groupKey = classifyCadVectorLayerGroup(layer)
    groups.set(groupKey, [...(groups.get(groupKey) ?? []), layer])
  }

  return (Object.keys(CAD_VECTOR_GROUP_META) as CadVectorGroupKey[]).map((key) => {
    const layers = groups.get(key) ?? []
    const meta = CAD_VECTOR_GROUP_META[key]

    return {
      key,
      label: meta.label,
      description: meta.description,
      defaultExpanded: meta.defaultExpanded,
      featureCount: layers.reduce((sum, layer) => sum + layer.featureCount, 0),
      layers,
    }
  })
}

function getCadVectorLayerCount(layerIndex: CadVectorLayerIndexItem[]): number {
  return layerIndex.filter((layer) => layer.featureCount > 0).length
}

function isCadVectorTextFeature(feature: CadVectorFeature): boolean {
  return isCadTextFeature(feature)
}

function isLayoutArtifactFeature(feature: CadVectorFeature): boolean {
  const type = String(feature.properties.type)
  return (
    type === 'layout_artifact' ||
    type === 'layout_frame' ||
    type === 'cad_layout_artifact' ||
    feature.properties.layoutArtifact === true ||
    feature.properties.isLayoutArtifact === true
  )
}

function isGroupVisibleForPreset(preset: CadVectorViewPresetKey, groupKey: CadVectorGroupKey): boolean {
  const config = viewPresets[preset]

  switch (groupKey) {
    case 'curatedMainWorks':
    case 'waterPlants':
    case 'rawWaterLakes':
      return config.visibleBusinessLayers.curatedMainWorks
    case 'pipeline':
      return config.visibleBusinessLayers.pipelines
    case 'irrigation':
      return config.visibleBusinessLayers.irrigation
    case 'boundary':
      return config.visibleBusinessLayers.boundary
    case 'background':
      return config.visibleBusinessLayers.background
    case 'diameterLabels':
      return config.showDiameterLabels
    case 'htcnContext':
      return config.visibleRawGroups.htcnContext
    case 'layoutArtifact':
      return config.showLayoutArtifacts
    case 'unclassified':
      return config.showUnknown
  }
}

function getLabelOptionsForPreset(preset: CadVectorViewPresetKey): CadLabelVisibilityOptions {
  const config = viewPresets[preset]

  return {
    showMainWorkLabels: true,
    showDiameterLabels: config.showDiameterLabels,
    showIrrigationLabels: config.showCadLabels,
    showLocationLabels: config.showCadLabels,
    showAllLabels: config.showCadLabels,
    hideCorruptedText: true,
  }
}

function createCadVectorLayerVisibility(
  layerIndex: CadVectorLayerIndexItem[],
  preset: CadVectorViewPresetKey,
): Record<string, boolean> {
  const config = viewPresets[preset]
  const next: Record<string, boolean> = {
    [CAD_BASE_LAYER_KEY]: config.visibleBusinessLayers.baseCad,
    [CAD_HTCN_CONTEXT_LAYER_KEY]: config.visibleRawGroups.htcnContext,
    [CAD_CURATED_MAIN_WORKS_LAYER_KEY]: config.visibleBusinessLayers.curatedMainWorks,
    [CAD_LAYOUT_ARTIFACT_LAYER_KEY]: config.showLayoutArtifacts,
  }

  for (const layer of layerIndex) {
    const groupKey = classifyCadVectorLayerGroup(layer)
    next[layer.layerKey ?? layer.layerName] = isGroupVisibleForPreset(preset, groupKey)
  }

  return next
}

function calculateCadVectorLineLength(feature: CadVectorFeature): number {
  if (!['LineString', 'MultiLineString'].includes(feature.geometry.type) || !('coordinates' in feature.geometry)) {
    return 0
  }

  const lineLength = (coordinates: unknown): number => {
    if (!Array.isArray(coordinates)) {
      return 0
    }

    let length = 0
    for (let index = 1; index < coordinates.length; index += 1) {
      const previous = coordinates[index - 1]
      const current = coordinates[index]
      if (
        Array.isArray(previous) &&
        Array.isArray(current) &&
        typeof previous[0] === 'number' &&
        typeof previous[1] === 'number' &&
        typeof current[0] === 'number' &&
        typeof current[1] === 'number'
      ) {
        length += Math.hypot(current[0] - previous[0], current[1] - previous[1])
      }
    }

    return length
  }

  if (feature.geometry.type === 'LineString') {
    return lineLength(feature.geometry.coordinates)
  }

  return (feature.geometry.coordinates as unknown[]).reduce<number>((sum, line) => sum + lineLength(line), 0)
}

function calculateCadVectorTotalLineLength(data: CadVectorData | null): number {
  const lineFeatures =
    data?.lines?.features ??
    data?.entities?.features.filter((feature) =>
      ['LineString', 'MultiLineString'].includes(feature.geometry.type),
    ) ??
    []

  return lineFeatures.reduce((sum, feature) => sum + calculateCadVectorLineLength(feature), 0)
}

function loadCadAssetsFromStorage(): CadBlueprintAsset[] {
  try {
    const stored = localStorage.getItem(CAD_ASSET_STORAGE_KEY)
    if (!stored) {
      return cadBlueprintAssets
    }

    const parsed = JSON.parse(stored) as CadBlueprintAsset[]
    const storedById = new Map(parsed.map((asset) => [asset.id, asset]))

    return cadBlueprintAssets.map((asset) => ({
      ...asset,
      ...storedById.get(asset.id),
    }))
  } catch {
    return cadBlueprintAssets
  }
}

function loadCuratedMainWorksFromStorage(): CuratedMainWork[] {
  try {
    const stored = localStorage.getItem(CAD_CURATED_WORKS_STORAGE_KEY)
    if (!stored) {
      return CURATED_MAIN_WORKS
    }

    const parsed = JSON.parse(stored) as CuratedMainWork[]
    const storedById = new Map(parsed.map((work) => [work.id, work]))

    return CURATED_MAIN_WORKS.map((work) => {
      const storedWork = storedById.get(work.id)

      if (!storedWork?.manuallyPositioned) {
        return work
      }

      return {
        ...work,
        ...storedWork,
        notes: storedWork.notes ?? work.notes,
      }
    })
  } catch {
    return CURATED_MAIN_WORKS
  }
}

function walkCadCoordinates(coordinates: unknown, visitor: (x: number, y: number) => void) {
  if (!Array.isArray(coordinates)) {
    return
  }

  if (typeof coordinates[0] === 'number' && typeof coordinates[1] === 'number') {
    visitor(coordinates[0], coordinates[1])
    return
  }

  for (const child of coordinates) {
    walkCadCoordinates(child, visitor)
  }
}

function getCadVectorFeatureCadCenter(feature: CadVectorFeature): [number, number] | null {
  if (!('coordinates' in feature.geometry)) {
    return null
  }

  const bounds = {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  }

  walkCadCoordinates(feature.geometry.coordinates, (x, y) => {
    bounds.minX = Math.min(bounds.minX, x)
    bounds.minY = Math.min(bounds.minY, y)
    bounds.maxX = Math.max(bounds.maxX, x)
    bounds.maxY = Math.max(bounds.maxY, y)
  })

  if (!Number.isFinite(bounds.minX) || !Number.isFinite(bounds.minY)) {
    return null
  }

  return [
    Math.round(((bounds.minX + bounds.maxX) / 2) * 1000) / 1000,
    Math.round(((bounds.minY + bounds.maxY) / 2) * 1000) / 1000,
  ]
}

function getCadVectorFeatureSearchText(feature: CadVectorFeature): string {
  return normalizeSearchText(
    [
      feature.properties.id,
      feature.properties.name,
      feature.properties.displayName,
      feature.properties.Text,
      feature.properties.originalText,
      feature.properties.normalizedText,
      feature.properties.cadLayer,
      feature.properties.sourceName,
      feature.properties.originalFile,
      feature.properties.type,
    ]
      .filter(Boolean)
      .join(' '),
  )
}

function inferCuratedMainWorkPosition(
  work: CuratedMainWork,
  cadVectorData: CadVectorData | null,
): [number, number] | undefined {
  const features = cadVectorData?.entities?.features ?? []

  const targetText = normalizeSearchText(`${work.displayName} ${work.name}`)
  const candidates = features
    .filter((feature) => feature.properties.sourceGroup === 'main_works')
    .filter((feature) => feature.properties.type === work.type)
    .map((feature) => ({ feature, text: getCadVectorFeatureSearchText(feature) }))

  const matched =
    candidates.find(({ text }) => work.id.includes('hoa-khanh') && text.includes('hoa khanh')) ??
    candidates.find(({ text }) => work.id.includes('duc-hoa-3') && text.includes('duc hoa 3')) ??
    candidates.find(({ text }) => work.id.includes('13ha') && text.includes('13ha')) ??
    candidates.find(({ text }) => work.id.includes('7ha') && text.includes('7ha')) ??
    candidates.find(({ text }) =>
      targetText
        .split(' ')
        .filter((token) => token.length >= 3)
        .every((token) => text.includes(token)),
    )

  return matched ? getCadVectorFeatureCadCenter(matched.feature) ?? undefined : undefined
}

function resolveCuratedMainWorks(
  works: CuratedMainWork[],
  cadVectorData: CadVectorData | null,
): CuratedMainWork[] {
  return works.map((work) => {
    const inferredPosition = work.cadPosition ?? inferCuratedMainWorkPosition(work, cadVectorData)

    return {
      ...work,
      cadPosition: inferredPosition,
      status: inferredPosition ? 'positioned' : 'needs_position',
    }
  })
}

function curatedWorkTypeToCadVectorType(work: CuratedMainWork): CadVectorType {
  return work.type
}

function buildCuratedMainWorkFeature(work: CuratedMainWork): CadVectorFeature | null {
  if (!work.cadPosition) {
    return null
  }

  const sourceGroup = 'main_works'
  const cadType = curatedWorkTypeToCadVectorType(work)

  return {
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates: work.cadPosition,
    },
    properties: {
      id: work.id,
      name: work.displayName,
      displayName: work.displayName,
      type: cadType,
      status: work.status,
      source: work.source,
      sourceFormat: 'DWG -> DXF -> QGIS -> GeoJSON -> curated WebGIS',
      sourceGroup,
      sourceName: work.source,
      businessGroup: 'Công trình chính chuẩn hóa',
      layerKey: CAD_CURATED_MAIN_WORKS_LAYER_KEY,
      cadLayer: 'Công trình chính chuẩn hóa',
      cadEntityType: 'CURATED_POINT',
      geometryType: 'Point',
      description: work.description,
      originalFile: work.source,
      cadSpace: 'model',
      Text: work.displayName,
      originalText: work.displayName,
      normalizedText: work.name,
      EntityHandle: work.id,
      curatedMainWork: true,
      curatedMainWorkId: work.id,
      manuallyPositioned: work.manuallyPositioned,
      notes: work.notes,
    },
  }
}

function buildCuratedMainWorkCollection(works: CuratedMainWork[]): CadVectorFeature[] {
  return works
    .map(buildCuratedMainWorkFeature)
    .filter((feature): feature is CadVectorFeature => Boolean(feature))
}

function mergeCadVectorDataWithCurated(
  cadVectorData: CadVectorData | null,
  curatedFeatures: CadVectorFeature[],
): CadVectorData | null {
  if (!cadVectorData?.entities) {
    return cadVectorData
  }

  const curatedIds = new Set(curatedFeatures.map((feature) => feature.properties.id))
  const rawFeatures = cadVectorData.entities.features.filter((feature) => !curatedIds.has(feature.properties.id))

  return {
    ...cadVectorData,
    entities: {
      ...cadVectorData.entities,
      features: [...rawFeatures, ...curatedFeatures],
    },
  }
}

function getAppCadFeatureBounds(feature: CadVectorFeature): {
  minX: number
  minY: number
  maxX: number
  maxY: number
  pointCount: number
} | null {
  if (!('coordinates' in feature.geometry)) {
    return null
  }

  const bounds = {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
    pointCount: 0,
  }

  walkCadCoordinates(feature.geometry.coordinates, (x, y) => {
    bounds.minX = Math.min(bounds.minX, x)
    bounds.minY = Math.min(bounds.minY, y)
    bounds.maxX = Math.max(bounds.maxX, x)
    bounds.maxY = Math.max(bounds.maxY, y)
    bounds.pointCount += 1
  })

  return Number.isFinite(bounds.minX) && Number.isFinite(bounds.minY) ? bounds : null
}

function isLikelyCadLayoutArtifactForView(feature: CadVectorFeature, cadVectorData: CadVectorData | null): boolean {
  if (isLayoutArtifactFeature(feature)) {
    return true
  }

  const haystack = normalizeSearchText(
    [
      feature.properties.cadLayer,
      feature.properties.name,
      feature.properties.Text,
      feature.properties.originalText,
      feature.properties.cadSpace,
      feature.properties.PaperSpace,
    ]
      .filter(Boolean)
      .join(' '),
  )
  const layoutTerms = [
    'khung',
    'frame',
    'layout',
    'title',
    'legend',
    'chu thich',
    'chú thích',
    'bang',
    'bảng',
    'viewport',
    'paper',
    'border',
  ]

  if (feature.properties.cadSpace === 'paper' || layoutTerms.some((term) => haystack.includes(normalizeSearchText(term)))) {
    return true
  }

  if (feature.properties.sourceGroup !== 'main_works' && feature.properties.sourceGroup !== 'irrigation') {
    return false
  }

  if (!['LineString', 'MultiLineString', 'Polygon', 'MultiPolygon'].includes(feature.geometry.type)) {
    return false
  }

  const mapBounds = cadVectorData?.metadata?.normalizedBounds
  const featureBounds = getAppCadFeatureBounds(feature)
  if (!mapBounds || !featureBounds) {
    return false
  }

  const mapWidth = Math.max(mapBounds.maxX - mapBounds.minX, 1)
  const mapHeight = Math.max(mapBounds.maxY - mapBounds.minY, 1)
  const widthRatio = (featureBounds.maxX - featureBounds.minX) / mapWidth
  const heightRatio = (featureBounds.maxY - featureBounds.minY) / mapHeight

  return featureBounds.pointCount <= 120 && (widthRatio >= 0.4 || heightRatio >= 0.4)
}

function isFloatingIrrigationAnnotationFeature(feature: CadVectorFeature): boolean {
  if (feature.properties.sourceGroup !== 'irrigation') {
    return false
  }

  const layerName = normalizeSearchText(feature.properties.cadLayer)
  if (['ghichu', 'ghi chu', 'ky hieu', 'defpoints'].some((term) => layerName.includes(term))) {
    return true
  }

  const bounds = getAppCadFeatureBounds(feature)
  if (!bounds || !['LineString', 'MultiLineString'].includes(feature.geometry.type)) {
    return false
  }

  const centerX = (bounds.minX + bounds.maxX) / 2
  const centerY = (bounds.minY + bounds.maxY) / 2
  const width = bounds.maxX - bounds.minX
  const height = bounds.maxY - bounds.minY
  const isSmallDetachedStroke = width <= 1800 && height <= 900 && bounds.pointCount <= 12
  const inUpperAnnotationStrip = centerX >= 569000 && centerY >= 1211800

  return inUpperAnnotationStrip && isSmallDetachedStroke && !layerName.includes('duongchinh')
}

function isUpperDetachedCadScratchFeature(feature: CadVectorFeature): boolean {
  if (!['LineString', 'MultiLineString'].includes(feature.geometry.type)) {
    return false
  }

  const bounds = getAppCadFeatureBounds(feature)
  if (!bounds) {
    return false
  }

  const centerX = (bounds.minX + bounds.maxX) / 2
  const centerY = (bounds.minY + bounds.maxY) / 2
  const width = bounds.maxX - bounds.minX
  const height = bounds.maxY - bounds.minY
  const layerName = normalizeSearchText(feature.properties.cadLayer)
  const isUpperLooseStroke = centerX >= 577000 && centerX <= 584500 && centerY >= 1212500 && centerY <= 1214300
  const isSmallStroke = width <= 1900 && height <= 260 && bounds.pointCount <= 10
  const isKnownAnnotationLayer = ['ghichu', 'ghi chu', 'ky hieu', 'defpoints'].some((term) => layerName.includes(term))

  return isUpperLooseStroke && (isSmallStroke || isKnownAnnotationLayer)
}

function isPrimaryCadVectorFeature(feature: CadVectorFeature, cadVectorData: CadVectorData | null): boolean {
  if (feature.properties.curatedMainWork === true) {
    return true
  }

  if (isLikelyCadLayoutArtifactForView(feature, cadVectorData)) {
    return false
  }

  if (isFloatingIrrigationAnnotationFeature(feature)) {
    return false
  }

  if (isUpperDetachedCadScratchFeature(feature)) {
    return false
  }

  if (feature.properties.sourceGroup === 'main_works') {
    return false
  }

  if (feature.properties.type === 'unknown') {
    return false
  }

  if (
    isCadVectorTextFeature(feature) &&
    feature.properties.type !== 'pipe_diameter_label' &&
    feature.properties.type !== 'water_plant' &&
    feature.properties.type !== 'raw_water_lake'
  ) {
    return false
  }

  return true
}

function filterCadVectorDataForView(
  cadVectorData: CadVectorData | null,
  viewKey: CadVectorViewPresetKey,
): CadVectorData | null {
  if (!cadVectorData?.entities) {
    return cadVectorData
  }

  void viewKey
  const primaryFeatures = cadVectorData.entities.features.filter((feature) =>
    isPrimaryCadVectorFeature(feature, cadVectorData),
  )

  return {
    ...cadVectorData,
    entities: {
      ...cadVectorData.entities,
      features: primaryFeatures,
    },
    hasCadVectorData: cadVectorData.hasCadVectorData,
  }
}

function applyFeatureStyle(
  layerKey: LayerKey,
  selected: boolean,
  hovered: boolean,
): {
  color: string
  weight: number
  fillOpacity: number
  opacity: number
  fillColor: string
  dashArray?: string
} {
  const base = LAYER_COLORS[layerKey]
  const color = selected ? '#f59e0b' : base
  const weight = selected ? 6 : hovered ? 4.5 : 3
  const fillOpacity =
    layerKey === 'boundaries' ? 0.04 : selected ? 0.35 : hovered ? 0.28 : 0.18
  const opacity = selected ? 1 : hovered ? 0.92 : 0.78

  return {
    color,
    weight,
    fillOpacity,
    opacity,
    fillColor: color,
    dashArray: layerKey === 'boundaries' ? '6 6' : undefined,
  }
}

const SELECTED_POINT_ICON = divIcon({
  className: 'selected-asset-target-pin',
  html: `<div style="position:relative;width:34px;height:34px;display:flex;align-items:center;justify-content:center;pointer-events:none;">
    <span style="position:absolute;inset:0;border-radius:9999px;background:rgba(245,158,11,0.28);border:2px solid #f59e0b;animation:ping 1.5s cubic-bezier(0,0,0.2,1) infinite;"></span>
    <span style="position:relative;width:14px;height:14px;border-radius:9999px;background:#f59e0b;border:2.5px solid #ffffff;box-shadow:0 2px 8px rgba(15,23,42,0.45);"></span>
  </div>`,
  iconSize: [34, 34],
  iconAnchor: [17, 17],
})

function MapFlyController({ request, onHandled }: { request: FlyToRequest | null; onHandled: () => void }) {
  const map = useMap()

  useEffect(() => {
    if (!request) {
      return
    }

    const bounds = getFeatureBounds(request.feature)

    if (bounds) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: request.zoom ?? 16 })
    } else {
      const center = getFeatureCenter(request.feature)
      map.flyTo(center, request.zoom ?? 16, { duration: 1.1 })
    }

    onHandled()
  }, [map, onHandled, request])

  return null
}

function MapDataBoundsController({ data, fitVersion = 0 }: { data: LayerDataState; fitVersion?: number }) {
  const map = useMap()
  const lastFitVersion = useRef(-1)

  useEffect(() => {
    if (lastFitVersion.current === fitVersion) return
    const bounds = flattenLayerData(data)
      .map(({ feature }) => getFeatureBounds(feature))
      .filter((item): item is [[number, number], [number, number]] => Boolean(item))

    if (!bounds.length) {
      return
    }

    const minLat = Math.min(...bounds.map((item) => item[0][0]))
    const minLng = Math.min(...bounds.map((item) => item[0][1]))
    const maxLat = Math.max(...bounds.map((item) => item[1][0]))
    const maxLng = Math.max(...bounds.map((item) => item[1][1]))

    map.fitBounds(
      [
        [minLat, minLng],
        [maxLat, maxLng],
      ],
      { padding: [36, 36], maxZoom: 15, animate: fitVersion > 0 },
    )
    lastFitVersion.current = fitVersion
  }, [data, fitVersion, map])

  return null
}

const EMPTY_FEATURE_COLLECTION = { type: 'FeatureCollection' as const, features: [] as AnyMapFeature[] }

function RenderFeatureLayer({
  layerKey,
  features,
  selectedFeatureId,
  onSelectFeature,
}: {
  layerKey: LayerKey
  features: AnyMapFeature[]
  selectedFeatureId: string | null
  onSelectFeature: (id: string, clickedPoint?: [number, number]) => void
}) {
  const geoJsonRef = useRef<LeafletGeoJSON>(null)
  const selectedIdRef = useRef<string | null>(selectedFeatureId)
  const onSelectRef = useRef(onSelectFeature)

  useEffect(() => {
    onSelectRef.current = onSelectFeature
  }, [onSelectFeature])

  const collection = useMemo(
    () => ({ type: 'FeatureCollection' as const, features }),
    [features],
  )
  const styleFeature = useCallback((feature?: Feature) => {
    const featureId = (feature as AnyMapFeature | undefined)?.properties?.id
    const selected = Boolean(featureId && featureId === selectedIdRef.current)
    const style = applyFeatureStyle(layerKey, selected, false)
    return feature?.geometry?.type === 'Point' ? { ...style, fillOpacity: selected ? 0.95 : 0.76 } : style
  }, [layerKey])

  useEffect(() => {
    const group = geoJsonRef.current
    if (!group) return
    group.clearLayers()
    if (collection.features.length > 0) {
      group.addData(collection)
    }
  }, [collection])

  useEffect(() => {
    selectedIdRef.current = selectedFeatureId
    const group = geoJsonRef.current
    if (!group) return
    group.eachLayer((childLayer) => {
      const feature = (childLayer as Layer & { feature?: AnyMapFeature }).feature
      const featureId = feature?.properties?.id
      if (!featureId || !('setStyle' in childLayer)) return
      const isSelected = featureId === selectedFeatureId
      const style = applyFeatureStyle(layerKey, isSelected, false)
      const isPoint = childLayer instanceof CircleMarker
      ;(childLayer as Path).setStyle(
        isPoint
          ? { ...style, fillOpacity: isSelected ? 0.95 : 0.76 }
          : style,
      )
      if (isPoint) childLayer.setRadius(layerKey === 'labels' ? 5 : isSelected ? 10 : 7)
    })
  }, [layerKey, selectedFeatureId])

  return (
    <GeoJSON
      ref={geoJsonRef}
      data={EMPTY_FEATURE_COLLECTION}
      style={styleFeature}
      pointToLayer={(feature, latlng) => {
        const featureId = (feature as AnyMapFeature).properties?.id
        const isSelected = Boolean(featureId && featureId === selectedIdRef.current)
        const style = applyFeatureStyle(layerKey, isSelected, false)
        const radius = layerKey === 'labels' ? 5 : isSelected ? 10 : 7
        return circleMarker(latlng, {
          ...style,
          radius,
          fillOpacity: isSelected ? 0.95 : 0.76,
        })
      }}
      onEachFeature={(feature, layer: Layer) => {
        const typedFeature = feature as unknown as AnyMapFeature
        const featureId = typedFeature.properties?.id
        const name = typedFeature.properties?.name
        if (name) {
          const label = document.createElement('span')
          label.textContent = name
          layer.bindTooltip(label, {
            sticky: typedFeature.geometry?.type !== 'Point',
            direction: 'top',
            opacity: 0.95,
            permanent: layerKey === 'labels',
          })
        }

        if (!featureId) return

        layer.on({
          click: (event: LeafletMouseEvent) => {
            const point = event.latlng.wrap()
            onSelectRef.current(featureId, [point.lat, point.lng])
          },
          mouseover: () => {
            if (!('setStyle' in layer)) return
            const isSelected = featureId === selectedIdRef.current
            const style = applyFeatureStyle(layerKey, isSelected, true)
            ;(layer as Path).setStyle(
              typedFeature.geometry?.type === 'Point'
                ? { ...style, fillOpacity: isSelected ? 0.95 : 0.85 }
                : style,
            )
          },
          mouseout: () => {
            if (!('setStyle' in layer)) return
            const isSelected = featureId === selectedIdRef.current
            const style = applyFeatureStyle(layerKey, isSelected, false)
            ;(layer as Path).setStyle(
              typedFeature.geometry?.type === 'Point'
                ? { ...style, fillOpacity: isSelected ? 0.95 : 0.76 }
                : style,
            )
          },
        })
      }}
    />
  )
}

const WebGISMapPanel = memo(function WebGISMapPanel({
  data,
  visibleLayers,
  selectedFeatureId,
  selectedPoint,
  onSelectFeature,
  onZoomToFeature,
  flyToRequest,
  onFlyHandled,
  mapVersion,
  fitNetworkVersion,
  onFitNetwork,
  viewportLoading,
  viewportTruncated,
  viewportError,
  onViewportChange,
  geographicCadVisible,
  geographicCadFocus,
  onGeographicCadVisibleChange,
  focusEnabled,
  projectFeatures,
  onOpenSettings,
}: MapPanelProps) {
  const [referenceFeatures, setReferenceFeatures] = useState<AssetFeature[]>([])
  const [showLegend, setShowLegend] = useState(false)
  const onReferenceLoaded = useCallback((features: AssetFeature[]) => setReferenceFeatures(features), [])
  const focusFeatures = useMemo(() => geographicCadVisible
    ? [...projectFeatures, ...referenceFeatures] : projectFeatures,
  [projectFeatures, geographicCadVisible, referenceFeatures])
  const layerData = useMemo(
    () => ({
      waterPlant: data.waterPlant.features,
      rawWaterLakes: data.rawWaterLakes.features,
      pipelines: data.pipelines.features,
      canals: data.canals.features,
      supplyZones: data.supplyZones.features,
      boundaries: data.boundaries.features,
      labels: data.labels.features,
      incidents: data.incidents.features,
    }),
    [data],
  )
  const legendLayers: LayerKey[] = [
    'incidents',
    'waterPlant',
    'rawWaterLakes',
    'pipelines',
    'canals',
    'supplyZones',
  ]

  return (
    <div className="panel relative h-full min-h-[280px] sm:min-h-0 overflow-hidden">
      <div className="absolute bottom-8 left-3 z-[800] flex max-w-[calc(100%-4rem)] flex-col items-start gap-2">
        {showLegend && (
          <div className="w-60 rounded-xl border border-slate-200/95 bg-white/95 p-3 shadow-lg backdrop-blur-sm">
            <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-700">Chú giải ký hiệu</span>
              <button
                type="button"
                onClick={() => setShowLegend(false)}
                aria-label="Đóng chú giải"
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-3.5" />
              </button>
            </div>
            <ul className="space-y-1.5 text-xs">
              {legendLayers.map((key) => (
                <li key={key} className="flex items-center justify-between gap-2 text-slate-700">
                  <span className="flex items-center gap-2 font-medium">
                    <span
                      className={`size-2.5 shrink-0 rounded-full ${key === 'incidents' ? 'ring-2 ring-rose-200' : ''}`}
                      style={{ backgroundColor: LAYER_COLORS[key] }}
                    />
                    {LAYER_LABELS[key]}
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-slate-500">
                    {layerData[key].length}
                  </span>
                </li>
              ))}
              {geographicCadVisible && (
                <li className="flex items-center gap-2 border-t border-slate-100 pt-1.5 font-medium text-amber-800">
                  <span className="h-0.5 w-3.5 shrink-0 border-t-2 border-dashed border-amber-500" />
                  Lớp CAD đối chiếu
                </li>
              )}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onFitNetwork}
            title="Thu phóng bao quát toàn bộ mạng lưới cấp nước"
            className="ghost-btn h-9 border-slate-200/95 bg-white/95 px-3 text-xs font-semibold shadow-sm backdrop-blur-sm"
          >
            <Compass className="mr-1.5 size-3.5 text-water-700" />
            Toàn mạng lưới
          </button>
          {selectedFeatureId && (
            <button
              type="button"
              onClick={() => onZoomToFeature(selectedFeatureId)}
              title="Phóng tới đối tượng đang chọn"
              className="ghost-btn h-9 border-water-200 bg-water-50/95 px-3 text-xs font-semibold text-water-900 shadow-sm backdrop-blur-sm"
            >
              <LocateFixed className="mr-1.5 size-3.5 text-water-700" />
              Tới đang chọn
            </button>
          )}
          <label className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200/95 bg-white/95 px-3 text-xs font-semibold text-slate-700 shadow-sm backdrop-blur-sm hover:bg-slate-50">
            <input
              type="checkbox"
              className="accent-water-600"
              checked={geographicCadVisible}
              onChange={(event) => onGeographicCadVisibleChange(event.target.checked)}
            />
            CAD đối chiếu
          </label>
          <button
            type="button"
            aria-pressed={showLegend}
            onClick={() => setShowLegend((value) => !value)}
            className={`ghost-btn h-9 px-2.5 text-xs font-semibold shadow-sm backdrop-blur-sm ${
              showLegend ? 'border-water-300 bg-water-50 text-water-900' : 'border-slate-200/95 bg-white/95'
            }`}
          >
            <BookOpen className="mr-1.5 size-3.5 text-slate-600" />
            Chú giải
          </button>
        </div>
      </div>

      {(viewportLoading || viewportTruncated) && (
        <div className="absolute bottom-4 left-1/2 z-[800] -translate-x-1/2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 shadow-sm">
          {viewportLoading ? (
            <span className="flex items-center gap-2"><span className="size-2 animate-pulse rounded-full bg-water-500" />Đang cập nhật vùng bản đồ...</span>
          ) : 'Phóng to để xem đầy đủ đối tượng'}
        </div>
      )}

      {viewportError && (
        <div className="absolute bottom-4 left-4 right-4 z-[810] rounded-xl border border-rose-200 bg-white px-3 py-2 text-sm text-rose-700 shadow-sm sm:left-auto sm:max-w-sm">
          <span className="font-semibold">Chưa cập nhật được vùng bản đồ.</span>{' '}
          Dữ liệu gần nhất vẫn được giữ lại; di chuyển bản đồ để thử lại.
        </div>
      )}

      <MapContainer
        key={mapVersion}
        center={BASE_MAP_CENTER}
        zoom={BASE_MAP_ZOOM}
        scrollWheelZoom
        preferCanvas
        zoomControl={false}
        maxZoom={21}
        className="h-full w-full"
      >
        <ZoomControl position="bottomright" />
        <GeographicBaseMap focusEnabled={focusEnabled} onOpenSettings={onOpenSettings} />
        {geographicCadVisible && <GeographicCadOverlay focusPosition={geographicCadFocus} onFeaturesLoaded={onReferenceLoaded} />}
        <GeographicFocusMask features={focusFeatures} enabled={focusEnabled} />
        {MAP_ASSET_LAYER_ORDER.map((layerKey) => visibleLayers[layerKey] && (
          <RenderFeatureLayer
            key={layerKey}
            layerKey={layerKey}
            features={layerData[layerKey]}
            selectedFeatureId={selectedFeatureId}
            onSelectFeature={onSelectFeature}
          />
        ))}
        {visibleLayers.incidents && <IncidentAlertMarkers incidents={layerData.incidents} selectedId={selectedFeatureId} onSelect={onSelectFeature} />}
        {selectedPoint && (
          <Marker position={selectedPoint} icon={SELECTED_POINT_ICON} interactive={false} zIndexOffset={900} />
        )}

        <MapDataBoundsController data={data} fitVersion={fitNetworkVersion} />
        <MapViewportController onViewportChange={onViewportChange} />
        <MapFlyController request={flyToRequest} onHandled={onFlyHandled} />
        <MapResizeController />
      </MapContainer>
    </div>
  )
})

function DashboardCards({ data, mapMode, cadVectorData, curatedMainWorks, cadVectorViewPreset, onQuickJump }: DashboardCardsProps) {
  const stats = useMemo(() => computeDashboardStats(data), [data])
  const openIncidentTotal = useMemo(
    () => data.incidents.features.filter((item) => item.properties.status !== 'resolved').length,
    [data.incidents.features],
  )

  if (mapMode === 'cadVector' && cadVectorData?.hasCadVectorData) {
    const features = cadVectorData.entities?.features ?? []
    const pipelineCount = features.filter((feature) => feature.properties.type === 'pipeline').length
    const irrigationCount = features.filter((feature) => feature.properties.sourceGroup === 'irrigation').length
    const waterPlantCount = features.filter(
      (feature) => feature.properties.curatedMainWork === true && feature.properties.type === 'water_plant',
    ).length
    const rawWaterLakeCount = features.filter(
      (feature) => feature.properties.curatedMainWork === true && feature.properties.type === 'raw_water_lake',
    ).length
    const mainWorksCount = waterPlantCount + rawWaterLakeCount
    const isOverview = cadVectorViewPreset === 'overview'
    const cards = isOverview
      ? [
          {
            label: 'Đối tượng hiển thị',
            value: features.length,
            icon: ListChecks,
            accent: 'text-sky-700',
          },
          {
            label: 'Nhóm dữ liệu',
            value: getCadVectorLayerCount(cadVectorData.layerIndex),
            icon: Layers,
            accent: 'text-indigo-700',
          },
          {
            label: 'Tuyến ống cấp nước',
            value: pipelineCount,
            icon: Route,
            accent: 'text-blue-700',
          },
          {
            label: 'Kênh/thủy lợi',
            value: irrigationCount,
            icon: Waves,
            accent: 'text-green-700',
          },
          {
            label: 'Nhà máy nước',
            value: curatedMainWorks.filter((work) => work.type === 'water_plant').length,
            icon: Factory,
            accent: 'text-emerald-700',
          },
          {
            label: 'Hồ nước thô',
            value: curatedMainWorks.filter((work) => work.type === 'raw_water_lake').length,
            icon: Waves,
            accent: 'text-violet-700',
          },
        ]
      : [
          {
            label: 'Đối tượng hiển thị',
            value: features.length,
            icon: ListChecks,
            accent: 'text-sky-700',
          },
          {
            label: 'Tuyến ống cấp nước',
            value: pipelineCount,
            icon: Route,
            accent: 'text-blue-700',
          },
          {
            label: 'Kênh thủy lợi',
            value: irrigationCount,
            icon: Waves,
            accent: 'text-green-700',
          },
          {
            label: cadVectorViewPreset === 'water_plants' ? 'Nhà máy nước' : 'Hồ nước thô',
            value: cadVectorViewPreset === 'water_plants' ? waterPlantCount : cadVectorViewPreset === 'raw_water_lakes' ? rawWaterLakeCount : mainWorksCount,
            icon: Factory,
            accent: 'text-emerald-700',
          },
        ]

    return (
      <section className={`grid grid-cols-2 gap-3 ${isOverview ? 'lg:grid-cols-6' : 'lg:grid-cols-4'}`}>
        {cards.map((card) => {
          const Icon = card.icon

          return (
            <article key={card.label} className="panel p-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{card.label}</p>
                <Icon className="size-4 text-slate-500" />
              </div>
              <p className="text-xl font-bold text-slate-800">{card.value}</p>
            </article>
          )
        })}
      </section>
    )
  }

  const cards = [
    {
      key: 'all' as const,
      label: 'Toàn mạng lưới',
      value: stats.totalObjects.toLocaleString('vi-VN'),
      hint: 'Thu phóng toàn vùng',
      icon: ListChecks,
      dotClass: 'bg-sky-500',
      toneClass: 'hover:border-sky-300 hover:bg-sky-50/50',
    },
    {
      key: 'waterPlant' as const,
      label: 'Nhà máy nước',
      value: stats.waterPlants,
      hint: 'Bấm để định vị',
      icon: Factory,
      dotClass: 'bg-orange-500',
      toneClass: 'hover:border-orange-300 hover:bg-orange-50/50',
    },
    {
      key: 'rawWaterLakes' as const,
      label: 'Hồ nước thô',
      value: stats.rawWaterLakes,
      hint: 'Bấm để định vị',
      icon: Waves,
      dotClass: 'bg-violet-500',
      toneClass: 'hover:border-violet-300 hover:bg-violet-50/50',
    },
    {
      key: 'pipelines' as const,
      label: 'Tuyến ống & kênh',
      value: `${stats.pipelineLengthKm.toFixed(1)} km`,
      hint: `${stats.pipelineAndCanals} tuyến`,
      icon: Route,
      dotClass: 'bg-blue-600',
      toneClass: 'hover:border-blue-300 hover:bg-blue-50/50',
    },
    {
      key: 'needInspection' as const,
      label: 'Cần kiểm tra',
      value: stats.needInspection,
      hint: 'Lọc điểm cần rà soát',
      icon: Gauge,
      dotClass: 'bg-amber-500',
      toneClass: 'hover:border-amber-300 hover:bg-amber-50/50',
    },
    {
      key: 'openIncidents' as const,
      label: 'Sự cố đang mở',
      value: openIncidentTotal,
      hint: openIncidentTotal > 0 ? 'Bấm tới điểm sự cố' : 'Hệ thống ổn định',
      icon: AlertTriangle,
      dotClass: openIncidentTotal > 0 ? 'bg-rose-600 animate-pulse' : 'bg-emerald-500',
      toneClass: openIncidentTotal > 0
        ? 'border-rose-200/90 bg-rose-50/45 hover:border-rose-300 hover:bg-rose-50/80'
        : 'hover:border-emerald-300 hover:bg-emerald-50/50',
    },
  ]

  return (
    <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6" aria-label="Chỉ số nhanh mạng lưới">
      {cards.map((card) => {
        const Icon = card.icon
        return (
          <button
            key={card.key}
            type="button"
            onClick={() => onQuickJump?.(card.key)}
            title={`${card.label} — ${card.hint}`}
            className={`panel flex items-center justify-between gap-2.5 px-3 py-2 text-left transition ${card.toneClass}`}
          >
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 truncate text-[11px] font-semibold text-slate-500">
                <span className={`size-2 shrink-0 rounded-full ${card.dotClass}`} />
                <span className="truncate">{card.label}</span>
              </p>
              <p className="mt-0.5 text-base font-extrabold leading-tight text-slate-900">{card.value}</p>
            </div>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100/90 text-slate-600">
              <Icon className="size-4" />
            </span>
          </button>
        )
      })}
    </section>
  )
}

function DetailPanel({
  collapsed,
  onToggle,
  feature,
  cadVectorFeature,
  cadAsset,
  cadEditMode,
  onToggleCadEdit,
  positionUpdateTargetId,
  onStartCadVectorPositionUpdate,
  onCancelCadVectorPositionUpdate,
  onOpenUpdate,
  onOpenIncident,
  onTransitionIncident,
  onAssignIncident,
  onEscalateIncident,
  onAddIncidentComment,
  onLoadIncidentAssignees,
  onLoadIncidentAssets,
  onUpdateIncidentAssets,
  onLoadIncidentHistory,
  onLoadIncidentAttachments,
  onUploadIncidentAttachment,
  canAssignIncident,
  availableAssets,
}: DetailPanelProps) {
  if (collapsed || (!feature && !cadVectorFeature && !cadAsset)) return null

  return (
    <>
      <button
        type="button"
        className="fixed inset-0 z-[1150] bg-slate-950/25 md:hidden"
        onClick={onToggle}
        aria-label="Đóng bảng thông tin"
      />
      <aside className={`${cadVectorFeature ? 'cad-selection-panel ' : ''}fixed bottom-[68px] left-3 right-3 z-[1200] h-[min(72vh,680px)] w-auto md:bottom-3 md:left-auto md:right-3 md:top-[92px] md:h-auto md:w-[min(500px,calc(100vw-1.5rem))] lg:relative lg:inset-auto lg:z-auto lg:w-[490px] xl:w-[540px] 2xl:w-[600px] lg:shrink-0`}>
      <div className="panel flex h-full flex-col overflow-hidden rounded-b-none md:rounded-2xl">
        <div className="flex justify-center pb-1 pt-2 md:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-slate-300" />
        </div>
        <div className="flex items-center justify-between border-b border-water-100/80 bg-gradient-to-r from-water-50/75 via-white to-white px-4 pb-3 pt-2 md:py-3">
          <div className="flex items-center gap-2">
            <span className="h-4 w-1 rounded-full bg-water-600" aria-hidden="true" />
            <p className="text-sm font-bold text-water-900">Thông tin chi tiết</p>
          </div>
          <button type="button" onClick={onToggle} aria-label="Đóng thông tin chi tiết" className="ghost-btn h-8 w-8 !px-0">
            <X className="size-4" />
          </button>
        </div>

        {cadVectorFeature ? (
          <CadVectorDetailPanel
            key={cadVectorFeature.properties.id}
            feature={cadVectorFeature}
            positionUpdateTargetId={positionUpdateTargetId}
            onStartPositionUpdate={onStartCadVectorPositionUpdate}
            onCancelPositionUpdate={onCancelCadVectorPositionUpdate}
            onReportIncident={(selectedFeature) => onOpenIncident({ kind: 'cadVector', feature: selectedFeature })}
          />
        ) : cadAsset ? (
          <CadBlueprintDetailPanel
            key={cadAsset.id}
            asset={cadAsset}
            cadEditMode={cadEditMode}
            onToggleCadEdit={onToggleCadEdit}
            onReportIncident={(selectedAsset) => onOpenIncident({ kind: 'cadImage', asset: selectedAsset })}
          />
        ) : !feature ? (
          <div className="p-4 text-sm text-slate-500">Chọn đối tượng trên bản đồ hoặc sidebar để xem chi tiết.</div>
        ) : feature.properties.type === 'incident' ? (
          <Suspense fallback={<LoadingPanel label="Đang mở sự cố..." className="h-full rounded-none border-0 shadow-none" />}>
            <IncidentDetailTabs
              key={feature.properties.id}
              incident={feature as IncidentFeature}
              onTransition={(status, note) => onTransitionIncident(feature.properties.id, status, note)}
              onAssign={(assignee, note) => onAssignIncident(feature.properties.id, assignee, note)}
              onEscalate={(note) => onEscalateIncident(feature.properties.id, note)}
              onComment={(content) => onAddIncidentComment(feature.properties.id, content)}
              onLoadAssignees={onLoadIncidentAssignees}
              onLoadLinkedAssets={onLoadIncidentAssets}
              onUpdateLinkedAssets={(assetIds, note) => onUpdateIncidentAssets(feature.properties.id, assetIds, note)}
              onLoadHistory={onLoadIncidentHistory}
              onLoadAttachments={onLoadIncidentAttachments}
              onUpload={onUploadIncidentAttachment}
              canAssign={canAssignIncident}
              availableAssets={availableAssets}
            />
          </Suspense>
        ) : (
          <Suspense fallback={<LoadingPanel label="Đang mở tài sản..." className="h-full rounded-none border-0 shadow-none" />}>
            <AssetDetailTabs
              key={feature.properties.id}
              asset={feature as AssetFeature}
              onUpdate={onOpenUpdate}
              onReport={(asset) => onOpenIncident({ kind: 'asset', feature: asset })}
            />
          </Suspense>
        )}
      </div>
    </aside>
    </>
  )
}

function IncidentList({ incidents, selectedId, onSelectIncident }: IncidentListProps) {
  return (
    <section className="panel p-4">
      <div className="mb-3 flex items-center gap-2">
        <AlertTriangle className="size-4 text-red-600" />
        <p className="text-sm font-semibold text-slate-800">Module quản lý sự cố</p>
      </div>

      {incidents.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 p-4 text-sm text-slate-500">
          Chưa có sự cố nào trong dữ liệu.
        </div>
      ) : (
        <div className="space-y-2">
          {incidents.map((incident) => {
            const active = selectedId === incident.properties.id

            return (
              <button
                key={incident.properties.id}
                type="button"
                onClick={() => onSelectIncident(incident.properties.id)}
                className={`w-full rounded-xl border p-3 text-left transition ${
                  active ? 'border-red-300 bg-red-50' : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="mb-1 flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-700">
                    {incident.properties.incidentCode} - {incident.properties.name}
                  </p>
                  <span className={severityBadgeClass(incident.properties.severity)}>
                    {getIncidentSeverityMeta(incident.properties.severity).label}
                  </span>
                </div>
                <p className="text-xs text-slate-500">Loại: {formatIncidentType(incident.properties.incidentType)}</p>
                <p className="text-xs text-slate-500">Vị trí: {incident.properties.address}</p>
                <div className="mt-2 inline-flex">
                  <span className={incidentStatusBadgeClass(incident.properties.status)}>
                    {getIncidentStatusMeta(incident.properties.status).label}
                  </span>
                  {incident.properties.overdue && incident.properties.status !== 'resolved' && (
                    <span className="status-chip ml-2 border-rose-200 bg-rose-50 text-rose-700">Quá hạn xử lý</span>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}

function WorkspaceBootstrapState({
  error,
  onRetry,
}: {
  error?: string | null
  onRetry?: () => void
}) {
  return (
    <main className="flex h-full flex-col">
      <div className="panel mx-3 mt-3 flex h-[72px] items-center gap-4 px-5">
        <div className="h-9 w-36 animate-pulse rounded-lg bg-water-100" />
        <div className="ml-auto h-10 w-full max-w-md animate-pulse rounded-xl bg-slate-100" />
      </div>
      <section className="grid min-h-0 flex-1 grid-cols-1 gap-3 p-3 pb-20 pt-2 md:pb-3 lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)_360px]">
        <LoadingPanel label="Đang chuẩn bị bộ lọc..." className="hidden h-full min-h-0 lg:flex" />
        {error ? (
          <RegionError
            title="Bản đồ chưa sẵn sàng"
            message={error}
            onRetry={onRetry}
            className="h-full min-h-[420px]"
          />
        ) : (
          <LoadingPanel label="Đang chuẩn bị bản đồ..." className="h-full min-h-[420px]" />
        )}
        <LoadingPanel label="Đang chuẩn bị thông tin..." className="hidden h-full min-h-0 xl:flex" />
      </section>
    </main>
  )
}

function WebGISDashboardPage() {
  const { configured: authConfigured, user, profile, signOut } = useAuth()
  const {
    data,
    dataSource,
    loading,
    error,
    retry,
    assets,
    incidents,
    addAsset,
    addIncident,
    updateAsset,
    transitionIncident,
    assignIncident,
    addIncidentComment,
    getIncidentHistory,
    getIncidentAttachments,
    uploadIncidentAttachment,
    getIncidentAssignees,
    getIncidentLinkedAssets,
    updateIncidentAssets,
    escalateIncident,
    incidentRealtimeEvent,
    loadAssetsForViewport,
    cacheFeature,
  } = useWebGISData()

  const [activeView, setActiveView] = useState<{ mode: ViewMode; incidentShortcut?: number }>(() => {
    try {
      const saved = sessionStorage.getItem('webgis-view-mode-v1')
      if (saved === 'map' || saved === 'manage' || saved === 'report') return { mode: saved }
    } catch { /* ignore storage errors */ }
    return { mode: 'map' }
  })
  const { mode: viewMode, incidentShortcut } = activeView
  const setViewMode = (mode: ViewMode) => {
    setActiveView((current) => current.mode === mode ? current : { mode })
  }
  useEffect(() => {
    try {
      sessionStorage.setItem('webgis-view-mode-v1', viewMode)
    } catch { /* ignore storage errors */ }
  }, [viewMode])
  const [mapExperience, setMapExperience] = useState<MapExperience>(readMapExperience)
  const [showSettings, setShowSettings] = useState(false)
  const [mapMode, setMapMode] = useState<MapMode>('osm')
  const [geographicCadVisible, setGeographicCadVisible] = useState(false)
  const [geographicCadFocus, setGeographicCadFocus] = useState<[number, number] | null>(null)
  const [cadVectorData, setCadVectorData] = useState<CadVectorData | null>(null)
  const [cadVectorLoading, setCadVectorLoading] = useState(true)
  const [cadVectorVisibleLayers, setCadVectorVisibleLayers] = useState<Record<string, boolean>>({})
  const [cadVectorTypeFilter, setCadVectorTypeFilter] = useState<CadVectorType | 'all'>('all')
    const [cadVectorViewPreset, setCadVectorViewPreset] = useState<CadVectorViewPresetKey>('overview')
    const [cadVectorFitVersion, setCadVectorFitVersion] = useState(0)
    const [fitNetworkVersion, setFitNetworkVersion] = useState(0)
    const quickJumpCursor = useRef<Record<string, number>>({})
  const [cadVectorLabelOptions, setCadVectorLabelOptions] =
    useState<CadLabelVisibilityOptions>(DEFAULT_CAD_LABEL_OPTIONS)
  const [selectedCadVectorFeature, setSelectedCadVectorFeature] = useState<CadVectorFeature | null>(null)
  const [cadVectorFocusVersion, setCadVectorFocusVersion] = useState(0)
  const [selectedLayoutId, setSelectedLayoutId] = useState(CAD_LAYOUT_OPTIONS[0].id)
  const [cadAssets, setCadAssets] = useState<CadBlueprintAsset[]>(loadCadAssetsFromStorage)
  const [curatedMainWorks, setCuratedMainWorks] = useState<CuratedMainWork[]>(loadCuratedMainWorksFromStorage)
  const [positionUpdateTargetId, setPositionUpdateTargetId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedFeatureId, setSelectedFeatureId] = useState<string | null>(null)
  const [selectedMapPoint, setSelectedMapPoint] = useState<{ featureId: string; point: [number, number]; fromClick?: boolean } | null>(null)
  const [selectedCadAssetId, setSelectedCadAssetId] = useState<string | null>(null)
  const [hoveredCadAssetId, setHoveredCadAssetId] = useState<string | null>(null)
  const [cadEditMode, setCadEditMode] = useState(false)
  const [cadImageLoaded, setCadImageLoaded] = useState(false)
  const [statusFilter, setStatusFilter] = useState<'all' | AssetStatus>('all')
  const [flyToRequest, setFlyToRequest] = useState<FlyToRequest | null>(null)
  const [showCreateAsset, setShowCreateAsset] = useState(false)
  const [showCreateIncident, setShowCreateIncident] = useState(false)
  const [incidentAnchor, setIncidentAnchor] = useState<IncidentAnchor | null>(null)
  const [cadReportPosition, setCadReportPosition] = useState<{ featureId: string; position: [number, number] } | null>(null)
  const [editingFeature, setEditingFeature] = useState<AssetFeature | null>(null)
  const [toastQueue, setToastQueue] = useState<ToastState[]>([])
  const [toastPaused, setToastPaused] = useState(false)
  const [viewportAssets, setViewportAssets] = useState<ViewportAssetsResult | null>(null)
  const [viewportLoading, setViewportLoading] = useState(false)
  const [viewportError, setViewportError] = useState<string | null>(null)
  const viewportRequest = useRef(0)
  const toastCounter = useRef(0)
  const realtimeToastHandledKey = useRef('')
  const loginToastShownKey = useRef('')

  const [uiState, setUiState] = useState<StoredUiState>(loadStoredUiState)
  const projectFocusFeatures = useMemo<AnyMapFeature[]>(() => [
    ...assets.filter((asset) => !['label', 'pending_data'].includes(asset.properties.type)),
    ...incidents,
  ], [assets, incidents])
  const openDetailPanel = () => setUiState((prev) => ({ ...prev, collapsedDetail: false, collapsedSidebar: true }))

  useEffect(() => {
    localStorage.setItem(STORAGE_UI_KEY, JSON.stringify(uiState))
  }, [uiState])

  useEffect(() => {
    localStorage.setItem(CAD_ASSET_STORAGE_KEY, JSON.stringify(cadAssets))
  }, [cadAssets])

  useEffect(() => {
    localStorage.setItem(CAD_CURATED_WORKS_STORAGE_KEY, JSON.stringify(curatedMainWorks))
  }, [curatedMainWorks])

  const openIncidentCount = useMemo(
    () => incidents.filter((item) => item.properties.status !== 'resolved').length,
    [incidents],
  )
  const hasUrgentIncident = useMemo(
    () => incidents.some(
      (item) => item.properties.status === 'new' || (item.properties.status !== 'resolved' && Boolean(item.properties.overdue)),
    ),
    [incidents],
  )
  const isDispatchRole = !authConfigured || profile?.role === 'admin' || profile?.role === 'manager'

  const activeToast = toastQueue[0] ?? null
  const enqueueToast = useCallback((toast: Omit<ToastState, 'id'>) => {
    toastCounter.current += 1
    setToastQueue((current) => [...current, { ...toast, id: toastCounter.current }])
  }, [])
  const dismissToast = useCallback(() => {
    setToastPaused(false)
    setToastQueue((current) => current.slice(1))
  }, [])

  useEffect(() => {
    if (!activeToast || toastPaused) return
    const duration = activeToast.tone === 'error' ? 8000 : 6000
    const timeout = window.setTimeout(dismissToast, duration)
    return () => window.clearTimeout(timeout)
  }, [activeToast, dismissToast, toastPaused])

  useEffect(() => {
    if (loading || !data) return
    const sessionKey = `${user?.id ?? 'local'}:${profile?.role ?? 'default'}`
    if (loginToastShownKey.current === sessionKey) return
    loginToastShownKey.current = sessionKey

    const openList = incidents.filter((item) => item.properties.status !== 'resolved')
    if (openList.length === 0) return

    const unassigned = openList.filter(
      (item) => item.properties.status === 'new' && !item.properties.assignedUserId && !item.properties.assignedTo?.trim(),
    )
    const overdue = openList.filter((item) => Boolean(item.properties.overdue))

    if (isDispatchRole) {
      const title = unassigned.length > 0
        ? `Có ${unassigned.length} sự cố chờ phân công`
        : overdue.length > 0
          ? `Có ${overdue.length} sự cố quá hạn xử lý`
          : `Có ${openList.length} sự cố chưa hoàn tất`
      const message = unassigned.length > 0
        ? `Tổng ${openList.length} sự cố đang mở${overdue.length > 0 ? ` (${overdue.length} quá hạn)` : ''}. Bấm để điều phối ngay.`
        : overdue.length > 0
          ? `Tổng ${openList.length} sự cố đang mở cần đôn đốc xử lý.`
          : 'Bấm để theo dõi tiến độ trong Hàng đợi công việc.'
      enqueueToast({
        title,
        message,
        tone: 'error',
        targetView: 'manage',
        actionLabel: 'Mở hàng đợi',
      })
      return
    }

    const displayNameLower = profile?.displayName?.trim().toLowerCase()
    const myAssigned = openList.filter(
      (item) =>
        (user?.id && item.properties.assignedUserId === user.id)
        || (displayNameLower && item.properties.assignedTo?.trim().toLowerCase() === displayNameLower),
    )
    if (myAssigned.length > 0) {
      const first = myAssigned.find((item) => item.properties.overdue)
        ?? myAssigned.find((item) => item.properties.severity === 'high')
        ?? myAssigned[0]
      enqueueToast({
        title: `Bạn có ${myAssigned.length} sự cố cần xử lý`,
        message: `${first.properties.incidentCode} · ${first.properties.name}`,
        tone: 'error',
        featureId: first.properties.id,
        actionLabel: 'Xem chi tiết',
      })
      return
    }

    enqueueToast({
      title: `Có ${openList.length} sự cố đang mở`,
      message: `${unassigned.length > 0 ? `${unassigned.length} sự cố chưa phân công. ` : ''}Bấm để xem danh sách sự cố.`,
      tone: 'error',
      targetView: 'manage',
      actionLabel: 'Xem danh sách',
    })
  }, [data, enqueueToast, incidents, isDispatchRole, loading, profile?.displayName, profile?.role, user?.id])

  useEffect(() => {
    if (!incidentRealtimeEvent) return
    const eventKey = `${incidentRealtimeEvent.id}:${incidentRealtimeEvent.eventType}:${incidentRealtimeEvent.occurredAt}`
    if (eventKey === realtimeToastHandledKey.current) return
    realtimeToastHandledKey.current = eventKey
    if (incidentRealtimeEvent.actorId && incidentRealtimeEvent.actorId === user?.id) return
    const incident = incidents.find((item) => item.properties.id === incidentRealtimeEvent.id)
    const isInsert = incidentRealtimeEvent.eventType === 'INSERT'
    enqueueToast({
      title: isInsert
        ? (isDispatchRole ? 'Sự cố mới cần điều phối' : 'Có sự cố mới được ghi nhận')
        : 'Sự cố vừa được cập nhật',
      message: incident
        ? isInsert
          ? `${incident.properties.incidentCode} · ${incident.properties.name}${incident.properties.address ? ` — ${incident.properties.address}` : ''}`
          : `${incident.properties.incidentCode} · ${getIncidentStatusMeta(incident.properties.status).label}`
        : isInsert
          ? 'Có sự cố mới vừa được ghi nhận. Bấm để xem chi tiết.'
          : 'Danh sách sự cố đã thay đổi',
      tone: isInsert ? 'error' : 'info',
      ...(incidentRealtimeEvent.eventType === 'DELETE' ? {} : { featureId: incidentRealtimeEvent.id }),
    })
  }, [enqueueToast, incidentRealtimeEvent, incidents, isDispatchRole, user?.id])

  // All 1,846 project assets are already loaded in memory (bootstrap limit = 2500).
  // Skip redundant per-pan/zoom viewport refetches & full GeoJSON rebuilds unless the dataset is actually truncated.
  const needsViewportStreaming = dataSource?.mode === 'api' && assets.length >= 2400
  const incidentFormAssets = useMemo(
    () => dataSource?.mode === 'api' ? assets.filter(isServerFeature) : assets,
    [assets, dataSource?.mode],
  )

  const handleViewportChange = useCallback((
    bbox: [number, number, number, number],
    zoom: number,
  ) => {
    if (!needsViewportStreaming) return
    const requestId = ++viewportRequest.current
    setViewportLoading(true)
    setViewportError(null)
    void loadAssetsForViewport(bbox, zoom)
      .then((result) => {
        if (requestId !== viewportRequest.current) return
        setViewportAssets(result)
      })
      .catch(() => {
        // Giữ vùng dữ liệu gần nhất khi kết nối chập chờn.
        if (requestId === viewportRequest.current) {
          setViewportError('Không thể cập nhật dữ liệu trong vùng bản đồ hiện tại')
        }
      })
      .finally(() => {
        if (requestId === viewportRequest.current) setViewportLoading(false)
      })
  }, [loadAssetsForViewport, needsViewportStreaming])

  useEffect(() => {
    if (mapMode !== 'cadVector' || viewMode !== 'map' || cadVectorData) return
    let active = true
    async function loadVectorData() {
      const { loadCadVectorData } = await import('./services/cadVectorDataService')
      const loaded = await loadCadVectorData()
      if (!active) return
      setCadVectorData(loaded)
      setCadVectorVisibleLayers((current) => ({ ...createCadVectorLayerVisibility(loaded.layerIndex, cadVectorViewPreset), ...current }))
      setCadVectorLoading(false)
    }
    void loadVectorData().catch(() => { if (active) setCadVectorLoading(false) })
    return () => { active = false }
  }, [mapMode, viewMode, cadVectorData, cadVectorViewPreset])

  const selectedEnvelope = useMemo(() => {
    if (!data || !selectedFeatureId) {
      return null
    }

    return getFeatureById(data, selectedFeatureId)
  }, [data, selectedFeatureId])

  const osmMapData = useMemo<LayerDataState | null>(() => {
    if (!data || !viewportAssets) return data
    const shouldUseViewportLayer = (key: Exclude<LayerKey, 'incidents'>) =>
      dataSource?.layers[key].source === 'api' || viewportAssets.layers[key].features.length > 0
    return mergeLocalDrafts({
      waterPlant: shouldUseViewportLayer('waterPlant') ? viewportAssets.layers.waterPlant : data.waterPlant,
      rawWaterLakes: shouldUseViewportLayer('rawWaterLakes') ? viewportAssets.layers.rawWaterLakes : data.rawWaterLakes,
      pipelines: shouldUseViewportLayer('pipelines') ? viewportAssets.layers.pipelines : data.pipelines,
      canals: shouldUseViewportLayer('canals') ? viewportAssets.layers.canals : data.canals,
      supplyZones: shouldUseViewportLayer('supplyZones') ? viewportAssets.layers.supplyZones : data.supplyZones,
      boundaries: shouldUseViewportLayer('boundaries') ? viewportAssets.layers.boundaries : data.boundaries,
      labels: shouldUseViewportLayer('labels') ? viewportAssets.layers.labels : data.labels,
      incidents: data.incidents,
    }, assets.filter(isLocalDraft))
  }, [assets, data, dataSource, viewportAssets])
  const selectedFeature = selectedEnvelope?.feature ?? (osmMapData && selectedFeatureId ? getFeatureById(osmMapData, selectedFeatureId)?.feature ?? null : null)
  const selectedCadAsset = useMemo(() => {
    return cadAssets.find((asset) => asset.id === selectedCadAssetId) ?? null
  }, [cadAssets, selectedCadAssetId])
  const resolvedCuratedMainWorks = useMemo(
    () => resolveCuratedMainWorks(curatedMainWorks, cadVectorData),
    [cadVectorData, curatedMainWorks],
  )
  const curatedMainWorkFeatures = useMemo(
    () => buildCuratedMainWorkCollection(resolvedCuratedMainWorks),
    [resolvedCuratedMainWorks],
  )
  const cadVectorFullDisplayData = useMemo(
    () => mergeCadVectorDataWithCurated(cadVectorData, curatedMainWorkFeatures),
    [cadVectorData, curatedMainWorkFeatures],
  )
  const cadVectorDisplayData = useMemo(
    () => filterCadVectorDataForView(cadVectorFullDisplayData, cadVectorViewPreset),
    [cadVectorFullDisplayData, cadVectorViewPreset],
  )
  const cadVectorFeatureById = useMemo(() => {
    return new Map((cadVectorFullDisplayData?.entities?.features ?? []).map((feature) => [feature.properties.id, feature]))
  }, [cadVectorFullDisplayData])
  const cadVectorLayerGroups = useMemo(
    () => buildCadVectorLayerGroups(cadVectorData?.layerIndex ?? []),
    [cadVectorData],
  )
  const [expandedCadVectorGroups, setExpandedCadVectorGroups] = useState<Record<string, boolean>>({})

  const cachedSearchItems = useMemo(() => (data ? buildSearchItems(data) : []), [data])

  const searchResults = useMemo<TopbarSearchResult[]>(() => {
    const normalizedSearch = normalizeSearchText(searchQuery)
    if (!normalizedSearch) {
      return []
    }

    if (mapMode === 'cadVector') {
      return (cadVectorDisplayData?.entities?.features ?? [])
        .map((feature) => {
          const text = getCadFeatureText(feature)
          const keywords = [
            feature.properties.id,
            feature.properties.name,
            feature.properties.cadLayer,
            feature.properties.businessGroup,
            feature.properties.sourceGroup,
            feature.properties.sourceName,
            feature.properties.originalFile,
            feature.properties.Text,
            feature.properties.originalText,
            feature.properties.normalizedText,
            feature.properties.diameterText,
            feature.properties.EntityHandle,
            feature.properties.sourceEntityHandle,
            feature.properties.type,
            feature.properties.type === 'irrigation_canal' ? 'kenh thuy loi irrigation' : '',
            feature.properties.sourceName === 'HTCN PMV.dwg' ? 'HTCN PMV cong trinh chinh' : '',
          ]
            .filter((value): value is string => typeof value === 'string')
            .map((value) => normalizeSearchText(value))

          return {
            feature,
            matched: keywords.some((keyword) => keyword.includes(normalizedSearch)),
            priority: cadVectorTypePriority(feature.properties.type, text),
          }
        })
        .filter((entry) => entry.matched)
        .sort((a, b) => a.priority - b.priority || a.feature.properties.id.localeCompare(b.feature.properties.id))
        .slice(0, 8)
        .map(({ feature }) => ({
          id: feature.properties.id,
          label: getFeatureDisplayName(feature),
          meta: `${feature.properties.type === 'pipe_diameter_label' ? 'Đường kính' : cadVectorTypeLabelForUi(feature.properties.type)} - ${feature.properties.cadLayer}`,
        }))
    }

    if (mapMode === 'cadImage') {
      return cadAssets.filter((asset) => {
        const keywords = [
          asset.id,
          asset.name,
          asset.cadLayer,
          asset.source,
          mapFeatureTypeLabel(asset.type),
        ].map(normalizeSearchText)

        return keywords.some((keyword) => keyword.includes(normalizedSearch))
      })
        .slice(0, 8)
        .map((asset) => ({
          id: asset.id,
          label: asset.name,
          meta: `${LAYER_LABELS[asset.layerKey]} - ${asset.cadLayer}`,
        }))
    }

    if (mapMode === 'layoutPreview') {
      return []
    }

    if (!data) {
      return []
    }

    return cachedSearchItems
      .filter((item) => item.keywords.some((keyword) => keyword.includes(normalizedSearch)))
      .slice(0, 8)
      .map((item) => ({
        id: item.id,
        label: item.label,
        meta: `${LAYER_LABELS[item.layerKey]} - ${item.id}`,
      }))
  }, [cachedSearchItems, cadAssets, cadVectorDisplayData, data, mapMode, searchQuery])

  const handleSelectFeatureOnMap = (featureId: string, clickedPoint?: [number, number]) => {
    if (!data) return
    const envelope = getFeatureById(osmMapData ?? data, featureId) ?? getFeatureById(data, featureId)
    if (!envelope) return
    cacheFeature(envelope.feature)
    openDetailPanel()
    setSelectedFeatureId(featureId)
    if (envelope.feature.properties.type !== 'incident') {
      const clickedGeometryPoint = envelope.feature.geometry.type !== 'Point' ? clickedPoint : undefined
      const point = clickedGeometryPoint ?? getFeatureCenter(envelope.feature)
      setSelectedMapPoint({ featureId, point, fromClick: Boolean(clickedGeometryPoint) })
    } else {
      setSelectedMapPoint(null)
    }
  }

  const handleFocusFeature = (featureId: string) => {
    if (!data) {
      return
    }

    const envelope = getFeatureById(osmMapData ?? data, featureId) ?? getFeatureById(data, featureId)
    if (!envelope) {
      return
    }

    cacheFeature(envelope.feature)
    openDetailPanel()
    setSelectedFeatureId(featureId)
    if (envelope.feature.properties.type !== 'incident') {
      const point = getFeatureCenter(envelope.feature)
      setSelectedMapPoint({ featureId, point })
    } else {
      setSelectedMapPoint(null)
    }
    setFlyToRequest({ feature: envelope.feature, zoom: 16 })
  }

  const handleFocusCadAsset = (assetId: string) => {
    if (!cadAssets.some((asset) => asset.id === assetId)) {
      return
    }

    setViewMode('map')
    setMapMode('cadImage')
    openDetailPanel()
    setSelectedCadAssetId(assetId)
  }

  const handleFocusCadVectorFeature = (featureId: string) => {
    const feature = cadVectorFeatureById.get(featureId)
    if (!feature) {
      return
    }

    setViewMode('map')
    setMapMode('cadVector')
    openDetailPanel()
    setCadVectorTypeFilter('all')
    setCadVectorVisibleLayers((prev) => ({
      ...prev,
      [feature.properties.layerKey ?? feature.properties.cadLayer]: true,
    }))
    if (isCadVectorTextFeature(feature)) {
      setCadVectorLabelOptions((prev) => ({
        ...prev,
        showMainWorkLabels:
          prev.showMainWorkLabels ||
          feature.properties.type === 'water_plant' ||
          feature.properties.type === 'raw_water_lake' ||
          feature.properties.type === 'main_work_candidate',
        showDiameterLabels: prev.showDiameterLabels || isPipeDiameterText(getCadFeatureText(feature)),
        showIrrigationLabels: prev.showIrrigationLabels || feature.properties.type === 'irrigation_label',
        showLocationLabels: prev.showLocationLabels || feature.properties.type === 'location_label',
        showAllLabels:
          prev.showAllLabels ||
          (!isPipeDiameterText(getCadFeatureText(feature)) && feature.properties.type !== 'location_label'),
      }))
    }
    setCadReportPosition(null)
    setSelectedCadVectorFeature(feature)
    setCadVectorFocusVersion((value) => value + 1)
  }

  const handleSelectLayoutPreview = (layoutId: string) => {
    setViewMode('map')
    setMapMode('layoutPreview')
    setUiState((prev) => ({ ...prev, collapsedDetail: true }))
    setPositionUpdateTargetId(null)
    setCadEditMode(false)
    setSelectedLayoutId(layoutId)
  }

  const handleMapModeChange = (nextMode: MapMode) => {
    setViewMode('map')
    setMapMode(nextMode)

    setUiState((prev) => ({ ...prev, collapsedDetail: true }))
    setPositionUpdateTargetId(null)
    setCadEditMode(false)
  }

  const openIncidentForm = async (target?: IncidentReportTarget) => {
    // A management row can be selected before its cache update has rendered.
    const available = target?.kind === 'asset' && target.feature.properties.type !== 'incident'
      ? [...incidentFormAssets.filter((asset) => asset.properties.id !== target.feature.properties.id), target.feature as AssetFeature]
      : incidentFormAssets
    const clickedPosition = target?.kind === 'cadVector' && cadReportPosition?.featureId === target.feature.properties.id
      ? cadReportPosition.position
      : undefined
    const builtAnchor = target
      ? (await import('./utils/incidentLocation')).buildIncidentAnchor(target, cadVectorData?.metadata ?? null, available, clickedPosition)
      : null
    if (
      builtAnchor &&
      target?.kind === 'asset' &&
      selectedMapPoint?.fromClick &&
      selectedMapPoint.featureId === target.feature.properties.id
    ) {
      builtAnchor.position = selectedMapPoint.point
    }
    setIncidentAnchor(builtAnchor)
    setShowCreateIncident(true)
  }

  const handleAddAsset = async (payload: NewAssetInput | UpdateAssetInput) => {
    if ('geometryType' in payload) {
      const created = await addAsset(payload)
      if (created) {
        setSelectedFeatureId(created.properties.id)
        setFlyToRequest({ feature: created, zoom: 16 })
        enqueueToast({
          title: `Đã thêm ${created.properties.name}`,
          message: isLocalDraft(created) ? 'Đã lưu trên thiết bị, chưa lưu lên máy chủ' : 'Đã lưu trên máy chủ',
          featureId: created.properties.id,
        })
      }
      setShowCreateAsset(false)
      return
    }

    if (editingFeature) {
      const updated = await updateAsset(editingFeature.properties.id, payload)
      if (updated) {
        setSelectedFeatureId(updated.properties.id)
        enqueueToast({
          title: 'Đã cập nhật tài sản',
          message: isLocalDraft(updated) ? 'Đã lưu trên thiết bị, chưa lưu lên máy chủ' : 'Đã lưu trên máy chủ',
          featureId: updated.properties.id,
        })
      }
      setEditingFeature(null)
    }
  }

  const handleAddIncident = async (payload: NewIncidentInput) => {
    const created = await addIncident(payload)
    if (!created) throw new Error('Chưa thể ghi nhận sự cố. Vui lòng thử lại.')
    if (created) {
      let uploaded = 0
      for (const file of payload.imageFiles ?? []) {
        try {
          await uploadIncidentAttachment(created.properties.id, file, created)
          uploaded += 1
        } catch {
          // Sự cố đã được lưu; thông báo riêng nếu có ảnh chưa tải thành công.
        }
      }
      setMapMode('osm')
      setViewMode('map')
      setUiState((current) => ({ ...current, visibleLayers: { ...current.visibleLayers, incidents: true } }))
      openDetailPanel()
      setSelectedFeatureId(created.properties.id)
      setFlyToRequest({ feature: created, zoom: 16 })
      const toastMessage =
        uploaded === (payload.imageFiles?.length ?? 0)
          ? uploaded > 0 ? `Đã lưu trên máy chủ và tải ${uploaded} ảnh` : 'Đã lưu trên máy chủ'
          : `Đã lưu sự cố; ${Math.max((payload.imageFiles?.length ?? 0) - uploaded, 0)} ảnh chưa tải được`
      enqueueToast({
        title: `Đã tạo sự cố ${created.properties.incidentCode}`,
        message: isLocalDraft(created)
          ? `Đã lưu trên thiết bị, chưa lưu lên máy chủ${payload.imageFiles?.length ? `; ${payload.imageFiles.length} ảnh chưa được lưu` : ''}`
          : toastMessage,
        featureId: created.properties.id,
      })
    }
    setShowCreateIncident(false)
    setIncidentAnchor(null)
  }

  const handleSelectSearchResult = (featureId: string) => {
    if (mapMode === 'cadVector') {
      handleFocusCadVectorFeature(featureId)
      setSearchQuery('')
      return
    }

    if (mapMode === 'cadImage') {
      handleFocusCadAsset(featureId)
      setSearchQuery('')
      return
    }

    handleFocusFeature(featureId)
    setSearchQuery('')
  }

  const pipelineLengthSummary = useMemo(() => {
    if (!data) {
      return 0
    }

    return data.pipelines.features.reduce((sum, feature) => sum + calculateFeatureLineLengthKm(feature), 0)
  }, [data])
  const cadVectorLineLengthSummary = useMemo(
    () => calculateCadVectorTotalLineLength(cadVectorData),
    [cadVectorData],
  )
  const cadVectorViewPresetLabel =
    CAD_VECTOR_VIEW_PRESETS.find((preset) => preset.key === cadVectorViewPreset)?.label ?? 'Tổng quan'
  const showIncidentCompanionPanel = viewMode === 'map' && mapMode === 'osm'

  const uiLayerToggle = (key: LayerKey) => {
    setUiState((prev) => ({
      ...prev,
      visibleLayers: {
        ...prev.visibleLayers,
        [key]: !prev.visibleLayers[key],
      },
    }))
  }

  const toggleCadVectorLayer = (layerName: string) => {
    setCadVectorVisibleLayers((prev) => ({
      ...prev,
      [layerName]: prev[layerName] === false,
    }))
  }

  const setCadVectorLayersVisibility = (layerNames: string[], visible: boolean) => {
    setCadVectorVisibleLayers((prev) => {
      const next = { ...prev }
      for (const layerName of layerNames) {
        next[layerName] = visible
      }
      return next
    })
  }

  const applyViewPreset = (viewKey: CadVectorViewPresetKey) => {
    setCadVectorViewPreset(viewKey)
    setCadVectorTypeFilter('all')
    setCadVectorLabelOptions(getLabelOptionsForPreset(viewKey))
    setCadVectorVisibleLayers((prev) => {
      const next: Record<string, boolean> = {
        ...prev,
        [CAD_BASE_LAYER_KEY]: true,
        [CAD_CURATED_MAIN_WORKS_LAYER_KEY]: true,
      }

      const requiredGroups = new Set<CadVectorGroupKey>(['background', 'boundary'])
      if (viewKey === 'overview') {
        requiredGroups.add('pipeline')
        requiredGroups.add('irrigation')
      }
      if (viewKey === 'water_plants' || viewKey === 'raw_water_lakes') {
        requiredGroups.add('pipeline')
      }
      if (viewKey === 'raw_water_lakes' || viewKey === 'irrigation_system') {
        requiredGroups.add('irrigation')
      }

      for (const layer of cadVectorData?.layerIndex ?? []) {
        const groupKey = classifyCadVectorLayerGroup(layer)
        if (requiredGroups.has(groupKey)) {
          next[layer.layerKey ?? layer.layerName] = true
        }
      }

      return Object.keys(next).length === Object.keys(prev).length &&
        Object.entries(next).every(([key, value]) => prev[key] === value)
        ? prev
        : next
    })
    setCadVectorFitVersion((value) => value + 1)
    const nextDisplayData = filterCadVectorDataForView(
      mergeCadVectorDataWithCurated(cadVectorData, curatedMainWorkFeatures),
      viewKey,
    )
    const nextFeatures = nextDisplayData?.entities?.features ?? []
    setSelectedCadVectorFeature((current) => current && nextFeatures.some((feature) => feature.properties.id === current.properties.id) ? current : null)
  }

  const handleCadVectorLabelOptionChange = (key: keyof CadLabelVisibilityOptions, value: boolean) => {
    setCadVectorLabelOptions((prev) => ({
      ...prev,
      [key]: value,
    }))
  }

  const toggleCadVectorGroupExpanded = (groupKey: CadVectorGroupKey) => {
    setExpandedCadVectorGroups((prev) => ({
      ...prev,
      [groupKey]: !(prev[groupKey] ?? CAD_VECTOR_GROUP_META[groupKey].defaultExpanded),
    }))
  }

  const handleSelectCuratedMainWork = (id: string) => {
    const feature = cadVectorFeatureById.get(id)
    setViewMode('map')
    setMapMode('cadVector')
    openDetailPanel()
    setCadVectorVisibleLayers((prev) => ({
      ...prev,
      [CAD_BASE_LAYER_KEY]: true,
      [CAD_CURATED_MAIN_WORKS_LAYER_KEY]: true,
    }))

    if (feature) {
      setCadReportPosition(null)
      setSelectedCadVectorFeature(feature)
      setCadVectorFocusVersion((value) => value + 1)
    } else {
      setPositionUpdateTargetId(id)
    }
  }

  const handleStartCuratedMainWorkPositionUpdate = (id: string) => {
    handleSelectCuratedMainWork(id)
    setPositionUpdateTargetId(id)
  }

  const handleCadVectorCoordinateClick = (cadPosition: [number, number]) => {
    if (!positionUpdateTargetId) {
      return
    }

    const roundedPosition: [number, number] = [
      Math.round(cadPosition[0] * 1000) / 1000,
      Math.round(cadPosition[1] * 1000) / 1000,
    ]

    setCuratedMainWorks((prev) =>
      prev.map((work) =>
        work.id === positionUpdateTargetId
          ? {
              ...work,
              cadPosition: roundedPosition,
              manuallyPositioned: true,
              status: 'positioned',
              notes: [
                ...(work.notes ?? []),
                `Cập nhật vị trí thủ công: [${roundedPosition[0]}, ${roundedPosition[1]}]`,
              ],
            }
          : work,
      ),
    )
    const targetWork = resolvedCuratedMainWorks.find((work) => work.id === positionUpdateTargetId)
    const updatedFeature = targetWork
      ? buildCuratedMainWorkFeature({
          ...targetWork,
          cadPosition: roundedPosition,
          manuallyPositioned: true,
          status: 'positioned',
        })
      : null
    if (updatedFeature) {
      setCadReportPosition(null)
      setSelectedCadVectorFeature(updatedFeature)
      setCadVectorFocusVersion((value) => value + 1)
    }
    setPositionUpdateTargetId(null)
  }

  const handleExportCuratedMainWorks = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(resolvedCuratedMainWorks, null, 2))
    } catch {
      window.alert('Không copy được JSON công trình chính. Hãy thử lại trong trình duyệt.')
    }
  }

  const handleUpdateCadPointPosition = (assetId: string, cadPosition: [number, number]) => {
    setCadAssets((prev) =>
      prev.map((asset) =>
        asset.id === assetId && asset.geometryType === 'Point'
          ? {
              ...asset,
              cadPosition,
              lastUpdated: new Date().toISOString().slice(0, 10),
              notes: [
                ...(asset.notes ?? []),
                `Cập nhật vị trí thủ công: [${cadPosition[0]}, ${cadPosition[1]}]`,
              ],
            }
          : asset,
      ),
    )
    setSelectedCadAssetId(assetId)
  }

  const handleQuickReportIncident = () => {
    if (viewMode === 'map' && mapMode === 'cadVector' && selectedCadVectorFeature) {
      void openIncidentForm({ kind: 'cadVector', feature: selectedCadVectorFeature })
      return
    }
    if (viewMode === 'map' && mapMode === 'cadImage' && selectedCadAsset) {
      void openIncidentForm({ kind: 'cadImage', asset: selectedCadAsset })
      return
    }
    if (viewMode === 'map' && mapMode === 'osm' && selectedFeature && selectedFeature.properties.type !== 'incident') {
      void openIncidentForm({ kind: 'asset', feature: selectedFeature as AssetFeature })
      return
    }
    void openIncidentForm()
  }

  const handleQuickJump = (
    group: 'all' | 'waterPlant' | 'rawWaterLakes' | 'pipelines' | 'needInspection' | 'openIncidents',
  ) => {
    if (!data) return
    setViewMode('map')
    setMapMode('osm')

    if (group === 'all') {
      setStatusFilter('all')
      setFitNetworkVersion((value) => value + 1)
      return
    }

    if (group === 'needInspection') {
      setStatusFilter((current) => (current === 'need_inspection' ? 'all' : 'need_inspection'))
      const inspectionItems = assets.filter((item) => item.properties.status === 'need_inspection')
      if (inspectionItems.length > 0) {
        const index = (quickJumpCursor.current[group] ?? 0) % inspectionItems.length
        quickJumpCursor.current[group] = index + 1
        const target = inspectionItems[index]
        if (target) handleFocusFeature(target.properties.id)
      }
      return
    }

    if (group === 'openIncidents') {
      setUiState((prev) => ({
        ...prev,
        visibleLayers: { ...prev.visibleLayers, incidents: true },
      }))
      const openItems = data.incidents.features.filter((item) => item.properties.status !== 'resolved')
      const pool = openItems.length > 0 ? openItems : data.incidents.features
      if (pool.length > 0) {
        const index = (quickJumpCursor.current[group] ?? 0) % pool.length
        quickJumpCursor.current[group] = index + 1
        const target = pool[index]
        if (target) handleFocusFeature(target.properties.id)
      }
      return
    }

    const layerKeysToEnable: LayerKey[] =
      group === 'pipelines' ? ['pipelines', 'canals'] : [group]
    setUiState((prev) => ({
      ...prev,
      visibleLayers: {
        ...prev.visibleLayers,
        ...Object.fromEntries(layerKeysToEnable.map((key) => [key, true])),
      },
    }))
    setStatusFilter('all')

    const candidates =
      group === 'pipelines'
        ? [...data.pipelines.features, ...data.canals.features]
        : data[group].features
    if (candidates.length > 0) {
      const index = (quickJumpCursor.current[group] ?? 0) % candidates.length
      quickJumpCursor.current[group] = index + 1
      const target = candidates[index]
      if (target) handleFocusFeature(target.properties.id)
    }
  }

  if (loading) {
    return <WorkspaceBootstrapState />
  }

  if (error || !data) {
    return <WorkspaceBootstrapState error={error ?? 'Không có dữ liệu để hiển thị'} onRetry={retry} />
  }

  return (
    <main className={`workspace flex h-full flex-col${viewMode === 'map' && mapMode === 'cadVector' ? ' cad-workspace' : ''}`}>
      <Topbar
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        results={searchResults}
        onSelectResult={handleSelectSearchResult}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        openIncidentCount={openIncidentCount}
        onOpenIncidents={() => setActiveView((current) => ({
          mode: 'manage',
          incidentShortcut: (current.incidentShortcut ?? 0) + 1,
        }))}
        hasUrgentIncident={hasUrgentIncident}
        userEmail={user?.email}
        role={authConfigured ? profile?.role : 'guest'}
        onAddAsset={isDispatchRole ? () => setShowCreateAsset(true) : undefined}
        onReportIncident={handleQuickReportIncident}
        onSignOut={authConfigured ? () => { void signOut() } : undefined}
      />

      <section className="flex min-h-0 flex-1 gap-3 p-3 pb-20 pt-2 md:pb-3">
        {viewMode === 'map' && <LayerSidebar
          collapsed={uiState.collapsedSidebar}
          onToggle={() => setUiState((prev) => ({
            ...prev,
            collapsedSidebar: !prev.collapsedSidebar,
            collapsedDetail: prev.collapsedSidebar ? true : prev.collapsedDetail,
          }))}
          visibleLayers={uiState.visibleLayers}
          onToggleLayer={uiLayerToggle}
          onSetAllLayers={(visible) => setUiState((prev) => ({
            ...prev,
            visibleLayers: {
              ...prev.visibleLayers,
              waterPlant: visible,
              rawWaterLakes: visible,
              pipelines: visible,
              canals: visible,
              supplyZones: visible,
              incidents: visible,
            },
          }))}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          dataSource={dataSource}
          mapMode={mapMode}
          cadImageLoaded={cadImageLoaded}
          cadVectorData={cadVectorData}
          cadVectorVisibleLayers={cadVectorVisibleLayers}
          onToggleCadVectorLayer={toggleCadVectorLayer}
          cadVectorTypeFilter={cadVectorTypeFilter}
          onCadVectorTypeFilterChange={setCadVectorTypeFilter}
          cadVectorViewPreset={cadVectorViewPreset}
          cadVectorViewPresets={CAD_VECTOR_VIEW_PRESETS}
          onCadVectorViewPresetChange={applyViewPreset}
          cadVectorLabelOptions={cadVectorLabelOptions}
          onCadVectorLabelOptionChange={handleCadVectorLabelOptionChange}
          curatedMainWorks={resolvedCuratedMainWorks}
          positionUpdateTargetId={positionUpdateTargetId}
          onSelectCuratedMainWork={handleSelectCuratedMainWork}
          onStartCuratedMainWorkPositionUpdate={handleStartCuratedMainWorkPositionUpdate}
          onCancelCuratedMainWorkPositionUpdate={() => setPositionUpdateTargetId(null)}
          onExportCuratedMainWorks={handleExportCuratedMainWorks}
          cadVectorLayerGroups={cadVectorLayerGroups}
          expandedCadVectorGroups={expandedCadVectorGroups}
          onToggleCadVectorGroupExpanded={toggleCadVectorGroupExpanded}
          onSetCadVectorLayers={setCadVectorLayersVisibility}
          selectedLayoutId={selectedLayoutId}
          onSelectLayoutPreview={handleSelectLayoutPreview}
          onOpenCadVectorMap={() => handleMapModeChange('cadVector')}
          onOpenCadImage={() => handleMapModeChange('cadImage')}
          onOpenOsm={() => handleMapModeChange('osm')}
          cadBaseLayerKey={CAD_BASE_LAYER_KEY}
          cadCuratedMainWorksLayerKey={CAD_CURATED_MAIN_WORKS_LAYER_KEY}
          cadTypeFilters={CAD_VECTOR_TYPE_FILTERS}
        />}

        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          {viewMode === 'map' && mapMode !== 'cadVector' && (
            <DashboardCards
              data={data}
              mapMode={mapMode}
              cadVectorData={cadVectorDisplayData}
              curatedMainWorks={resolvedCuratedMainWorks}
              cadVectorViewPreset={cadVectorViewPreset}
              onQuickJump={handleQuickJump}
            />
          )}

          <div className={`relative grid min-h-0 flex-1 grid-cols-1 gap-3 ${viewMode === 'map' ? 'map-workspace' : ''}`}>
            {viewMode === 'map' && mapMode === 'cadVector' && (
              <Suspense fallback={<LoadingPanel label="Đang mở bản đồ..." className="h-full min-h-[280px] sm:min-h-0" />}>
                <CadVectorMap
                  data={cadVectorDisplayData}
                  onShowSurroundings={async () => {
                    const anchor = selectedCadVectorFeature ? (await import('./utils/incidentLocation')).buildIncidentAnchor({ kind: 'cadVector', feature: selectedCadVectorFeature }, cadVectorData?.metadata ?? null, [], cadReportPosition?.featureId === selectedCadVectorFeature.properties.id ? cadReportPosition.position : undefined) : null
                    setGeographicCadFocus(anchor?.position ?? null)
                    setGeographicCadVisible(true)
                    handleMapModeChange('osm')
                  }}
                  loading={cadVectorLoading}
                  visibleLayers={cadVectorVisibleLayers}
                  typeFilter={cadVectorTypeFilter}
                  labelOptions={cadVectorLabelOptions}
                  selectedFeature={selectedCadVectorFeature}
                  focusVersion={cadVectorFocusVersion}
                  fitVersion={cadVectorFitVersion}
                  viewPresetKey={cadVectorViewPreset}
                  viewPresetLabel={cadVectorViewPresetLabel}
                  lineLengthMeters={cadVectorLineLengthSummary}
                  positionUpdateTargetLabel={
                    positionUpdateTargetId
                      ? resolvedCuratedMainWorks.find((work) => work.id === positionUpdateTargetId)?.displayName ?? null
                      : null
                  }
                  onCadCoordinateClick={handleCadVectorCoordinateClick}
                  onSelectFeature={(feature, position) => {
                    setCadReportPosition({ featureId: feature.properties.id, position })
                    openDetailPanel()
                    setSelectedCadVectorFeature(feature)
                    setCadVectorFocusVersion((value) => value + 1)
                  }}
                />
              </Suspense>
            )}

            {viewMode === 'map' && mapMode === 'cadImage' && (
              <Suspense fallback={<LoadingPanel label="Đang mở bản đồ..." className="h-full min-h-[280px] sm:min-h-0" />}>
                <CadBlueprintMap
                  assets={cadAssets}
                  config={CAD_BLUEPRINT_CONFIG}
                  visibleLayers={uiState.visibleLayers}
                  selectedAssetId={selectedCadAssetId}
                  hoveredAssetId={hoveredCadAssetId}
                  editMode={cadEditMode}
                  onEditModeChange={setCadEditMode}
                  onSelectAsset={handleFocusCadAsset}
                  onHoverAsset={setHoveredCadAssetId}
                  onUpdatePointPosition={handleUpdateCadPointPosition}
                  onImageStatusChange={setCadImageLoaded}
                />
              </Suspense>
            )}

            {viewMode === 'map' && mapMode === 'layoutPreview' && (
              <Suspense fallback={<LoadingPanel label="Đang mở bản vẽ..." className="h-full min-h-[280px] sm:min-h-0" />}>
                <CadLayoutPreview
                  selectedLayoutId={selectedLayoutId}
                  onSelectedLayoutChange={setSelectedLayoutId}
                />
              </Suspense>
            )}

            {viewMode === 'map' && mapMode === 'osm' && (
              <WebGISMapPanel
                data={osmMapData ?? data}
                visibleLayers={uiState.visibleLayers}
                selectedFeatureId={selectedFeatureId}
                selectedPoint={
                  !uiState.collapsedDetail && selectedMapPoint?.featureId === selectedFeatureId
                    ? selectedMapPoint.point
                    : null
                }
                onSelectFeature={handleSelectFeatureOnMap}
                onZoomToFeature={handleFocusFeature}
                flyToRequest={flyToRequest}
                onFlyHandled={() => setFlyToRequest(null)}
                mapVersion={0}
                fitNetworkVersion={fitNetworkVersion}
                onFitNetwork={() => setFitNetworkVersion((value) => value + 1)}
                viewportLoading={viewportLoading}
                viewportTruncated={viewportAssets?.truncated === true}
                viewportError={viewportError}
                onViewportChange={handleViewportChange}
                geographicCadVisible={geographicCadVisible}
                geographicCadFocus={geographicCadFocus}
                onGeographicCadVisibleChange={(visible) => { setGeographicCadFocus(null); setGeographicCadVisible(visible) }}
                focusEnabled={mapExperience === 'focus'}
                projectFeatures={projectFocusFeatures}
                onOpenSettings={() => setShowSettings(true)}
              />
            )}

            {viewMode === 'manage' && (
              <Suspense fallback={<LoadingPanel label="Đang mở trung tâm vận hành..." className="min-h-[520px]" />}>
                <OperationsWorkspace
                  key={incidentShortcut}
                  data={data}
                  dataSource={dataSource}
                  initiallyOpenIncidents={incidentShortcut !== undefined}
                  onAddAsset={() => setShowCreateAsset(true)}
                  onSelectFeature={cacheFeature}
                  onTransitionIncident={transitionIncident}
                  onAssignIncident={assignIncident}
                  onLoadIncidentAssignees={getIncidentAssignees}
                  onAddIncidentComment={addIncidentComment}
                  canAssignIncident={!authConfigured || profile?.role === 'admin' || profile?.role === 'manager'}
                  onEditAsset={(feature) => { cacheFeature(feature); setEditingFeature(feature) }}
                  onReportAsset={(feature) => { cacheFeature(feature); void openIncidentForm({ kind: 'asset', feature }) }}
                  onAddIncident={() => openIncidentForm()}
                  onOpenFeature={(feature) => {
                    cacheFeature(feature)
                    setViewMode('map')
                    setMapMode('osm')
                    openDetailPanel()
                    setSelectedFeatureId(feature.properties.id)
                    setFlyToRequest({ feature, zoom: 16 })
                  }}
                />
              </Suspense>
            )}

            {viewMode === 'report' && (
              <Suspense fallback={<LoadingPanel label="Đang tải báo cáo..." className="h-full" />}>
                <ReportsView
                  data={data}
                  dataSourceMode={dataSource?.mode ?? 'demo'}
                  preparedBy={user?.email ?? 'Người dùng hệ thống'}
                />
              </Suspense>
            )}

            {showIncidentCompanionPanel && (
              <details className="absolute bottom-3 left-3 right-3 z-[1000] sm:left-auto sm:w-80 rounded-xl border border-slate-200 bg-white shadow-sm">
                <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-slate-700">Sự cố ({incidents.length})</summary>
                <div className="max-h-[50vh] overflow-auto">
                  <IncidentList incidents={incidents} selectedId={selectedFeatureId} onSelectIncident={handleFocusFeature} />
                </div>
              </details>
            )}
          </div>

          {viewMode === 'map' && mapMode !== 'cadVector' && <div className="panel flex items-center justify-between px-4 py-2 text-sm text-slate-600">
            {mapMode === 'layoutPreview' ? (
              <>
                <p>
                  Bản vẽ gốc: <span className="font-semibold text-slate-800">
                    {CAD_LAYOUT_OPTIONS.find((layout) => layout.id === selectedLayoutId)?.label ?? 'Layout'}
                  </span>
                </p>
                <p>Bản vẽ này chỉ dùng để tham khảo</p>
              </>
            ) : (
              <>
                <p>
                  Tổng chiều dài tuyến ống:{' '}
                  <span className="font-semibold text-slate-800">{pipelineLengthSummary.toFixed(2)} km</span>
                </p>
                <p>
                  {data.waterPlant.features.length} nhà máy | {data.rawWaterLakes.features.length} hồ chứa |{' '}
                  {data.incidents.features.length} sự cố
                </p>
              </>
            )}
          </div>}
        </div>

        {viewMode === 'map' && !uiState.collapsedDetail && <DetailPanel
          collapsed={uiState.collapsedDetail}
          onToggle={() => {
            setUiState((prev) => ({ ...prev, collapsedDetail: true }))
            setSelectedFeatureId(null)
            setSelectedCadVectorFeature(null)
            setCadReportPosition(null)
            setSelectedCadAssetId(null)
            setPositionUpdateTargetId(null)
            setCadEditMode(false)
          }}
          feature={mapMode === 'osm' ? selectedFeature : null}
          cadVectorFeature={mapMode === 'cadVector' ? selectedCadVectorFeature : null}
          cadAsset={mapMode === 'cadImage' ? selectedCadAsset : null}
          cadEditMode={cadEditMode}
          onToggleCadEdit={() => setCadEditMode((value) => !value)}
          positionUpdateTargetId={positionUpdateTargetId}
          onStartCadVectorPositionUpdate={(feature) =>
            handleStartCuratedMainWorkPositionUpdate(
              String(feature.properties.curatedMainWorkId ?? feature.properties.id),
            )
          }
          onCancelCadVectorPositionUpdate={() => setPositionUpdateTargetId(null)}
          onOpenUpdate={(feature) => setEditingFeature(feature)}
          onOpenIncident={openIncidentForm}
          onTransitionIncident={async (id, status, note) => {
            const updated = await transitionIncident(id, status, note)
            enqueueToast({ title: 'Đã cập nhật trạng thái', message: isLocalDraft(updated) ? 'Đã lưu trên thiết bị, chưa lưu lên máy chủ' : 'Đã lưu trên máy chủ', featureId: id })
          }}
          onAssignIncident={async (id, assignee, note) => {
            const updated = await assignIncident(id, assignee, note)
            enqueueToast({ title: 'Đã phân công người xử lý', message: isLocalDraft(updated) ? 'Đã lưu trên thiết bị, chưa lưu lên máy chủ' : 'Đã lưu trên máy chủ', featureId: id })
          }}
          onEscalateIncident={async (id, note) => {
            const updated = await escalateIncident(id, note)
            enqueueToast({ title: 'Đã nâng mức cảnh báo', message: isLocalDraft(updated) ? 'Đã lưu trên thiết bị, chưa lưu lên máy chủ' : 'Đã lưu trên máy chủ', tone: 'info', featureId: id })
          }}
          onAddIncidentComment={addIncidentComment}
          onLoadIncidentAssignees={getIncidentAssignees}
          onLoadIncidentAssets={getIncidentLinkedAssets}
          onUpdateIncidentAssets={async (id, assetIds, note) => {
            const updated = await updateIncidentAssets(id, assetIds, note)
            enqueueToast({ title: 'Đã cập nhật tài sản liên quan', message: isLocalDraft(updated) ? 'Đã lưu trên thiết bị, chưa lưu lên máy chủ' : 'Đã lưu trên máy chủ', featureId: id })
          }}
          onLoadIncidentHistory={getIncidentHistory}
          onLoadIncidentAttachments={getIncidentAttachments}
          onUploadIncidentAttachment={uploadIncidentAttachment}
          canAssignIncident={!authConfigured || profile?.role === 'admin' || profile?.role === 'manager'}
          availableAssets={dataSource?.mode === 'api' && !(selectedFeature && isLocalDraft(selectedFeature)) ? assets.filter(isServerFeature) : assets}
        />}
      </section>

      {(showCreateAsset || editingFeature) && (
        <AssetFormModal
          key={showCreateAsset ? 'create' : (editingFeature?.properties.id ?? 'update')}
          mode={showCreateAsset ? 'create' : 'update'}
          feature={editingFeature}
          onClose={() => {
            setShowCreateAsset(false)
            setEditingFeature(null)
          }}
          onSubmit={handleAddAsset}
        />
      )}

      {showCreateIncident && (
        <Suspense fallback={
          <div className="incident-intake-overlay">
            <div role="status" className="incident-intake-panel items-center justify-center text-sm font-medium text-slate-600">
              Đang mở phiếu sự cố…
            </div>
          </div>
        }>
          <IncidentIntakeModal
            online={dataSource?.mode === 'api'}
            anchor={incidentAnchor}
            availableAssets={incidentFormAssets}
            onClose={() => { setShowCreateIncident(false); setIncidentAnchor(null) }}
            onSubmit={handleAddIncident}
          />
        </Suspense>
      )}

      {showSettings && <WorkspaceSettings value={mapExperience} onClose={() => setShowSettings(false)} onChange={(value) => {
        setMapExperience(value)
        try { localStorage.setItem(MAP_EXPERIENCE_KEY, value) } catch { /* Session preference still applies. */ }
      }} />}

      {activeToast && <Toast
        key={activeToast.id}
        title={activeToast.title}
        message={activeToast.message}
        tone={activeToast.tone}
        queuedCount={Math.max(toastQueue.length - 1, 0)}
        actionLabel={activeToast.actionLabel ?? (activeToast.featureId ? 'Xem chi tiết' : activeToast.targetView ? 'Xem ngay' : undefined)}
        onAction={(activeToast.featureId || activeToast.targetView) ? () => {
          const featureId = activeToast.featureId
          const targetView = activeToast.targetView
          dismissToast()
          if (featureId) {
            setMapMode('osm')
            setViewMode('map')
            openDetailPanel()
            handleFocusFeature(featureId)
          } else if (targetView) {
            setViewMode(targetView)
          }
        } : undefined}
        onHoverChange={setToastPaused}
        onClose={dismissToast}
      />}
    </main>
  )
}

function App() {
  const { configured, loading, user, profileError, retryProfile, signOut } = useAuth()
  const atLogin = /^\/login\/?$/.test(window.location.pathname)

  useEffect(() => {
    if (atLogin && configured && user && !loading && !profileError) {
      window.history.replaceState(window.history.state, '', '/')
    }
  }, [atLogin, configured, user, loading, profileError])

  if (loading) {
    return (
      <main className="flex h-full items-center justify-center bg-slate-950 text-white">
        <div className="text-center">
          <Droplets className="mx-auto mb-3 size-8 animate-pulse text-sky-300" />
          <p className="text-sm font-semibold">Đang kiểm tra phiên đăng nhập...</p>
        </div>
      </main>
    )
  }

  if ((configured || atLogin) && !user) return <LoginPage />
  if (configured && profileError) {
    let title = 'Không tải được quyền truy cập'
    if (profileError.code?.startsWith('DATABASE_')) title = 'Cơ sở dữ liệu chưa sẵn sàng'
    if (profileError.code === 'USER_NOT_PROVISIONED') title = 'Tài khoản chưa được cấp quyền'
    if (profileError.status === 401) title = 'Cần đăng nhập lại'

    return (
      <main className="flex h-full items-center justify-center bg-slate-950 p-4 text-white">
        <section className="w-full max-w-md rounded-2xl border border-white/10 bg-white/10 p-6 text-center">
          <AlertTriangle className="mx-auto mb-3 size-8 text-amber-300" />
          <h1 className="text-lg font-bold">{title}</h1>
          <p className="mt-2 text-sm text-slate-300">{profileError.message}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {profileError.status !== 401 && (
              <button type="button" className="ghost-btn bg-white text-slate-800" onClick={retryProfile}>
                Kiểm tra lại
              </button>
            )}
            <button type="button" className="ghost-btn bg-white text-slate-800" onClick={() => { void signOut() }}>
              Đăng xuất
            </button>
          </div>
        </section>
      </main>
    )
  }
  return <WebGISDashboardPage />
}

function MapViewportController({
  onViewportChange,
}: {
  onViewportChange: (bbox: [number, number, number, number], zoom: number) => void
}) {
  const map = useMap()

  useEffect(() => {
    let timeout: number | undefined
    const emitViewport = () => {
      const bounds = map.getBounds()
      onViewportChange(
        [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()],
        map.getZoom(),
      )
    }
    const scheduleViewport = () => {
      if (timeout !== undefined) window.clearTimeout(timeout)
      timeout = window.setTimeout(emitViewport, 220)
    }

    map.on('moveend zoomend', scheduleViewport)
    scheduleViewport()
    return () => {
      if (timeout !== undefined) window.clearTimeout(timeout)
      map.off('moveend zoomend', scheduleViewport)
    }
  }, [map, onViewportChange])

  return null
}

export default App
