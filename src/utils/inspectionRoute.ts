/**
 * Desktop inspection itinerary helpers.
 * Travel segments shown inside PMS10 are straight-line approximations,
 * not public-road routes or verified travel-time estimates.
 */
export type InspectionRouteStop = {
  id: string
  title: string
  area: string
  lgu: string
  latitude: number
  longitude: number
  gpsSource?: 'Field inspection GPS' | 'Project registry GPS'
}

export const MAX_INSPECTION_STOPS = 9

export function straightLineDistanceKm(a: InspectionRouteStop, b: InspectionRouteStop): number {
  const toRadians = Math.PI / 180
  const latitudeDelta = (b.latitude - a.latitude) * toRadians
  const longitudeDelta = (b.longitude - a.longitude) * toRadians
  const h = Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(a.latitude * toRadians) * Math.cos(b.latitude * toRadians) *
    Math.sin(longitudeDelta / 2) ** 2
  return 6371.0088 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)))
}

export function straightLineRouteKm(stops: InspectionRouteStop[]) {
  return stops.reduce((sum, stop, index) =>
    index ? sum + straightLineDistanceKm(stops[index - 1], stop) : sum, 0)
}

/** Nearest-neighbor heuristic: preserves the first chosen stop as origin. */
export function suggestVisitOrder(stops: InspectionRouteStop[]): InspectionRouteStop[] {
  if (stops.length < 3) return [...stops]
  const available = stops.slice(1)
  const ordered = [stops[0]]
  while (available.length) {
    const current = ordered[ordered.length - 1]
    let nearestIndex = 0
    for (let index = 1; index < available.length; index++) {
      if (straightLineDistanceKm(current, available[index]) <
          straightLineDistanceKm(current, available[nearestIndex])) nearestIndex = index
    }
    ordered.push(...available.splice(nearestIndex, 1))
  }
  return ordered
}

/**
 * Google Maps directions will calculate actual driveable roads separately.
 * This API=1 URL uses only project coordinates (no assumed user location).
 * Browser/Google may limit waypoints or reroute as needed.
 */
export function googleMapsInspectionDirections(stops: InspectionRouteStop[]): string | null {
  if (stops.length < 2 || stops.length > MAX_INSPECTION_STOPS) return null
  const coordinate = (stop: InspectionRouteStop) =>
    `${stop.latitude.toFixed(6)},${stop.longitude.toFixed(6)}`
  const params = new URLSearchParams({
    api: '1',
    travelmode: 'driving',
    origin: coordinate(stops[0]),
    destination: coordinate(stops[stops.length - 1]),
  })
  if (stops.length > 2) {
    params.set('waypoints', stops.slice(1, -1).map(coordinate).join('|'))
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`
}
