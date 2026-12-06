import type { DeviceLocationMetadata } from '../types/gis'
import { parseIncidentPosition } from './coordinates'

export interface DeviceLocation extends DeviceLocationMetadata {
  position: [number, number]
}

export const LOCATION_ACCURACY_TARGET_METERS = 50
const LOCATION_TIMEOUT_MS = 12_000
const TIMEOUT_MESSAGE = 'Đã hết thời gian định vị. Vui lòng thử lại.'
const UNAVAILABLE_MESSAGE = 'Thiết bị chưa xác định được vị trí. Kiểm tra Dịch vụ vị trí của hệ điều hành và kết nối Wi-Fi.'

export function formatLocationAccuracy(meters: number): string {
  return meters < 1000
    ? `${Math.ceil(meters).toLocaleString('vi-VN')} m`
    : `${(meters / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} km`
}

export function captureDeviceLocation(geolocation: Geolocation, signal: AbortSignal): Promise<DeviceLocation> {
  return new Promise((resolve, reject) => {
    let best: DeviceLocation | null = null
    let watchId: number | undefined
    let finished = false

    const stop = () => {
      finished = true
      clearTimeout(timer)
      if (watchId !== undefined) geolocation.clearWatch(watchId)
      signal.removeEventListener('abort', abort)
    }
    const complete = (message: string) => {
      if (finished) return
      stop()
      if (best) resolve(best)
      else reject(new Error(message))
    }
    const abort = () => {
      stop()
      reject(new DOMException('Đã hủy định vị', 'AbortError'))
    }
    const timer = setTimeout(() => complete(TIMEOUT_MESSAGE), LOCATION_TIMEOUT_MS)
    if (signal.aborted) {
      abort()
      return
    }
    signal.addEventListener('abort', abort, { once: true })

    try {
      watchId = geolocation.watchPosition(({ coords, timestamp }) => {
        if (finished) return
        const position = parseIncidentPosition(String(coords.latitude), String(coords.longitude))
        const capturedAt = new Date(timestamp)
        const accuracyMeters = coords.accuracy
        if (!position || !Number.isFinite(accuracyMeters) || accuracyMeters <= 0 || !Number.isFinite(capturedAt.getTime())) return
        if (!best || accuracyMeters <= best.accuracyMeters) {
          best = { position, accuracyMeters, capturedAt: capturedAt.toISOString() }
        }
        if (accuracyMeters <= LOCATION_ACCURACY_TARGET_METERS) complete('')
      }, (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          best = null
          complete('Quyền vị trí bị chặn. Cho phép Vị trí trong trình duyệt và bật Dịch vụ vị trí trên thiết bị.')
        } else if (error.code === error.TIMEOUT) {
          complete(TIMEOUT_MESSAGE)
        } else if (!best) {
          complete(UNAVAILABLE_MESSAGE)
        }
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: LOCATION_TIMEOUT_MS })
      if (finished) geolocation.clearWatch(watchId)
    } catch {
      complete(UNAVAILABLE_MESSAGE)
    }
  })
}
