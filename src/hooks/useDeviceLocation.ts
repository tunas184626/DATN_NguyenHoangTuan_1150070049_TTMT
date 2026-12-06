import { useEffect, useRef, useState } from 'react'
import { captureDeviceLocation, type DeviceLocation } from '../utils/deviceLocation'

export function useDeviceLocation() {
  const request = useRef<AbortController | null>(null)
  const [locating, setLocating] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => () => request.current?.abort(), [])

  function cancel() {
    request.current?.abort()
    request.current = null
    setLocating(false)
    setError('')
  }

  function locate(onFound: (fix: DeviceLocation) => void) {
    if (request.current) return
    if (!window.isSecureContext) {
      setError('Mở trang bằng localhost hoặc HTTPS để dùng vị trí thiết bị.')
      return
    }
    if (!navigator.geolocation) {
      setError('Trình duyệt này chưa hỗ trợ lấy vị trí thiết bị.')
      return
    }

    const controller = new AbortController()
    request.current = controller
    setLocating(true)
    setError('')
    void captureDeviceLocation(navigator.geolocation, controller.signal).then((fix) => {
      if (!controller.signal.aborted) onFound(fix)
    }, (reason: Error) => {
      if (!controller.signal.aborted) setError(reason.message)
    }).finally(() => {
      if (!controller.signal.aborted) {
        request.current = null
        setLocating(false)
      }
    })
  }

  return { locate, cancel, locating, error }
}
