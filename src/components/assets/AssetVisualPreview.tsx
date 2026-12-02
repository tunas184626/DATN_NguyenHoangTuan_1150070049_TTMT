import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { circleMarker, type FitBoundsOptions, type LatLngBoundsExpression } from 'leaflet'
import { GeoJSON, MapContainer, useMapEvents } from 'react-leaflet'
import type { AssetFeature } from '../../types/gis'
import { getFeatureBounds } from '../../utils/geo'
import { BasemapTiles } from '../map/BasemapTiles'
import { MapResizeController } from '../map/MapResizeController'

const previewBoundsOptions: FitBoundsOptions = {
  paddingTopLeft: [18, 18],
  paddingBottomRight: [18, 31],
  maxZoom: 17,
  animate: false,
}

function FitPreviewOnResize({ bounds }: { bounds: LatLngBoundsExpression }) {
  const map = useMapEvents({
    resize: () => { map.fitBounds(bounds, previewBoundsOptions) },
  })
  return <MapResizeController />
}

function AssetLocationPreview({ asset, photoFailed }: { asset: AssetFeature; photoFailed: boolean }) {
  const [satelliteAvailable, setSatelliteAvailable] = useState(false)
  const bounds = getFeatureBounds(asset)
  if (!bounds || bounds.some(([lat, lng]) => Math.abs(lat) > 85.05113 || Math.abs(lng) > 180)) {
    return null
  }

  return (
    <figure className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div
        className="isolate h-40 bg-slate-100 bg-[size:24px_24px] md:h-48"
        style={{ backgroundImage: 'linear-gradient(to right, #dbe4ed 1px, transparent 1px), linear-gradient(to bottom, #dbe4ed 1px, transparent 1px)' }}
      >
        <MapContainer
          bounds={bounds}
          boundsOptions={previewBoundsOptions}
          className="h-full w-full !cursor-default !bg-transparent [&_.leaflet-control-attribution]:!text-[9px]"
          zoomControl={false}
          dragging={false}
          scrollWheelZoom={false}
          doubleClickZoom={false}
          touchZoom={false}
          boxZoom={false}
          keyboard={false}
        >
          <BasemapTiles style="satellite" onTileErrorChange={(hasError) => setSatelliteAvailable(!hasError)} />
          <GeoJSON
            data={asset.geometry}
            interactive={false}
            style={{ color: satelliteAvailable ? '#fbbf24' : '#075985', weight: 4, fillOpacity: 0.25 }}
            pointToLayer={(_, coordinate) => circleMarker(coordinate, {
              radius: 6, color: '#fff', fillColor: '#0369a1', fillOpacity: 1, interactive: false,
            })}
          />
          <FitPreviewOnResize bounds={bounds} />
        </MapContainer>
      </div>
      <figcaption className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-slate-200 px-3 py-2 text-xs">
        <span className="font-semibold text-slate-700">{satelliteAvailable ? 'Ảnh vệ tinh vị trí công trình' : 'Sơ đồ vị trí công trình'}</span>
        <span className="text-slate-500">{photoFailed ? 'Ảnh công trình không tải được' : 'Chưa có ảnh công trình'}</span>
      </figcaption>
    </figure>
  )
}

export function AssetVisualPreview({ asset }: { asset: AssetFeature }) {
  const [failedImageUrl, setFailedImageUrl] = useState('')
  const imageUrl = asset.properties.imageUrl?.trim()

  if (!imageUrl || imageUrl === failedImageUrl) {
    return <AssetLocationPreview asset={asset} photoFailed={Boolean(imageUrl)} />
  }

  return (
    <figure className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <img
        src={imageUrl}
        alt={asset.properties.name}
        onError={() => setFailedImageUrl(imageUrl)}
        className="h-40 w-full bg-slate-100 object-contain md:h-48"
      />
      <figcaption className="flex items-center justify-between gap-2 border-t border-slate-200 px-3 py-2 text-xs">
        <span className="font-semibold text-slate-700">Ảnh công trình</span>
        <a href={imageUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-water-800 hover:underline">
          Xem ảnh <ExternalLink className="size-3" aria-hidden="true" />
        </a>
      </figcaption>
    </figure>
  )
}
