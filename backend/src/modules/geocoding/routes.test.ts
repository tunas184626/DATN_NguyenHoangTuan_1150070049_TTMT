import request from 'supertest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../app.js'

const endpoint = '/api/geocoding/reverse'
const point = { latitude: 10.7756, longitude: 106.6982 }

function feature(latitude: number, properties: Record<string, string>) {
  return { geometry: { coordinates: [point.longitude, latitude] }, properties }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('reverse geocoding', () => {
  it('rejects invalid coordinates before requesting the provider', async () => {
    const provider = vi.fn()
    vi.stubGlobal('fetch', provider)
    await request(createApp()).post(endpoint).send({ latitude: 91, longitude: 106 }).expect(400)
    expect(provider).not.toHaveBeenCalled()
  })

  it('returns a nearby house and caches repeat lookups without caching the HTTP response', async () => {
    const provider = vi.fn().mockResolvedValue(Response.json({ features: [
      feature(point.latitude + 0.0001, { type: 'house', housenumber: '131', street: 'Nam Kỳ Khởi Nghĩa', district: 'Bến Thành' }),
    ] }))
    vi.stubGlobal('fetch', provider)
    const api = request(createApp())
    for (let i = 0; i < 2; i++) {
      const response = await api.post(endpoint).send(point).expect('cache-control', 'no-store').expect(200)
      expect(response.body).toEqual({ suggestion: { address: '131 Nam Kỳ Khởi Nghĩa, Bến Thành', precision: 'house' } })
    }
    expect(provider).toHaveBeenCalledTimes(1)
    const [url] = provider.mock.calls[0]!
    expect(url.searchParams.get('lat')).toBe(String(point.latitude))
    expect(url.searchParams.get('lon')).toBe(String(point.longitude))
  })

  it('only includes an address component when it is close enough to the pin', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 2_000)
    const provider = vi.fn().mockResolvedValueOnce(Response.json({ features: [
      feature(point.latitude + 0.001, { type: 'house', housenumber: '99', street: 'Đường Bàu Sen', county: 'Xã Đức Lập' }),
    ] })).mockResolvedValueOnce(Response.json({ features: [
      feature(point.latitude + 0.008, { type: 'street', name: 'Đường Bàu Sen', county: 'Xã Đức Lập', state: 'Tây Ninh' }),
    ] }))
    vi.stubGlobal('fetch', provider)
    const api = request(createApp())
    const street = await api.post(endpoint).send({ ...point, latitude: point.latitude - 0.0001 }).expect(200)
    expect(street.body.suggestion).toEqual({ address: 'Đường Bàu Sen, Xã Đức Lập', precision: 'street' })

    vi.setSystemTime(Date.now() + 2_000)
    const area = await api.post(endpoint).send({ ...point, latitude: point.latitude - 0.0002 }).expect(200)
    expect(area.body.suggestion).toEqual({ address: 'Xã Đức Lập, Tây Ninh', precision: 'area' })
  })
})
