import { useEffect } from 'react'
import { latLng } from 'leaflet'
import { Circle, CircleMarker, Pane, useMap } from 'react-leaflet'
import type { DeviceLocation } from '../../utils/deviceLocation'

const LOCATION_PANE = 'device-location'

export function DeviceLocationLayer({ fix, showCenter = true }: { fix: DeviceLocation; showCenter?: boolean }) {
  const map = useMap()

  useEffect(() => {
    const center = latLng(fix.position)
    const diameter = Math.max(fix.accuracyMeters * 2, 20)
    const bounds = center.toBounds(diameter)
    map.fitBounds(bounds, { maxZoom: 17, padding: [32, 32], animate: false })
  }, [fix, map])

  return (
    <Pane name={LOCATION_PANE} style={{ zIndex: 450, pointerEvents: 'none' }}>
      <Circle
        center={fix.position}
        radius={fix.accuracyMeters}
        interactive={false}
        pathOptions={{ color: '#2563eb', weight: 2, opacity: 0.65, fillOpacity: 0.12 }}
      />
      {showCenter && <CircleMarker
        center={fix.position}
        radius={7}
        interactive={false}
        pathOptions={{ color: '#ffffff', weight: 2.5, fillColor: '#2563eb', fillOpacity: 1 }}
      />}
    </Pane>
  )
}
