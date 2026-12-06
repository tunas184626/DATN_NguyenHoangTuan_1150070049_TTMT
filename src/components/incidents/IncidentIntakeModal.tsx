import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { CRS, LineUtil } from 'leaflet'
import {
  AlertCircle,
  Check,
  ChevronDown,
  ClipboardList,
  Droplets,
  ExternalLink,
  Gauge,
  ImagePlus,
  LoaderCircle,
  MapPin,
  RotateCw,
  Search,
  SlidersHorizontal,
  Waves,
  X,
  Zap,
} from 'lucide-react'
import { loadOperationalCadLayers } from '../../data/dataService'
import { useDeviceLocation } from '../../hooks/useDeviceLocation'
import { ApiRequestError, apiRequest } from '../../services/apiClient'
import type {
  AssetCollection,
  AssetFeature,
  IncidentAnchor,
  IncidentIntake,
  IncidentSeverity,
  IncidentType,
  NewIncidentInput,
} from '../../types/gis'
import { formatAssetType } from '../../utils/asset'
import { parseIncidentPosition } from '../../utils/coordinates'
import type { DeviceLocation } from '../../utils/deviceLocation'
import {
  DETECTION_CHANNEL_LABELS,
  parseDetectedAt,
  SERVICE_IMPACT_LABELS,
  toLocalDateTimeInput,
  validateIncidentDetails,
  validateIncidentPhotos,
} from '../../utils/incidentIntake'
import { formatIncidentType, getIncidentSeverityMeta } from '../../utils/status'
import { IncidentLocationPicker } from '../map/IncidentLocationPicker'
import { CustomSelect } from '../ui/CustomSelect'

interface IncidentIntakeModalProps {
  anchor: IncidentAnchor | null
  availableAssets: AssetFeature[]
  online: boolean
  onClose: () => void
  onSubmit: (input: NewIncidentInput) => Promise<void>
}

interface AddressSuggestion {
  address: string
  precision: 'house' | 'street' | 'area'
}

type AddressLookup =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'result'; precision: AddressSuggestion['precision'] }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const SEVERITIES: IncidentSeverity[] = ['low', 'medium', 'high']
const FIELD = 'field-input !min-w-0 !border-slate-200 !bg-white !px-3 !py-2 !text-sm !leading-snug'
const VALIDATED_FIELD = `${FIELD} aria-[invalid=true]:!border-rose-500 aria-[invalid=true]:!ring-1 aria-[invalid=true]:!ring-rose-200`
const REQUIRED_LABEL = 'text-[13px] font-semibold text-rose-700'

const INCIDENT_TYPE_META: {
  type: IncidentType
  icon: typeof Droplets
}[] = [
  { type: 'leak', icon: Droplets },
  { type: 'pressure_loss', icon: Gauge },
  { type: 'pipe_burst', icon: Zap },
  { type: 'turbid_water', icon: Waves },
  { type: 'need_inspection', icon: Search },
]

const SEVERITY_PILL_STYLE: Record<IncidentSeverity, { dot: string; active: string }> = {
  low: {
    dot: 'bg-sky-500',
    active: 'border-sky-400 bg-sky-50 text-sky-900 ring-1 ring-sky-200/80',
  },
  medium: {
    dot: 'bg-amber-500',
    active: 'border-amber-400 bg-amber-50 text-amber-950 ring-1 ring-amber-200/80',
  },
  high: {
    dot: 'bg-rose-600',
    active: 'border-rose-400 bg-rose-50 text-rose-900 ring-1 ring-rose-200/80',
  },
}

const DESCRIPTION_SUGGESTIONS: Record<IncidentType, { label: string; text: string }[]> = {
  leak: [
    {
      label: 'Rỉ nước mặt đường',
      text: 'Phát hiện nước rỉ liên tục trên mặt đường gần cụm van phân phối, cần kiểm tra mối nối.',
    },
    {
      label: 'Rò cổ đai / mối nối',
      text: 'Rò rỉ nước sạch tại cổ đai khởi thủy tuyến ống nhánh, tạo vũng đọng ven lề.',
    },
  ],
  pressure_loss: [
    {
      label: 'Nước yếu giờ cao điểm',
      text: 'Áp lực nước suy giảm rõ rệt tại các hộ cuối tuyến trong khung giờ cao điểm.',
    },
    {
      label: 'Giảm lưu lượng nhánh',
      text: 'Lưu lượng cấp nước yếu bất thường trên nhánh phân phối, cần kiểm tra van điều áp.',
    },
  ],
  pipe_burst: [
    {
      label: 'Nước phun mạnh mặt đường',
      text: 'Nước phun mạnh trên mặt đường nghi vỡ tuyến ống phân phối, cần cô lập van khẩn.',
    },
    {
      label: 'Vỡ ống gây xói lở',
      text: 'Xói lở nền đường do vỡ ống ngầm sau tải trọng xe lớn, ảnh hưởng cấp nước khu vực.',
    },
  ],
  turbid_water: [
    {
      label: 'Nước có màu đục nhẹ',
      text: 'Nước tại điểm xả kiểm tra có màu đục nhẹ sau đợt điều tiết mạng lưới, cần súc xả tuyến.',
    },
    {
      label: 'Có cặn cuối nhánh',
      text: 'Ghi nhận phản ánh nước có cặn mịn tại cuối nhánh cấp nước khu dân cư.',
    },
  ],
  need_inspection: [
    {
      label: 'Lệch nắp hầm van',
      text: 'Nắp hầm van có dấu hiệu xê dịch sau thi công hạ tầng lân cận, cần kiểm tra hiện trường.',
    },
    {
      label: 'Kiểm tra hành lang ống',
      text: 'Cần kiểm tra thực tế hành lang tuyến ống và đối chiếu mốc kỹ thuật trên mạng lưới.',
    },
  ],
}

