type Coordinate = [number, number]

export function parseIncidentPosition(latitude: string, longitude: string): Coordinate | null {
  if (!latitude.trim() || !longitude.trim()) return null
  const lat = Number(latitude)
  const lng = Number(longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  return [lat, lng]
}

export function parseCoordinatesOrGoogleMapsUrl(input: string): Coordinate | null {
  let text = input.trim()
  try { text = decodeURIComponent(text) } catch { return null }
  const coordinates = text.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/)
    ?? text.match(/(?:@|[?&](?:q|query|ll|destination|center)=)(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/)
    ?? text.match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/)
  return coordinates ? parseIncidentPosition(coordinates[1]!, coordinates[2]!) : null
}

