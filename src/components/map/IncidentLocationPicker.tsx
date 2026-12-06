import { useEffect, useMemo, useRef, useState } from 'react'
import {
  circleMarker,
  divIcon,
  DomEvent,
  latLngBounds,
  type GeoJSON as LeafletGeoJSON,
  type Marker as LeafletMarker,
  type PathOptions,
} from 'leaflet'
import { Crosshair, Layers, LocateFixed, Maximize2, Navigation, Search, X } from 'lucide-react'
import { GeoJSON, MapContainer, Marker, Pane, useMap, useMapEvents } from 'react-leaflet'
import { loadOperationalCadLayers } from '../../data/dataService'
import type { AssetCollection, AssetFeature } from '../../types/gis'
import { formatAssetType } from '../../utils/asset'
import { parseCoordinatesOrGoogleMapsUrl } from '../../utils/coordinates'
import { formatLocationAccuracy, LOCATION_ACCURACY_TARGET_METERS, type DeviceLocation } from '../../utils/deviceLocation'
import { getFeatureBounds } from '../../utils/geo'
import { normalizeSearchText } from '../../utils/textUtils'
import { BasemapTiles, type BasemapStyle } from './BasemapTiles'
import { DeviceLocationLayer } from './DeviceLocationLayer'
import { MapResizeController } from './MapResizeController'

interface Props {
  className?: string
  position: [number, number] | null
  assets?: AssetFeature[]
  deviceLocation: DeviceLocation | null
  locating: boolean
  locationError: string
  onLocate: () => void
  focusRevision?: number
  onChange: (position: [number, number]) => void
  onSuggestAddress?: (address: string) => void
}

interface SearchSuggestion {
  id: string
  label: string
  sublabel: string
  lat: number
  lng: number
  kind: 'coords' | 'asset'
  suggestedAddress?: string
}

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

const ASSET_SEARCH_PRIORITY: Record<string, number> = {
  water_plant: 0,
  raw_water_lake: 1,
  supply_zone: 2,
  pipeline: 3,
  canal: 4,
  boundary: 5,
}

