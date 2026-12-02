import { useEffect, useMemo, useRef, useState } from 'react'
import { circleMarker, DomEvent, latLngBounds, type GeoJSON as LeafletGeoJSON, type PathOptions } from 'leaflet'
import { Crosshair, Layers, LocateFixed, Maximize2 } from 'lucide-react'
import { CircleMarker, GeoJSON, MapContainer, Pane, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import { loadOperationalCadLayers } from '../../data/dataService'
import type { AssetCollection, AssetFeature } from '../../types/gis'
import { getFeatureBounds } from '../../utils/geo'
import { MapResizeController } from './MapResizeController'

interface Props {
  className?: string
  position: [number, number] | null
  assets?: AssetFeature[]
  onChange: (position: [number, number]) => void
}

type PickerBasemap = 'streets' | 'satellite'
const NETWORK_PANE = 'incident-location-infrastructure'
const EMPTY_NETWORK: AssetCollection = { type: 'FeatureCollection', features: [] }

const ASSET_STYLES: Record<string, PathOptions> = {
  pipeline: { color: '#2563eb', weight: 2.5, opacity: 0.85 },
  canal: { color: '#15803d', weight: 1.8, opacity: 0.72, fillColor: '#22c55e', fillOpacity: 0.12 },
  supply_zone: { color: '#0d9488', weight: 1.5, opacity: 0.7, fillColor: '#14b8a6', fillOpacity: 0.1 },
  boundary: { color: '#475569', weight: 1.4, opacity: 0.65, dashArray: '5 5', fillOpacity: 0.03 },
  water_plant: { color: '#ffffff', weight: 2, fillColor: '#0f766e', fillOpacity: 0.95 },
  raw_water_lake: { color: '#ffffff', weight: 1.8, fillColor: '#7c3aed', fillOpacity: 0.9 },
}

function computeAssetsBounds(assets: AssetFeature[]) {
  const bounds = latLngBounds([])
  for (const feature of assets) {
    const extent = getFeatureBounds(feature)
    if (extent) bounds.extend(extent)
  }
  return bounds.isValid() ? bounds : null
}

function InfrastructureLayer({ collection }: { collection: AssetCollection }) {
  const layer = useRef<LeafletGeoJSON>(null)
  useEffect(() => {
    layer.current?.clearLayers().addData(collection)
  }, [collection])

  return (
    <GeoJSON
      ref={layer}
      data={EMPTY_NETWORK}
      interactive={false}
      style={(feature) => ASSET_STYLES[String(feature?.properties?.type)] ?? { color: '#0284c7', weight: 2, opacity: 0.7 }}
      pointToLayer={(feature, latlng) => {
        const type = String(feature.properties?.type)
        const style = ASSET_STYLES[type] ?? { color: '#ffffff', weight: 1.5, fillColor: '#0284c7', fillOpacity: 0.9 }
        const radius = type === 'water_plant' ? 7 : type === 'raw_water_lake' ? 6 : 4.5
        return circleMarker(latlng, { ...style, radius, pane: NETWORK_PANE, interactive: false })
      }}
    />
  )
}

function PickLocation({ onChange }: Pick<Props, 'onChange'>) {
  const map = useMapEvents({
    click: (event) => {
      const point = map.wrapLatLng(event.latlng)
      onChange([point.lat, point.lng])
    },
  })
  return null
}

function MapViewController({
  position,
  focusTrigger,
  assetsBounds,
  initialFitReady,
  fitNetworkTrigger,
}: {
  position: [number, number] | null
  focusTrigger: number
  assetsBounds: ReturnType<typeof latLngBounds> | null
  initialFitReady: boolean
  fitNetworkTrigger: number
}) {
  const map = useMap()
  const latitude = position?.[0]
  const longitude = position?.[1]
  const didInitialFit = useRef(false)
  const lastFitTrigger = useRef(0)

  useEffect(() => {
    if (latitude !== undefined && longitude !== undefined) {
      map.panTo([latitude, longitude], { animate: focusTrigger > 0 })
    }
  }, [latitude, longitude, focusTrigger, map])

  useEffect(() => {
    if (!assetsBounds) return
    if (fitNetworkTrigger !== lastFitTrigger.current) {
      lastFitTrigger.current = fitNetworkTrigger
      didInitialFit.current = true
      map.fitBounds(assetsBounds, { padding: [24, 24], maxZoom: 14, animate: true })
    } else if (initialFitReady && !didInitialFit.current && latitude === undefined && longitude === undefined) {
      didInitialFit.current = true
      map.fitBounds(assetsBounds, { padding: [24, 24], maxZoom: 14, animate: false })
    }
  }, [fitNetworkTrigger, initialFitReady, assetsBounds, latitude, longitude, map])

  return null
}

export function IncidentLocationPicker({ position, assets = EMPTY_NETWORK.features, onChange, className = 'h-56' }: Props) {
  const [mapStyle, setMapStyle] = useState<PickerBasemap>('streets')
  const [showNetwork, setShowNetwork] = useState(true)
  const [referenceFeatures, setReferenceFeatures] = useState<AssetFeature[] | null>(null)
  const [focusTrigger, setFocusTrigger] = useState(0)
  const [fitNetworkTrigger, setFitNetworkTrigger] = useState(0)
  const [locating, setLocating] = useState(false)
  const [geoMessage, setGeoMessage] = useState('')
  const topControlsRef = useRef<HTMLDivElement>(null)
  const bottomControlsRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true
    void loadOperationalCadLayers().then((layers) => {
      if (active) setReferenceFeatures(Object.values(layers).flatMap((layer) => layer.features))
    }, () => {
      if (active) setReferenceFeatures([])
    })
    return () => {
      active = false
    }
  }, [])

  const networkCollection = useMemo<AssetCollection>(() => {
    const currentCodes = new Set(assets.map(({ properties }) => properties.assetCode || properties.id))
    const reference = referenceFeatures?.filter(({ properties }) => !currentCodes.has(properties.id)) ?? []
    return {
      type: 'FeatureCollection',
      features: [...reference, ...assets].filter((asset) => asset.geometry && asset.properties.type !== 'label'),
    }
  }, [assets, referenceFeatures])

  const assetsBounds = useMemo(() => computeAssetsBounds(networkCollection.features), [networkCollection])

  useEffect(() => {
    for (const el of [topControlsRef.current, bottomControlsRef.current]) {
      if (!el) continue
      DomEvent.disableClickPropagation(el)
      DomEvent.disableScrollPropagation(el)
    }
  }, [])

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setGeoMessage('Trình duyệt không hỗ trợ định vị GPS.')
      return
    }
    setLocating(true)
    setGeoMessage('')
    navigator.geolocation.getCurrentPosition(
      (result) => {
        setLocating(false)
        onChange([result.coords.latitude, result.coords.longitude])
        setFocusTrigger((count) => count + 1)
      },
      () => {
        setLocating(false)
        setGeoMessage('Không thể lấy vị trí thiết bị. Hãy bấm trực tiếp trên bản đồ.')
      },
      { enableHighAccuracy: true, timeout: 8000 },
    )
  }

  return (
    <div
      className={`relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100 shadow-inner cursor-crosshair ${className}`}
      aria-label="Bản đồ chọn vị trí sự cố"
    >
      <MapContainer
        center={position ?? [10.8845, 106.4255]}
        zoom={position ? 14 : 13}
        className="h-full w-full"
        zoomControl={false}
        scrollWheelZoom
        preferCanvas
      >
        <TileLayer
          key={mapStyle}
          attribution={
            mapStyle === 'streets'
              ? '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              : '&copy; Esri'
          }
          url={
            mapStyle === 'streets'
              ? 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
              : 'https://services.arcgisonline.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
          }
          maxNativeZoom={19}
          maxZoom={21}
        />
        {showNetwork && networkCollection.features.length > 0 && (
          <Pane name={NETWORK_PANE} style={{ zIndex: 390 }}>
            <InfrastructureLayer collection={networkCollection} />
          </Pane>
        )}
        {position && (
          <>
            <CircleMarker
              center={position}
              radius={15}
              pathOptions={{ color: '#dc2626', weight: 1.5, fillColor: '#dc2626', fillOpacity: 0.16 }}
            />
            <CircleMarker
              center={position}
              radius={6.5}
              pathOptions={{ color: '#ffffff', weight: 2, fillColor: '#dc2626', fillOpacity: 1 }}
            />
          </>
        )}
        <PickLocation onChange={onChange} />
        <MapViewController
          position={position}
          focusTrigger={focusTrigger}
          assetsBounds={assetsBounds}
          initialFitReady={showNetwork && referenceFeatures !== null}
          fitNetworkTrigger={fitNetworkTrigger}
        />
        <MapResizeController />
      </MapContainer>

      {/* Top floating bar */}
      <div
        ref={topControlsRef}
        className="pointer-events-none absolute inset-x-2.5 top-2.5 z-[600] flex items-start justify-between gap-2"
      >
        <div className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm backdrop-blur-sm">
          <span
            className={`size-2 shrink-0 rounded-full ${position ? 'bg-rose-600' : 'bg-amber-500'}`}
          />
          <span>
            {position ? 'Đã ghim vị trí · bấm điểm khác để dời' : 'Bấm trực tiếp vào điểm xảy ra sự cố'}
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowNetwork((prev) => !prev)}
            aria-pressed={showNetwork}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold shadow-sm backdrop-blur-sm transition ${
              showNetwork
                ? 'border-teal-600/30 bg-teal-700 text-white'
                : 'border-slate-200/90 bg-white/95 text-slate-600 hover:bg-slate-50'
            }`}
            title="Bật/tắt lớp mạng lưới hạ tầng trên bản đồ chọn vị trí"
          >
            <Layers className="size-3" />
            Hạ tầng
          </button>
          <div className="flex items-center gap-0.5 rounded-lg border border-slate-200/90 bg-white/95 p-0.5 shadow-sm backdrop-blur-sm">
            {(
              [
                ['streets', 'Bản đồ'],
                ['satellite', 'Vệ tinh'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setMapStyle(key)}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                  mapStyle === key
                    ? 'bg-teal-700 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom floating bar */}
      <div
        ref={bottomControlsRef}
        className="pointer-events-none absolute inset-x-2.5 bottom-2.5 z-[600] flex items-end justify-between gap-2"
      >
        <div className="pointer-events-auto">
          {geoMessage && (
            <span className="inline-block rounded-lg border border-amber-200 bg-white/95 px-2.5 py-1 text-[11px] font-medium text-amber-800 shadow-sm backdrop-blur-sm">
              {geoMessage}
            </span>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          {assetsBounds && (
            <button
              type="button"
              onClick={() => setFitNetworkTrigger((count) => count + 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200/90 bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm backdrop-blur-sm transition hover:bg-slate-50"
              title="Thu phóng về khu vực mạng lưới hạ tầng"
            >
              <Maximize2 className="size-3 text-teal-700" />
              Về mạng lưới
            </button>
          )}
          {position && (
            <button
              type="button"
              onClick={() => setFocusTrigger((count) => count + 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200/90 bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm backdrop-blur-sm transition hover:bg-slate-50"
            >
              <LocateFixed className="size-3.5 text-teal-700" />
              Căn giữa
            </button>
          )}
          <button
            type="button"
            disabled={locating}
            onClick={handleUseMyLocation}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200/90 bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm backdrop-blur-sm transition hover:bg-slate-50 disabled:opacity-60"
          >
            <Crosshair className="size-3.5 text-teal-700" />
            {locating ? 'Đang định vị...' : 'Vị trí GPS'}
          </button>
        </div>
      </div>
    </div>
  )
}
