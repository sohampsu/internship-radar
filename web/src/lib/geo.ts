export interface Point {
  lat: number
  lng: number
}

const EARTH_MILES = 3958.8
const rad = Math.PI / 180

/** Straight-line distance in miles. */
export function milesBetween(a: Point, b: Point): number {
  const dLat = (b.lat - a.lat) * rad
  const dLng = (b.lng - a.lng) * rad
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_MILES * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** The point a given distance away. Bearing 0 is north and 90 is east. */
export function pointAt(from: Point, miles: number, bearing: number): Point {
  const d = miles / EARTH_MILES
  const t = bearing * rad
  const lat1 = from.lat * rad
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(t))
  const lng2 =
    from.lng * rad +
    Math.atan2(
      Math.sin(t) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2),
    )
  return { lat: lat2 / rad, lng: lng2 / rad }
}

/** A closed ring of [lng, lat] pairs around a point. */
export function ring(center: Point, miles: number, steps = 96): [number, number][] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const p = pointAt(center, miles, (i % steps) * (360 / steps))
    return [p.lng, p.lat]
  })
}

/** The smallest box around a ring, as [west, south, east, north]. */
export function ringBounds(center: Point, miles: number): [number, number, number, number] {
  return [
    pointAt(center, miles, 270).lng,
    pointAt(center, miles, 180).lat,
    pointAt(center, miles, 90).lng,
    pointAt(center, miles, 0).lat,
  ]
}