const PIN_ICON = divIcon({
  className: 'incident-picker-pin',
  html: `<div style="position:relative;width:30px;height:30px;display:flex;align-items:center;justify-content:center;">
    <span style="position:absolute;inset:0;border-radius:9999px;background:rgba(220,38,38,0.2);border:1.5px solid #dc2626;"></span>
    <span style="position:relative;width:13px;height:13px;border-radius:9999px;background:#dc2626;border:2.5px solid #ffffff;box-shadow:0 2px 6px rgba(15,23,42,0.35);"></span>
  </div>`,
  iconSize: [30, 30],
  iconAnchor: [15, 15],
})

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
      style={(feature) => ASSET_STYLES[String(feature?.properties?.type)] ?? { color: '#0284c7', weight: 2, opacity: 0.7 }}
      pointToLayer={(feature, latlng) => {
        const type = String(feature.properties?.type)
        const style = ASSET_STYLES[type] ?? { color: '#ffffff', weight: 1.5, fillColor: '#0284c7', fillOpacity: 0.9 }
        const radius = type === 'water_plant' ? 7 : type === 'raw_water_lake' ? 6 : 4.5
        return circleMarker(latlng, { ...style, radius, pane: NETWORK_PANE })
      }}
      onEachFeature={(feature, featureLayer) => {
        const name = String(feature.properties?.name ?? '').trim()
        if (name) {
          const label = document.createElement('span')
          label.textContent = name
          featureLayer.bindTooltip(label, { sticky: true, direction: 'top', opacity: 0.92 })
        }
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

function DraggablePin({
  position,
  onChange,
}: {
  position: [number, number]
  onChange: (position: [number, number]) => void
}) {
  const markerRef = useRef<LeafletMarker>(null)
  const map = useMap()

  return (
    <Marker
      ref={markerRef}
      position={position}
      icon={PIN_ICON}
      draggable
      eventHandlers={{
        dragend: () => {
          const marker = markerRef.current
          if (!marker) return
          const point = map.wrapLatLng(marker.getLatLng())
          onChange([point.lat, point.lng])
        },
      }}
    />
  )
}

function MapViewController({
  position,
  focusRequest,
  focusRevision,
  assetsBounds,
  initialFitReady,
  fitNetworkTrigger,
}: {
  position: [number, number] | null
  focusRequest: { seq: number; zoom?: number }
  focusRevision: number
  assetsBounds: ReturnType<typeof latLngBounds> | null
  initialFitReady: boolean
  fitNetworkTrigger: number
}) {
  const map = useMap()
  const latitude = position?.[0]
  const longitude = position?.[1]
  const didInitialFit = useRef(false)
  const lastFitTrigger = useRef(0)
  const lastFocusSeq = useRef(0)
  const lastFocusRevision = useRef(0)

  useEffect(() => {
    if (latitude === undefined || longitude === undefined) return
    if (focusRevision !== lastFocusRevision.current) {
      lastFocusRevision.current = focusRevision
      map.stop().setView([latitude, longitude], 16, { animate: false })
    } else if (focusRequest.seq !== lastFocusSeq.current) {
      lastFocusSeq.current = focusRequest.seq
      const targetZoom = focusRequest.zoom ?? Math.max(map.getZoom(), 15)
      map.flyTo([latitude, longitude], targetZoom, { animate: true, duration: 0.55 })
    } else {
      map.panTo([latitude, longitude], { animate: false })
    }
  }, [latitude, longitude, focusRequest.seq, focusRequest.zoom, focusRevision, map])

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

export function IncidentLocationPicker({
  position,
  assets = EMPTY_NETWORK.features,
  deviceLocation,
  locating,
  locationError,
  onLocate,
  focusRevision = 0,
  onChange,
  onSuggestAddress,
  className = 'h-56',
}: Props) {
  const [mapStyle, setMapStyle] = useState<BasemapStyle>('streets')
  const [tileError, setTileError] = useState(false)
  const [tileRevision, setTileRevision] = useState(0)
  const [showNetwork, setShowNetwork] = useState(true)
  const [referenceFeatures, setReferenceFeatures] = useState<AssetFeature[] | null>(null)
  const [focusRequest, setFocusRequest] = useState<{ seq: number; zoom?: number }>({ seq: 0 })
  const [fitNetworkTrigger, setFitNetworkTrigger] = useState(0)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  const topControlsRef = useRef<HTMLDivElement>(null)
  const bottomControlsRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (assets.length >= 100) return
    let active = true
    void loadOperationalCadLayers().then(
      (layers) => {
        if (active) setReferenceFeatures(Object.values(layers).flatMap((layer) => layer.features))
      },
      () => {
        if (active) setReferenceFeatures([])
      },
    )
    return () => {
      active = false
    }
  }, [assets.length])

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

  const parsedCoords = useMemo(() => parseCoordinatesOrGoogleMapsUrl(searchQuery), [searchQuery])

  const localAssetMatches = useMemo<SearchSuggestion[]>(() => {
    const q = normalizeSearchText(searchQuery)
    if (q.length < 2 || parsedCoords) return []

    const matched: Array<{ priority: number; item: SearchSuggestion }> = []
    const seenLabels = new Set<string>()

    for (const feature of networkCollection.features) {
      const p = feature.properties
      const haystack = normalizeSearchText(`${p.name ?? ''} ${p.assetCode ?? ''} ${p.address ?? ''} ${formatAssetType(p.type)}`)
      if (!haystack.includes(q)) continue

      const dedupeKey = `${p.type}:${normalizeSearchText(p.name ?? p.id)}`
      if (seenLabels.has(dedupeKey)) continue

      const bounds = getFeatureBounds(feature)
      if (!bounds) continue
      const [[south, west], [north, east]] = bounds

      seenLabels.add(dedupeKey)
      matched.push({
        priority: ASSET_SEARCH_PRIORITY[p.type] ?? 10,
        item: {
          id: `asset-${p.id}`,
          label: p.name || p.assetCode || p.id,
          sublabel: [formatAssetType(p.type), p.address].filter(Boolean).join(' · '),
          lat: (south + north) / 2,
          lng: (west + east) / 2,
          kind: 'asset',
          suggestedAddress: p.address ? `${p.name} — ${p.address}` : p.name,
        },
      })
    }

    return matched
      .sort((a, b) => a.priority - b.priority || a.item.label.localeCompare(b.item.label, 'vi'))
      .slice(0, 6)
      .map((entry) => entry.item)
  }, [networkCollection.features, parsedCoords, searchQuery])

  const trimmedSearch = searchQuery.trim()
  const externalSearchUrl = !parsedCoords && !/^https?:\/\//i.test(trimmedSearch)
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmedSearch)}`
    : null

  const suggestions = useMemo<SearchSuggestion[]>(() => {
    const items: SearchSuggestion[] = []
    if (parsedCoords) {
      items.push({
        id: 'parsed-coords',
        label: `Ghim tọa độ ${parsedCoords[0].toFixed(6)}, ${parsedCoords[1].toFixed(6)}`,
        sublabel: 'Tách trực tiếp từ tọa độ / link Google Maps',
        lat: parsedCoords[0],
        lng: parsedCoords[1],
        kind: 'coords',
      })
    }
    return [...items, ...localAssetMatches]
  }, [localAssetMatches, parsedCoords])

  const applySuggestion = (item: SearchSuggestion) => {
    onChange([item.lat, item.lng])
    setFocusRequest((prev) => ({ seq: prev.seq + 1, zoom: item.kind === 'coords' ? 17 : 16 }))
    if (item.suggestedAddress && onSuggestAddress) {
      onSuggestAddress(item.suggestedAddress)
    }
    setSearchFocused(false)
  }

  const showDropdown = searchFocused && searchQuery.trim().length >= 2
  const approximateLocation = deviceLocation && deviceLocation.accuracyMeters > LOCATION_ACCURACY_TARGET_METERS

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="relative z-[700]" onBlur={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
          setSearchFocused(false)
        }
      }}>
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 size-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onFocus={() => setSearchFocused(true)}
            onChange={(event) => {
              const nextValue = event.target.value
              setSearchQuery(nextValue)
              setSearchFocused(true)
            }}
            onPaste={(event) => {
              const pasted = event.clipboardData.getData('text')
              const coords = parseCoordinatesOrGoogleMapsUrl(pasted)
              if (coords) {
                event.preventDefault()
                setSearchQuery(pasted.trim())
                onChange(coords)
                setFocusRequest((prev) => ({ seq: prev.seq + 1, zoom: 17 }))
                setSearchFocused(false)
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                if (suggestions[0]) applySuggestion(suggestions[0])
              } else if (event.key === 'Escape') {
                setSearchFocused(false)
              }
            }}
            placeholder="Tìm công trình hoặc dán tọa độ, link Google Maps..."
            aria-label="Tìm vị trí sự cố theo công trình hoặc tọa độ"
            className="field-input h-9 w-full !border-slate-200/90 !bg-white !pl-9 !pr-9 !text-xs shadow-sm"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Xóa từ khóa tìm vị trí"
              className="absolute right-2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        {showDropdown && (
          <div className="absolute left-0 right-0 top-10 max-h-56 overflow-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
            {suggestions.length === 0 ? (
              <p className="px-3 py-2.5 text-xs text-slate-500">
                {externalSearchUrl
                  ? 'Không tìm thấy công trình phù hợp trong dữ liệu WebGIS.'
                  : 'Dán tọa độ hoặc link Google Maps chứa tọa độ, ví dụ 10.8845, 106.4255.'}
              </p>
            ) : (
              <ul className="space-y-0.5">
                {suggestions.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => applySuggestion(item)}
                      className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition hover:bg-teal-50"
                    >
                      <span
                        className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md ${
                          item.kind === 'coords'
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-teal-100 text-teal-700'
                        }`}
                      >
                        {item.kind === 'coords' ? (
                          <Navigation className="size-3" />
                        ) : (
                          <Layers className="size-3" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold text-slate-800">{item.label}</span>
                        <span className="block truncate text-[11px] text-slate-500">{item.sublabel}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {externalSearchUrl && <a href={externalSearchUrl} target="_blank" rel="noopener noreferrer" className="block rounded-lg px-3 py-2 text-xs font-semibold text-teal-700 hover:bg-teal-50">
              Tìm trên Google Maps ↗
            </a>}
          </div>
        )}
      </div>

      {/* Interactive Map Canvas */}
      <div
        className={`relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100 shadow-inner cursor-crosshair ${className}`}
        aria-label="Bản đồ chọn vị trí sự cố"
      >
        <MapContainer
          center={position ?? [10.8845, 106.4255]}
          zoom={position ? 15 : 13}
          className="h-full w-full"
          zoomControl={false}
          scrollWheelZoom
          preferCanvas
        >
          <BasemapTiles key={`${mapStyle}-${tileRevision}`} style={mapStyle} onTileErrorChange={setTileError} />
          <Pane name={NETWORK_PANE} style={{ zIndex: 390 }}>
            {showNetwork && networkCollection.features.length > 0 && (
              <InfrastructureLayer collection={networkCollection} />
            )}
          </Pane>
          {position && <DraggablePin position={position} onChange={onChange} />}
          <PickLocation onChange={onChange} />
          <MapViewController
            position={position}
            focusRequest={focusRequest}
            focusRevision={focusRevision}
            assetsBounds={assetsBounds}
            initialFitReady={showNetwork && (assets.length >= 100 || referenceFeatures !== null)}
            fitNetworkTrigger={fitNetworkTrigger}
          />
          {deviceLocation && <DeviceLocationLayer fix={deviceLocation} showCenter={false} />}
          <MapResizeController />
        </MapContainer>

        {/* Top floating bar */}
        <div
          ref={topControlsRef}
          className="pointer-events-none absolute right-2.5 top-2.5 z-[600] flex items-start justify-end gap-2"
        >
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
                  aria-pressed={mapStyle === key}
                  onClick={() => {
                    setMapStyle(key)
                    setTileError(false)
                    setTileRevision((revision) => revision + 1)
                  }}
                  className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                    mapStyle === key ? 'bg-teal-700 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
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
          className="pointer-events-none absolute inset-x-2.5 bottom-2.5 z-[600] flex justify-end"
        >
          <div className="pointer-events-auto flex items-center gap-1">
            {assetsBounds && (
              <button
                type="button"
                onClick={() => setFitNetworkTrigger((count) => count + 1)}
                aria-label="Thu phóng toàn mạng lưới"
                title="Thu phóng toàn mạng lưới"
                className="inline-flex size-7 items-center justify-center rounded-lg border border-slate-200/90 bg-white/95 text-slate-700 shadow-sm backdrop-blur-sm transition hover:bg-slate-50"
              >
                <Maximize2 className="size-3.5 text-teal-700" />
              </button>
            )}
            {position && (
              <button
                type="button"
                onClick={() => setFocusRequest((prev) => ({ seq: prev.seq + 1, zoom: 16 }))}
                aria-label="Căn giữa về ghim"
                title="Căn giữa về ghim"
                className="inline-flex size-7 items-center justify-center rounded-lg border border-slate-200/90 bg-white/95 text-slate-700 shadow-sm backdrop-blur-sm transition hover:bg-slate-50"
              >
                <LocateFixed className="size-3.5 text-teal-700" />
              </button>
            )}
            <button
              type="button"
              onClick={onLocate}
              disabled={locating}
              aria-label="Lấy vị trí thiết bị"
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200/90 bg-white/95 px-2.5 text-[11px] font-semibold text-slate-700 shadow-sm backdrop-blur-sm transition hover:bg-slate-50 disabled:opacity-60"
            >
              <Crosshair className={`size-3.5 text-teal-700 ${locating ? 'animate-spin' : ''}`} />
              {locating ? 'Đang định vị…' : 'Vị trí của tôi'}
            </button>
          </div>
        </div>
      </div>
      {tileError && <p role="status" className="text-[11px] text-amber-700">Nền bản đồ chưa tải đủ.</p>}
      {(locationError || deviceLocation) && (
        <div
          role="status"
          className={`rounded-lg border px-2.5 py-1.5 text-[11px] leading-snug ${
            locationError || approximateLocation
              ? 'border-amber-200 bg-amber-50 text-amber-900'
              : 'border-sky-200 bg-sky-50 text-sky-900'
          }`}
        >
          {deviceLocation && (
            <p>
              Sai số định vị ~{formatLocationAccuracy(deviceLocation.accuracyMeters)} — kéo ghim nếu cần chỉnh lại.
            </p>
          )}
          {locationError && <p>{locationError}</p>}
        </div>
      )}
    </div>
  )
}
