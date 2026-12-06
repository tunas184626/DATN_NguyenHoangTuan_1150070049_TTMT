import { z } from 'zod'
import { env } from '../../config/env.js'
import { AppError } from '../../shared/errors.js'

const longitude = z.number().min(-180).max(180)
const latitude = z.number().min(-90).max(90)
export const reverseCoordinatesSchema = z.object({ latitude, longitude })
type Coordinates = z.infer<typeof reverseCoordinatesSchema>

const photonResultSchema = z.object({
  features: z.array(z.object({
    geometry: z.object({ coordinates: z.tuple([longitude, latitude]) }),
    properties: z.record(z.string(), z.unknown()),
  })),
})

interface AddressSuggestion {
  address: string
  precision: 'house' | 'street' | 'area'
}

const RADIUS_KM = 1.5
const HOUSE_MATCH_METERS = 40
const STREET_MATCH_METERS = 250
const MAX_CACHED_RESULTS = 256
const CACHE_DURATION_MS = 30 * 60_000
const cache = new Map<string, { result: AddressSuggestion | null; expiresAt: number }>()
let inFlight: { key: string; result: Promise<AddressSuggestion | null> } | null = null
let nextLookupAt = 0

function distanceTo(point: Coordinates, [lon, lat]: [number, number]): number {
  const radians = Math.PI / 180
  const halfLat = (lat - point.latitude) * radians / 2
  const halfLon = (lon - point.longitude) * radians / 2
  const arc = Math.sin(halfLat) ** 2 + Math.cos(point.latitude * radians) * Math.cos(lat * radians) * Math.sin(halfLon) ** 2
  return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(arc)))
}

function selectAddress(raw: z.infer<typeof photonResultSchema>, point: Coordinates): AddressSuggestion | null {
  const candidates = raw.features.map(({ properties, geometry }) => {
    const getText = (key: string) => typeof properties[key] === 'string' ? properties[key].trim() : ''
    const type = getText('type')
    const name = getText('name')
    const street = getText('street') || (type === 'street' ? name : '')
    const houseNumber = getText('housenumber')
    const area = [
      ['locality', 'district', 'city', 'county'].includes(type) ? name : '',
      getText('locality'), getText('district'), getText('city'), getText('county'), getText('state'),
    ].filter(Boolean)
    return { houseNumber, street, area, distance: distanceTo(point, geometry.coordinates) }
  }).sort((left, right) => left.distance - right.distance)

  const join = (parts: string[]) => [...new Set(parts)].join(', ').slice(0, 1000)
  const house = candidates.find((candidate) => candidate.distance <= HOUSE_MATCH_METERS && candidate.houseNumber && candidate.street)
  if (house) return { address: join([`${house.houseNumber} ${house.street}`, ...house.area]), precision: 'house' }

  const road = candidates.find((candidate) => candidate.distance <= STREET_MATCH_METERS && candidate.street)
  if (road) return { address: join([road.street, ...road.area]), precision: 'street' }

  const nearby = candidates.find((candidate) => candidate.distance <= RADIUS_KM * 1000 && candidate.area.length)
  return nearby ? { address: join(nearby.area), precision: 'area' } : null
}

async function requestAddress(point: Coordinates): Promise<AddressSuggestion | null> {
  const url = new URL(env.GEOCODING_URL)
  url.searchParams.set('lat', String(point.latitude))
  url.searchParams.set('lon', String(point.longitude))
  url.searchParams.set('limit', '6')
  url.searchParams.set('radius', String(RADIUS_KM))
  for (const layer of ['house', 'street', 'locality', 'district', 'city', 'county']) url.searchParams.append('layer', layer)

  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json', 'Accept-Language': 'vi', 'User-Agent': 'WebGIS-Water/1.0 (address lookup)' },
      signal: AbortSignal.timeout(4_500),
      redirect: 'error',
    })
    if (response.ok) return selectAddress(photonResultSchema.parse(await response.json()), point)
  } catch {
    // Provider failures leave the incident's existing address untouched.
  }
  throw new AppError(503, 'GEOCODING_UNAVAILABLE', 'Chưa tra được địa chỉ. Thử lại hoặc nhập mốc hiện trường.')
}

export async function reverseGeocode(point: Coordinates): Promise<AddressSuggestion | null> {
  const key = `${point.latitude.toFixed(6)},${point.longitude.toFixed(6)}`
  const now = Date.now()
  const cached = cache.get(key)
  if (cached && cached.expiresAt > now) return cached.result
  if (inFlight?.key === key) return inFlight.result
  if (inFlight || now < nextLookupAt) throw new AppError(429, 'GEOCODING_BUSY', 'Đang có lượt tra địa chỉ. Vui lòng thử lại sau ít giây.')

  nextLookupAt = now + 1_000
  const result = requestAddress(point)
  inFlight = { key, result }
  try {
    const suggestion = await result
    if (!cache.has(key) && cache.size >= MAX_CACHED_RESULTS) cache.delete(cache.keys().next().value!)
    cache.set(key, { result: suggestion, expiresAt: Date.now() + CACHE_DURATION_MS })
    return suggestion
  } finally {
    inFlight = null
  }
}