const FIELD_TEMPLATES: {
  type: IncidentType
  severity: IncidentSeverity
  nearbyPosition: [number, number]
  description: string
  impact: IncidentIntake['serviceImpact']
}[] = [
  {
    type: 'leak',
    severity: 'medium',
    nearbyPosition: [10.88465, 106.42552],
    description: 'Nước rỉ liên tục qua khe mặt đường, tạo vũng nhỏ gần cụm tủ van phân phối.',
    impact: 'none',
  },
  {
    type: 'pressure_loss',
    severity: 'medium',
    nearbyPosition: [10.90716, 106.41068],
    description: 'Các hộ cuối tuyến phản ánh áp lực nước giảm trong khung giờ cao điểm sáng.',
    impact: 'reduced',
  },
  {
    type: 'pipe_burst',
    severity: 'high',
    nearbyPosition: [10.85642, 106.44218],
    description: 'Nước trào mạnh lên mặt đường nghi vỡ ống phân phối, cần đóng van cô lập.',
    impact: 'interrupted',
  },
  {
    type: 'turbid_water',
    severity: 'medium',
    nearbyPosition: [10.94067, 106.44859],
    description: 'Mẫu nước kiểm tra có độ đục nhẹ sau khi khôi phục áp lực trên tuyến.',
    impact: 'unknown',
  },
  {
    type: 'need_inspection',
    severity: 'low',
    nearbyPosition: [10.86719, 106.39631],
    description: 'Nắp hầm van bị lệch sau thi công mặt đường, đề nghị kiểm tra và gia cố lại.',
    impact: 'none',
  },
]

function pickNextTemplateIndex(previous: number): number {
  const count = FIELD_TEMPLATES.length - (previous < 0 ? 0 : 1)
  const draw = Math.floor(Math.random() * count)
  return previous >= 0 && draw >= previous ? draw + 1 : draw
}

function findNearestPipeline([lat, lng]: [number, number], assets: AssetFeature[]) {
  // Use the picker's projection so the point lies on the rendered CAD segment.
  const projection = CRS.EPSG3857
  const target = projection.project({ lat, lng })
  let closest: { asset: AssetFeature; point: ReturnType<typeof projection.project>; distance: number } | null = null

  for (const asset of assets) {
    if (asset.properties.type !== 'pipeline') continue
    const geometry = asset.geometry
    const lines = geometry.type === 'LineString' ? [geometry.coordinates]
      : geometry.type === 'MultiLineString' ? geometry.coordinates : []

    for (const line of lines) {
      const points = line.map(([lng, lat]) => projection.project({ lat, lng }))
      for (let index = 1; index < points.length; index++) {
        const point = LineUtil.closestPointOnSegment(target, points[index - 1]!, points[index]!)
        const distance = point.distanceTo(target)
        if (Number.isFinite(distance) && (!closest || distance < closest.distance)) {
          closest = { asset, point, distance }
        }
      }
    }
  }

  return closest && { asset: closest.asset, position: projection.unproject(closest.point) }
}

function PhotoPreview({ file, onRemove }: { file: File; onRemove: () => void }) {
  const imageRef = useRef<HTMLImageElement>(null)

  useEffect(() => {
    const url = URL.createObjectURL(file)
    if (imageRef.current) imageRef.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])

  return (
    <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-white">
      <img ref={imageRef} alt={file.name} className="h-16 w-full object-cover" />
      <button
        type="button"
        aria-label={`Bỏ ảnh ${file.name}`}
        onClick={onRemove}
        className="absolute right-1 top-1 rounded-full bg-slate-900/80 p-1 text-white hover:bg-rose-700"
      >
        <X className="size-3" />
      </button>
    </div>
  )
}

