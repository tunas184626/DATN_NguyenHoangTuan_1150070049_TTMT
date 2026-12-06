import { useRef, useState } from 'react'
import { TileLayer } from 'react-leaflet'

export type BasemapStyle = 'streets' | 'satellite'

const TILE_SOURCES = {
  streets: {
    id: 'osm',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxNativeZoom: 19,
  },
  streetFallback: {
    id: 'esri-streets',
    url: 'https://services.arcgisonline.com/arcgis/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}?blankTile=false',
    attribution: 'Sources: <a href="https://www.esri.com/">Esri</a>, HERE, Garmin, USGS, Intermap, INCREMENT P, NRCan, Esri Japan, METI, Esri China (Hong Kong), Esri Korea, Esri (Thailand), NGCC, &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, and the GIS User Community',
    // Esri street tiles have gaps above zoom 17 in the project area.
    maxNativeZoom: 17,
  },
  satellite: {
    id: 'satellite',
    url: 'https://services.arcgisonline.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; <a href="https://www.esri.com/">Esri</a> &mdash; Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    maxNativeZoom: 19,
  },
} as const

type TileBatch = { hasLoadedTile: boolean; hasError: boolean }

function TileSourceLayer({ source, onBatchFinished }: {
  source: (typeof TILE_SOURCES)[keyof typeof TILE_SOURCES]
  onBatchFinished: (batch: TileBatch) => void
}) {
  const batch = useRef<TileBatch>({ hasLoadedTile: false, hasError: false })

  return <TileLayer
    url={source.url}
    attribution={source.attribution}
    maxNativeZoom={source.maxNativeZoom} maxZoom={21} updateWhenIdle keepBuffer={2}
    eventHandlers={{
      loading: () => { batch.current = { hasLoadedTile: false, hasError: false } },
      tileload: () => { batch.current.hasLoadedTile = true },
      tileerror: () => { batch.current.hasError = true },
      load: () => onBatchFinished(batch.current),
    }}
  />
}

export function BasemapTiles({ style, onTileErrorChange }: {
  style: BasemapStyle
  onTileErrorChange: (hasError: boolean) => void
}) {
  const [streetFallback, setStreetFallback] = useState(false)
  const source = style === 'streets' && streetFallback ? TILE_SOURCES.streetFallback : TILE_SOURCES[style]

  return <TileSourceLayer key={source.id} source={source} onBatchFinished={({ hasLoadedTile, hasError }) => {
    if (source.id === 'osm' && hasError && !hasLoadedTile) {
      setStreetFallback(true)
      onTileErrorChange(false)
    } else {
      onTileErrorChange(hasError)
    }
  }} />
}
