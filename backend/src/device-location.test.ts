import { afterEach, describe, expect, it, vi } from 'vitest'
import { captureDeviceLocation } from '../../src/utils/deviceLocation'

const timestamp = Date.UTC(2026, 10, 5, 2, 0)

function createGeolocation() {
  const watchPosition = vi.fn<Geolocation['watchPosition']>(() => 17)
  const clearWatch = vi.fn<Geolocation['clearWatch']>()
  const geolocation: Geolocation = { watchPosition, clearWatch, getCurrentPosition: vi.fn() }
  const controller = new AbortController()
  const result = captureDeviceLocation(geolocation, controller.signal)
  const [success, failure] = watchPosition.mock.calls[0]!
  const sample = (accuracy: number, latitude = 10.88) => success({
    timestamp,
    coords: { latitude, longitude: 106.42, accuracy, altitude: null, altitudeAccuracy: null, heading: null, speed: null },
    toJSON: () => ({}),
  })
  const deny = () => failure?.({ code: 1, message: '', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 })
  return { controller, result, sample, deny, clearWatch, watchPosition }
}

afterEach(() => { vi.useRealTimers() })

describe('device location capture', () => {
  it('waits for a more accurate sample and then stops watching', async () => {
    const { result, sample, clearWatch, watchPosition } = createGeolocation()
    expect(watchPosition.mock.calls[0]?.[2]).toMatchObject({ enableHighAccuracy: true, maximumAge: 0 })
    sample(340)
    expect(clearWatch).not.toHaveBeenCalled()
    sample(18, 10.89)
    await expect(result).resolves.toEqual({ position: [10.89, 106.42], accuracyMeters: 18, capturedAt: new Date(timestamp).toISOString() })
    expect(clearWatch).toHaveBeenCalledExactlyOnceWith(17)
  })

  it('uses the best available sample at the deadline and ignores invalid coordinates', async () => {
    vi.useFakeTimers()
    const { result, sample, clearWatch } = createGeolocation()
    sample(170)
    sample(345, 10.9)
    sample(5, 91)
    await vi.advanceTimersByTimeAsync(12_000)
    await expect(result).resolves.toMatchObject({ position: [10.88, 106.42], accuracyMeters: 170 })
    expect(clearWatch).toHaveBeenCalledExactlyOnceWith(17)
  })

  it('clears the watch and ignores later samples on cancellation', async () => {
    const { result, sample, controller, clearWatch } = createGeolocation()
    sample(180)
    controller.abort()
    sample(20)
    await expect(result).rejects.toHaveProperty('name', 'AbortError')
    expect(clearWatch).toHaveBeenCalledExactlyOnceWith(17)
  })

  it('reports a revoked permission even if it received a rough sample', async () => {
    const { result, sample, deny, clearWatch } = createGeolocation()
    sample(210)
    deny()
    await expect(result).rejects.toThrow('Quyền vị trí bị chặn')
    expect(clearWatch).toHaveBeenCalledExactlyOnceWith(17)
  })

  it('times out and releases the watch when there are no usable samples', async () => {
    vi.useFakeTimers()
    const { result, sample, clearWatch } = createGeolocation()
    sample(Number.NaN)
    const rejected = expect(result).rejects.toThrow('hết thời gian định vị')
    await vi.advanceTimersByTimeAsync(12_000)
    await rejected
    expect(clearWatch).toHaveBeenCalledExactlyOnceWith(17)
  })
})
