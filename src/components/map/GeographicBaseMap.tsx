import { useEffect, useRef, useState } from 'react'
import { DomEvent } from 'leaflet'
import { Crosshair, LoaderCircle, Settings2, X } from 'lucide-react'
import { useMapEvents } from 'react-leaflet'
import { useDeviceLocation } from '../../hooks/useDeviceLocation'
import { formatLocationAccuracy, LOCATION_ACCURACY_TARGET_METERS, type DeviceLocation } from '../../utils/deviceLocation'
import { BasemapTiles, type BasemapStyle } from './BasemapTiles'
import { DeviceLocationLayer } from './DeviceLocationLayer'

function initialStyle(): BasemapStyle {
  try { return localStorage.getItem('webgis-basemap-v1') === 'satellite' ? 'satellite' : 'streets' }
  catch { return 'streets' }
}

export function GeographicBaseMap({ focusEnabled, onOpenSettings }: { focusEnabled: boolean; onOpenSettings: () => void }) {
  const [style, setStyle] = useState<BasemapStyle>(initialStyle)
  const [tileError, setTileError] = useState(false)
  const [tileRevision, setTileRevision] = useState(0)
  const [deviceLocation, setDeviceLocation] = useState<DeviceLocation | null>(null)
  const { locate, cancel, locating, error: locationError } = useDeviceLocation()
  const controls = useRef<HTMLDivElement>(null)
  const [googleUrl, setGoogleUrl] = useState('https://www.google.com/maps/@10.8845,106.4255,13z')
  const map = useMapEvents({ moveend: () => {
    const center = map.getCenter().wrap()
    setGoogleUrl(`https://www.google.com/maps/@${center.lat.toFixed(6)},${center.lng.toFixed(6)},${Math.round(map.getZoom())}z`)
  } })

  useEffect(() => {
    if (!controls.current) return
    DomEvent.disableClickPropagation(controls.current)
    DomEvent.disableScrollPropagation(controls.current)
  }, [])

  const changeStyle = (value: BasemapStyle) => {
    setStyle(value)
    setTileError(false)
    setTileRevision((revision) => revision + 1)
    try { localStorage.setItem('webgis-basemap-v1', value) } catch { /* The map works without storage. */ }
  }

  return <>
    <BasemapTiles key={`${style}-${tileRevision}`} style={style} onTileErrorChange={setTileError} />
    {deviceLocation && <DeviceLocationLayer fix={deviceLocation} />}
    <div ref={controls} className="absolute right-3 top-3 z-[800] flex max-w-[calc(100%-1.5rem)] flex-col items-end gap-2">
      <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1" role="group" aria-label="Bản đồ nền">
        {([['streets', 'Đường phố'], ['satellite', 'Vệ tinh']] as const).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={style === key} onClick={() => changeStyle(key)}
            className={`rounded-md px-3 py-2 text-sm font-semibold ${style === key ? 'bg-water-50 text-water-800' : 'text-slate-600 hover:bg-slate-100'}`}>
            {label}
          </button>
        ))}
        <a href={googleUrl} target="_blank" rel="noopener noreferrer" className="rounded-md px-2 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-100" title="Mở khu vực đang xem trong Google Maps">Google Maps ↗</a>
        <button type="button" onClick={() => locate(setDeviceLocation)} disabled={locating} aria-label="Vị trí của tôi"
          className="flex items-center gap-1.5 rounded-md border-l border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-60">
          {locating ? <LoaderCircle className="size-3.5 animate-spin" /> : <Crosshair className="size-3.5 text-blue-600" />}
          {locating ? 'Đang định vị…' : 'Vị trí của tôi'}
        </button>
        <button type="button" onClick={onOpenSettings} aria-label="Thiết lập bản đồ" title="Thiết lập bản đồ" className={`flex items-center gap-1.5 rounded-md border-l border-slate-200 px-2.5 py-2 text-xs font-semibold ${focusEnabled ? 'bg-water-50 text-water-800' : 'text-slate-600 hover:bg-slate-100'}`}>
          <Settings2 className="size-3.5" /><span>{focusEnabled ? 'Focus' : 'Thiết lập'}</span>
        </button>
      </div>
      {(locationError || deviceLocation) && <div className="flex max-w-xs items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-sm">
        <div role="status" className={locationError ? 'text-amber-800' : 'text-blue-800'}>
          {deviceLocation && <p>
            {deviceLocation.accuracyMeters > LOCATION_ACCURACY_TARGET_METERS ? 'Vị trí gần đúng' : 'Vị trí thiết bị'} · bán kính sai số {formatLocationAccuracy(deviceLocation.accuracyMeters)}
          </p>}
          {locationError && <p>{locationError}</p>}
        </div>
        <button type="button" aria-label="Ẩn vị trí của tôi" onClick={() => { cancel(); setDeviceLocation(null) }}
          className="shrink-0 rounded text-slate-500 hover:text-slate-900"><X className="size-3.5" /></button>
      </div>}
      {tileError && <p role="status" className="max-w-xs rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs text-amber-800">
        Một số ô bản đồ nền chưa tải được. Kiểm tra kết nối hoặc đổi nền.
      </p>}
    </div>
  </>
}