export function IncidentIntakeModal({
  anchor,
  availableAssets,
  online,
  onClose,
  onSubmit,
}: IncidentIntakeModalProps) {
  const [incidentType, setIncidentType] = useState<IncidentType>('leak')
  const [severity, setSeverity] = useState<IncidentSeverity>('medium')
  const [address, setAddress] = useState(anchor?.address.trim() || anchor?.origin.featureName || '')
  const [addressMode, setAddressMode] = useState<'automatic' | 'manual' | 'template'>('automatic')
  const [addressFromMap, setAddressFromMap] = useState(false)
  const [addressLookup, setAddressLookup] = useState<AddressLookup | null>(null)
  const [addressLookupRevision, setAddressLookupRevision] = useState(0)
  const [latitude, setLatitude] = useState(anchor?.position?.[0].toFixed(6) ?? '')
  const [longitude, setLongitude] = useState(anchor?.position?.[1].toFixed(6) ?? '')
  const [showManualCoords, setShowManualCoords] = useState(false)
  const [locationEdited, setLocationEdited] = useState(false)
  const [deviceLocation, setDeviceLocation] = useState<DeviceLocation | null>(null)
  const { locate, cancel: cancelLocation, locating, error: locationError } = useDeviceLocation()
  const [description, setDescription] = useState('')
  const [detectionChannel, setDetectionChannel] = useState<IncidentIntake['detectionChannel']>('site_inspection')
  const [serviceImpact, setServiceImpact] = useState<IncidentIntake['serviceImpact']>('unknown')
  const [initialResponse, setInitialResponse] = useState('')
  const [detectedAt, setDetectedAt] = useState(toLocalDateTimeInput)
  const [imageFiles, setImageFiles] = useState<File[]>([])
  const [assetIds, setAssetIds] = useState<string[]>(
    anchor?.assetId && (!online || UUID.test(anchor.assetId)) ? [anchor.assetId] : [],
  )
  const [referenceFeatures, setReferenceFeatures] = useState<AssetFeature[] | null>(null)
  const [templateRevision, setTemplateRevision] = useState(0)
  const [error, setError] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const previousTemplateIndex = useRef(-1)
  const submissionActive = useRef(false)
  const addressRequest = useRef<AbortController | null>(null)

  const titleId = useId()
  const dialogRef = useRef<HTMLFormElement>(null)
  const mapRef = useRef<HTMLElement>(null)
  const addressRef = useRef<HTMLInputElement>(null)
  const descriptionRef = useRef<HTMLTextAreaElement>(null)
  const detectedAtRef = useRef<HTMLInputElement>(null)
  const additionalRef = useRef<HTMLDetailsElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const position = parseIncidentPosition(latitude, longitude)
  const [lookupLatitude, lookupLongitude] = position ?? []
  const usedTemplate = templateRevision > 0
  const source = usedTemplate ? null : anchor
  const addressProblem = address.trim().length < 3 || address.trim().length > 1000
  const lookingUpAddress = addressLookup?.status === 'loading'
  const descriptionProblem = description.trim().length < 10 || description.trim().length > 5000
  const partialCoordsInvalid = Boolean((latitude.trim() || longitude.trim()) && !position)

  const needsReferenceNetwork = availableAssets.length < 100 || !availableAssets.some(({ properties, geometry }) =>
    properties.type === 'pipeline' && (geometry?.type === 'LineString' || geometry?.type === 'MultiLineString'),
  )
  const networkReady = !needsReferenceNetwork || referenceFeatures !== null
  const networkCollection = useMemo<AssetCollection>(() => {
    const currentCodes = new Set(availableAssets.map(({ properties }) => properties.assetCode || properties.id))
    const reference = referenceFeatures?.filter(({ properties }) => !currentCodes.has(properties.id)) ?? []
    return {
      type: 'FeatureCollection',
      features: [...reference, ...availableAssets].filter((asset) => asset.geometry && asset.properties.type !== 'label'),
    }
  }, [availableAssets, referenceFeatures])

  const assetOptions = useMemo(
    () =>
      availableAssets
        .filter((asset) => (!online || UUID.test(asset.properties.id)) && !assetIds.includes(asset.properties.id))
        .map((asset) => ({
          value: asset.properties.id,
          label: asset.properties.name,
          sublabel: formatAssetType(asset.properties.type),
        })),
    [availableAssets, assetIds, online],
  )

  useEffect(() => {
    if (!needsReferenceNetwork) return
    let active = true
    void loadOperationalCadLayers().then(
      (layers) => {
        if (active) setReferenceFeatures(Object.values(layers).flatMap((layer) => layer.features))
      },
      () => {
        if (active) setReferenceFeatures([])
      },
    )
    return () => { active = false }
  }, [needsReferenceNetwork])

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialogRef.current?.focus()
    return () => {
      document.body.style.overflow = previousOverflow
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [])

  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (!dirty && !submitting) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [dirty, submitting])

  useEffect(() => {
    if (addressMode !== 'automatic' || lookupLatitude === undefined || lookupLongitude === undefined) return

    const request = new AbortController()
    addressRequest.current = request
    let timer = window.setTimeout(() => {
      void lookup(4)
    }, 400)

    async function lookup(retriesLeft: number) {
      if (request.signal.aborted) return
      setAddressLookup({ status: 'loading' })
      try {
        const { suggestion } = await apiRequest<{ suggestion: AddressSuggestion | null }>(
          '/geocoding/reverse',
          {
            method: 'POST',
            body: JSON.stringify({ latitude: lookupLatitude, longitude: lookupLongitude }),
            signal: request.signal,
          },
          7_000,
        )
        if (request.signal.aborted) return
        if (suggestion) {
          setAddress(suggestion.address)
          setAddressFromMap(true)
          setAddressLookup({ status: 'result', precision: suggestion.precision })
        } else {
          setAddressLookup({ status: 'error', message: 'Chưa tìm thấy địa chỉ gần ghim — vui lòng nhập tay.' })
        }
      } catch (reason) {
        if (request.signal.aborted) return
        const apiErr = reason instanceof ApiRequestError ? reason : null
        if (apiErr?.code === 'GEOCODING_BUSY' && retriesLeft > 0) {
          timer = window.setTimeout(() => {
            void lookup(retriesLeft - 1)
          }, 1_150)
          return
        }
        setAddressLookup({
          status: 'error',
          message: apiErr?.code?.startsWith('GEOCODING_')
            ? apiErr.message
            : 'Chưa tra được địa chỉ tự động — bạn có thể nhập trực tiếp.',
        })
      }
    }

    return () => {
      window.clearTimeout(timer)
      request.abort()
      if (addressRequest.current === request) addressRequest.current = null
    }
  }, [addressMode, addressLookupRevision, lookupLatitude, lookupLongitude])

  const requestClose = () => {
    if (!submissionActive.current && (!dirty || window.confirm('Bỏ thay đổi trong phiếu này?'))) onClose()
  }

  const clearAddressLookup = () => {
    addressRequest.current?.abort()
    addressRequest.current = null
    setAddressLookup(null)
  }

  const editAddress = (value: string) => {
    clearAddressLookup()
    setAddressMode('manual')
    setAddressFromMap(false)
    setAddress(value)
    setDirty(true)
    setError('')
  }

  const retryAddressLookup = () => {
    clearAddressLookup()
    setAddressMode('automatic')
    setAddressLookupRevision((revision) => revision + 1)
  }

  const changePosition = (lat: string, lng: string, fix: DeviceLocation | null = null) => {
    if (!fix) cancelLocation()
    const nextPosition = parseIncidentPosition(lat, lng)
    if (nextPosition?.[0] !== lookupLatitude || nextPosition?.[1] !== lookupLongitude) {
      clearAddressLookup()
      if (addressMode !== 'manual') {
        setAddress('')
        setAddressFromMap(false)
        setAddressMode('automatic')
      }
    }
    setLatitude(lat)
    setLongitude(lng)
    setDeviceLocation(fix)
    setLocationEdited(true)
    setDirty(true)
    setError('')
  }

  const fillFieldTemplate = () => {
    if (submissionActive.current) return
    const index = pickNextTemplateIndex(previousTemplateIndex.current)
    const item = FIELD_TEMPLATES[index]!
    const pipeline = findNearestPipeline(item.nearbyPosition, networkCollection.features)
    if (!pipeline) {
      setError('Chưa có tuyến ống CAD để đặt ghim mẫu. Bạn có thể chọn vị trí trên bản đồ.')
      return
    }

    previousTemplateIndex.current = index
    const { assetCode, id, address: pipelineAddress } = pipeline.asset.properties
    cancelLocation()
    clearAddressLookup()
    setLatitude(pipeline.position.lat.toFixed(8))
    setLongitude(pipeline.position.lng.toFixed(8))
    setDeviceLocation(null)
    setLocationEdited(true)
    setAddressMode('template')
    setAddressFromMap(false)
    setIncidentType(item.type)
    setSeverity(item.severity)
    setAddress(pipelineAddress?.trim() || `Tuyến ống ${assetCode || id}`)
    setDescription(item.description)
    setDetectedAt(toLocalDateTimeInput())
    setDetectionChannel('field_report')
    setServiceImpact(item.impact)
    setInitialResponse('')
    setAttempted(false)
    setDirty(true)
    setError('')
    setTemplateRevision((revision) => revision + 1)
  }

  const addPhotos = (files: File[]) => {
    if (fileInputRef.current) fileInputRef.current.value = ''
    if (!files.length) return
    const combined = [...imageFiles, ...files]
    const message = validateIncidentPhotos(combined)
    setError(message ?? '')
    if (!message) setImageFiles(combined)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submissionActive.current || locating) return
    setAttempted(true)
    if (!position) {
      setError('Vui lòng chạm vào bản đồ bên trái để chọn vị trí sự cố.')
      mapRef.current?.focus()
      return
    }
    if (addressProblem) {
      setError('Vui lòng nhập địa chỉ hoặc mốc vị trí (tối thiểu 3 ký tự).')
      addressRef.current?.focus()
      return
    }

    const timestamp = parseDetectedAt(detectedAt)
    const message =
      validateIncidentDetails(description, detectedAt, initialResponse) ?? validateIncidentPhotos(imageFiles)
    if (message) {
      setError(message)
      if (descriptionProblem) descriptionRef.current?.focus()
      else if (!timestamp && additionalRef.current) {
        additionalRef.current.open = true
        detectedAtRef.current?.focus()
      }
      return
    }
    if (!timestamp) return

    submissionActive.current = true
    clearAddressLookup()
    setSubmitting(true)
    setError('')
    try {
      await onSubmit({
        name: `${formatIncidentType(incidentType)} tại ${(source?.origin.featureName || address.trim()).slice(0, 160)}`,
        incidentCode: `SC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        incidentType,
        severity,
        status: 'new',
        description: description.trim(),
        address: address.trim(),
        reportedDate: detectedAt.slice(0, 10),
        reportedAt: timestamp,
        latitude: position[0],
        longitude: position[1],
        imageFiles: online ? imageFiles : [],
        notes: [],
        assetIds,
        googleMapsUrl: `https://www.google.com/maps?q=${position[0]},${position[1]}`,
        origin: source
          ? {
              ...source.origin,
              coordinateMethod: deviceLocation
                ? 'device'
                : locationEdited
                  ? 'manual'
                  : source.origin.coordinateMethod,
            }
          : undefined,
        intake: {
          detectionChannel,
          serviceImpact,
          initialResponse: initialResponse.trim(),
          detectedAt: timestamp,
          locationConfirmed: true,
          deviceLocation: deviceLocation
            ? { accuracyMeters: deviceLocation.accuracyMeters, capturedAt: deviceLocation.capturedAt }
            : undefined,
          addressSource: addressFromMap ? 'openstreetmap' : undefined,
        },
      })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Chưa lưu được sự cố. Vui lòng thử lại.')
    } finally {
      submissionActive.current = false
      setSubmitting(false)
    }
  }

  const quickSuggestions = DESCRIPTION_SUGGESTIONS[incidentType]
  const extraCount = imageFiles.length + assetIds.length + (initialResponse.trim() ? 1 : 0)

  return (
    <div
      className="fixed inset-0 z-[1400] flex items-center justify-center bg-slate-950/55 p-2 backdrop-blur-[2px] sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose()
      }}
    >
      <form
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={submitting}
        noValidate
        onSubmit={handleSubmit}
        onChangeCapture={() => {
          setDirty(true)
          setError('')
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            requestClose()
          }
          if (event.key !== 'Tab') return
          const controls = Array.from(
            dialogRef.current?.querySelectorAll<HTMLElement>(
              'button, input, select, textarea, summary, a[href], [tabindex="0"]',
            ) ?? [],
          ).filter((item) => !item.matches(':disabled, [tabindex="-1"]') && item.getClientRects().length > 0)
          const active = controls.indexOf(document.activeElement as HTMLElement)
          if (active === -1 || (event.shiftKey ? active === 0 : active === controls.length - 1)) {
            event.preventDefault()
            const next = event.shiftKey ? controls.at(-1) : controls[0]
            next?.focus()
          }
        }}
        className="flex max-h-[calc(100dvh-1rem)] w-full max-w-[1080px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl outline-none sm:max-h-[calc(100dvh-2rem)]"
      >
        {/* Header */}
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h2 id={titleId} className="text-base font-bold text-slate-900 sm:text-lg">
              Phiếu tiếp nhận sự cố mạng lưới
            </h2>
            {source && (
              <span className="max-w-xs truncate rounded-full border border-water-200 bg-water-50 px-2.5 py-0.5 text-xs font-medium text-water-800">
                {source.origin.featureName}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={fillFieldTemplate}
              disabled={submitting || !networkReady}
              title={networkReady ? 'Điền nhanh một tình huống mẫu' : 'Đang tải tuyến ống CAD'}
              className="ghost-btn !h-8 !gap-1.5 !border-slate-200 !bg-slate-50/70 !px-2.5 !text-xs !font-semibold !text-slate-700 hover:!border-water-300 hover:!bg-water-50 hover:!text-water-900 disabled:opacity-50"
            >
              <ClipboardList className="size-3.5 text-water-700" aria-hidden="true" />
              Điền mẫu
            </button>
            <button
              type="button"
              onClick={requestClose}
              disabled={submitting}
              aria-label="Đóng ghi nhận sự cố"
              className="ghost-btn !h-8 !w-8 !border-transparent !p-0 text-slate-500 hover:!border-slate-200 hover:!bg-slate-100 hover:!text-slate-800"
            >
              <X className="size-4" />
            </button>
          </div>
        </header>

        {error && (
          <p
            role="alert"
            className="flex shrink-0 items-center gap-2 border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs font-medium text-rose-800 sm:px-5 sm:text-sm"
          >
            <AlertCircle className="size-4 shrink-0 text-rose-600" aria-hidden="true" />
            {error}
          </p>
        )}

        {/* Split Body */}
        <div className="relative isolate min-h-0 min-w-0 flex-1 overflow-y-auto">
          <fieldset disabled={submitting} className="min-w-0">
            <div className="grid min-w-0 lg:grid-cols-[1.06fr_1fr] lg:divide-x lg:divide-slate-200">
              {/* Left Column: Map & Coordinates */}
              <section
                aria-labelledby={`${titleId}-location`}
                ref={mapRef}
                tabIndex={-1}
                className={`flex min-w-0 flex-col gap-2.5 p-4 outline-none transition sm:p-5 ${
                  attempted && !position ? 'bg-rose-50/40' : 'bg-slate-50/50'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 id={`${titleId}-location`} className={`flex items-center gap-1.5 ${REQUIRED_LABEL}`}>
                    <MapPin className="size-4" aria-hidden="true" />
                    Vị trí sự cố <span aria-hidden="true">*</span>
                  </h3>

                  <div className="flex items-center gap-2 text-xs">
                    {position ? (
                      <>
                        <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-800">
                          {position[0].toFixed(5)}, {position[1].toFixed(5)}
                        </span>
                        <a
                          href={`https://www.google.com/maps?q=${position[0]},${position[1]}`}
                          target="_blank"
                          rel="noreferrer"
                          title="Mở trên Google Maps"
                          className="inline-flex items-center gap-0.5 font-medium text-water-700 hover:underline"
                        >
                          Maps <ExternalLink className="size-3" />
                        </a>
                      </>
                    ) : (
                      <span className="font-medium text-amber-700">Chạm bản đồ để đặt ghim</span>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowManualCoords((open) => !open)}
                      aria-expanded={showManualCoords || partialCoordsInvalid}
                      title="Nhập tọa độ WGS84 thủ công"
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                        showManualCoords || partialCoordsInvalid
                          ? 'border-water-300 bg-water-50 text-water-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
                      }`}
                    >
                      <SlidersHorizontal className="size-3" aria-hidden="true" />
                      Tọa độ
                    </button>
                  </div>
                </div>

                {!position && source?.locationMessage && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                    {source.locationMessage}
                  </p>
                )}

                {(showManualCoords || partialCoordsInvalid) && (
                  <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-2.5">
                    <label className="min-w-0 text-[11px] font-semibold text-slate-600">
                      Vĩ độ (Lat)
                      <input
                        aria-label="Vĩ độ sự cố"
                        type="number"
                        min={-90}
                        max={90}
                        step="any"
                        value={latitude}
                        placeholder="10.884500"
                        aria-invalid={partialCoordsInvalid}
                        onChange={(event) => changePosition(event.target.value, longitude)}
                        className={`${VALIDATED_FIELD} mt-1 !py-1.5 font-mono !text-xs`}
                      />
                    </label>
                    <label className="min-w-0 text-[11px] font-semibold text-slate-600">
                      Kinh độ (Lng)
                      <input
                        aria-label="Kinh độ sự cố"
                        type="number"
                        min={-180}
                        max={180}
                        step="any"
                        value={longitude}
                        placeholder="106.425500"
                        aria-invalid={partialCoordsInvalid}
                        onChange={(event) => changePosition(latitude, event.target.value)}
                        className={`${VALIDATED_FIELD} mt-1 !py-1.5 font-mono !text-xs`}
                      />
                    </label>
                  </div>
                )}

                <IncidentLocationPicker
                  className="h-[240px] sm:h-[340px] lg:h-[380px]"
                  position={position}
                  networkCollection={networkCollection}
                  networkReady={networkReady}
                  deviceLocation={deviceLocation}
                  locating={locating}
                  locationError={locationError}
                  focusRevision={templateRevision}
                  onLocate={() =>
                    locate((fix) =>
                      changePosition(fix.position[0].toFixed(6), fix.position[1].toFixed(6), fix),
                    )
                  }
                  onChange={([lat, lng]) => changePosition(lat.toFixed(6), lng.toFixed(6))}
                  onSuggestAddress={(suggested) =>
                    setAddress((current) => (current.trim() ? current : suggested))
                  }
                />
              </section>

              {/* Right Column: Clean Form Fields */}
              <div className="flex min-w-0 flex-col gap-4 p-4 sm:p-5">
                {/* Incident Type */}
                <div>
                  <span className={`${REQUIRED_LABEL} mb-1.5 block`}>
                    Loại sự cố <span aria-hidden="true">*</span>
                  </span>
                  <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Loại sự cố" aria-required="true">
                    {INCIDENT_TYPE_META.map(({ type, icon: Icon }) => {
                      const active = incidentType === type
                      return (
                        <button
                          key={type}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => {
                            setIncidentType(type)
                            setDirty(true)
                            setError('')
                          }}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                            active
                              ? 'border-water-600 bg-water-600 text-white shadow-sm'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-water-300 hover:bg-water-50/50'
                          }`}
                        >
                          <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                          {formatIncidentType(type)}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Severity */}
                <div>
                  <span className={`${REQUIRED_LABEL} mb-1.5 block`}>
                    Mức độ <span aria-hidden="true">*</span>
                  </span>
                  <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Mức độ" aria-required="true">
                    {SEVERITIES.map((value) => {
                      const active = severity === value
                      const pill = SEVERITY_PILL_STYLE[value]
                      return (
                        <button
                          key={value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => {
                            setSeverity(value)
                            setDirty(true)
                            setError('')
                          }}
                          className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                            active
                              ? pill.active
                              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <span className={`size-2 rounded-full ${pill.dot}`} />
                          {getIncidentSeverityMeta(value).label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Address */}
                <div className="min-w-0">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label htmlFor={`${titleId}-address`} className={REQUIRED_LABEL}>
                      Địa chỉ / Mốc vị trí <span aria-hidden="true">*</span>
                    </label>
                    {position && (
                      <button
                        type="button"
                        onClick={retryAddressLookup}
                        disabled={locating || lookingUpAddress}
                        title="Tra lại địa chỉ theo ghim"
                        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-water-700 transition hover:bg-water-50 disabled:opacity-50"
                      >
                        {lookingUpAddress ? (
                          <LoaderCircle className="size-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <RotateCw className="size-3" aria-hidden="true" />
                        )}
                        {lookingUpAddress ? 'Đang tra…' : 'Tra từ ghim'}
                      </button>
                    )}
                  </div>

                  <input
                    ref={addressRef}
                    id={`${titleId}-address`}
                    type="text"
                    required
                    minLength={3}
                    maxLength={1000}
                    value={address}
                    aria-busy={lookingUpAddress}
                    aria-invalid={attempted && addressProblem}
                    onChange={(event) => editAddress(event.target.value)}
                    placeholder={lookingUpAddress ? 'Đang tự điền theo ghim…' : 'Số nhà, tên đường hoặc mốc gần nhất'}
                    className={VALIDATED_FIELD}
                  />

                  <div role="status" className="text-[11px]">
                    {addressLookup?.status === 'error' && (
                      <p className="mt-1 text-amber-700">{addressLookup.message}</p>
                    )}
                    {addressFromMap && addressLookup?.status !== 'error' && (
                      <p className="mt-1 text-slate-400">
                        Tự điền theo ghim ·{' '}
                        <a
                          href="https://www.openstreetmap.org/copyright"
                          target="_blank"
                          rel="noreferrer"
                          className="underline hover:text-slate-600"
                        >
                          © OpenStreetMap
                        </a>
                      </p>
                    )}
                  </div>
                </div>

                {/* Description */}
                <div className="min-w-0">
                  <label htmlFor={`${titleId}-description`} className={`${REQUIRED_LABEL} mb-1.5 block`}>
                    Mô tả hiện trạng <span aria-hidden="true">*</span>
                  </label>
                  <textarea
                    ref={descriptionRef}
                    id={`${titleId}-description`}
                    required
                    minLength={10}
                    maxLength={5000}
                    rows={2}
                    value={description}
                    aria-invalid={attempted && descriptionProblem}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder="Ghi nhận ngắn dấu hiệu tại hiện trường (tối thiểu 10 ký tự)..."
                    className={VALIDATED_FIELD}
                  />
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {quickSuggestions.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => {
                          setDescription(item.text)
                          setDirty(true)
                          setError('')
                        }}
                        title={item.text}
                        className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-water-300 hover:bg-water-50 hover:text-water-800"
                      >
                        + {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Collapsible Extended Info & Photos */}
                <details
                  ref={additionalRef}
                  className="group rounded-xl border border-slate-200/90 bg-slate-50/50 text-slate-800"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-[13px] font-semibold text-slate-700 hover:bg-slate-100/70 [&::-webkit-details-marker]:hidden">
                    <span className="flex items-center gap-2">
                      Thêm thông tin &amp; ảnh
                      {extraCount > 0 && (
                        <span className="rounded-full bg-water-100 px-2 py-0.5 text-[11px] font-semibold text-water-800">
                          +{extraCount}
                        </span>
                      )}
                    </span>
                    <ChevronDown
                      className="size-4 text-slate-400 transition-transform group-open:rotate-180"
                      aria-hidden="true"
                    />
                  </summary>

                  <div className="grid gap-3 border-t border-slate-200/80 p-3.5">
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <label className="min-w-0 text-xs font-semibold text-rose-700">
                        Thời điểm phát hiện <span aria-hidden="true">*</span>
                        <input
                          ref={detectedAtRef}
                          required
                          type="datetime-local"
                          value={detectedAt}
                          max={toLocalDateTimeInput()}
                          aria-invalid={attempted && !parseDetectedAt(detectedAt)}
                          onChange={(event) => setDetectedAt(event.target.value)}
                          className={`${VALIDATED_FIELD} mt-1 !text-xs font-normal text-slate-700`}
                        />
                      </label>

                      <div className="min-w-0 text-xs font-semibold text-slate-700">
                        <span className="mb-1 block">Ảnh hưởng cấp nước</span>
                        <CustomSelect
                          size="sm"
                          ariaLabel="Ảnh hưởng cấp nước"
                          value={serviceImpact}
                          options={(
                            Object.entries(SERVICE_IMPACT_LABELS) as Array<
                              [IncidentIntake['serviceImpact'], string]
                            >
                          ).map(([value, label]) => ({
                            value,
                            label,
                            dotClass:
                              value === 'interrupted'
                                ? 'bg-rose-500'
                                : value === 'reduced'
                                  ? 'bg-amber-500'
                                  : value === 'none'
                                    ? 'bg-emerald-500'
                                    : 'bg-slate-400',
                          }))}
                          onChange={(next) => {
                            setServiceImpact(next)
                            setDirty(true)
                            setError('')
                          }}
                          disabled={submitting}
                          className="w-full"
                        />
                      </div>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div className="min-w-0 text-xs font-semibold text-slate-700">
                        <span className="mb-1 block">Kênh tiếp nhận</span>
                        <CustomSelect
                          size="sm"
                          ariaLabel="Kênh tiếp nhận"
                          value={detectionChannel}
                          options={(
                            Object.entries(DETECTION_CHANNEL_LABELS) as Array<
                              [IncidentIntake['detectionChannel'], string]
                            >
                          ).map(([value, label]) => ({
                            value,
                            label,
                          }))}
                          onChange={(next) => {
                            setDetectionChannel(next)
                            setDirty(true)
                            setError('')
                          }}
                          disabled={submitting}
                          className="w-full"
                        />
                      </div>

                      <div className="min-w-0 text-xs font-semibold text-slate-700">
                        <span className="mb-1 block">Tài sản liên quan</span>
                        <CustomSelect
                          size="sm"
                          ariaLabel="Tài sản liên quan"
                          value=""
                          placeholder="Chọn tài sản..."
                          options={assetOptions}
                          disabled={submitting || assetIds.length >= 50}
                          onChange={(id) => {
                            if (id) {
                              setAssetIds((ids) => (ids.includes(id) ? ids : [...ids, id]))
                              setDirty(true)
                              setError('')
                            }
                          }}
                          className="w-full"
                        />
                      </div>
                    </div>

                    {assetIds.length > 0 && (
                      <ul className="flex flex-wrap gap-1.5">
                        {assetIds.map((id) => {
                          const label =
                            availableAssets.find((asset) => asset.properties.id === id)?.properties.name ?? id
                          return (
                            <li
                              key={id}
                              className="flex max-w-full items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-700"
                            >
                              <span className="truncate">{label}</span>
                              <button
                                type="button"
                                aria-label={`Bỏ tài sản ${label}`}
                                className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                                onClick={() => {
                                  setAssetIds((ids) => ids.filter((value) => value !== id))
                                  setDirty(true)
                                }}
                              >
                                <X className="size-3" />
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    )}

                    <label className="min-w-0 text-xs font-semibold text-slate-700">
                      Xử lý ban đầu
                      <input
                        type="text"
                        value={initialResponse}
                        onChange={(event) => setInitialResponse(event.target.value)}
                        maxLength={2000}
                        placeholder="VD: Đã báo tổ trực kiểm tra van khóa..."
                        className={`${FIELD} mt-1 !text-xs font-normal`}
                      />
                    </label>

                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-700">
                        <span>Ảnh hiện trường ({imageFiles.length}/3)</span>
                        {online ? (
                          <button
                            type="button"
                            disabled={imageFiles.length >= 3}
                            onClick={() => fileInputRef.current?.click()}
                            className="ghost-btn !h-7 !gap-1 !bg-white !px-2.5 !text-xs disabled:opacity-50"
                          >
                            <ImagePlus className="size-3.5 text-water-700" aria-hidden="true" />
                            Thêm ảnh
                          </button>
                        ) : (
                          <span className="font-normal text-slate-400">Cần kết nối máy chủ</span>
                        )}
                      </div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        hidden
                        disabled={!online || imageFiles.length >= 3}
                        onChange={(event) => addPhotos(Array.from(event.target.files ?? []))}
                      />
                      {imageFiles.length > 0 && (
                        <div className="mt-2 grid grid-cols-3 gap-2">
                          {imageFiles.map((file, index) => (
                            <PhotoPreview
                              key={`${file.name}-${file.lastModified}-${index}`}
                              file={file}
                              onRemove={() => {
                                setImageFiles((files) => files.filter((_, i) => i !== index))
                                setDirty(true)
                                setError('')
                              }}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </details>
              </div>
            </div>
          </fieldset>
        </div>

        {/* Footer */}
        <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-4 py-2.5 sm:px-5">
          <span className="text-xs font-medium text-rose-700">* Thông tin bắt buộc</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={requestClose}
              disabled={submitting}
              className="ghost-btn !h-9 !bg-white !px-3.5"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting || locating}
              className="primary-btn !h-9 !gap-1.5 !px-4 disabled:opacity-60"
            >
              {submitting ? (
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="size-4" aria-hidden="true" />
              )}
              {submitting ? 'Đang lưu…' : online ? 'Ghi nhận sự cố' : 'Lưu trên thiết bị'}
            </button>
          </div>
        </footer>
      </form>
    </div>
  )
}
