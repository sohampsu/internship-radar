import type { Feature, FeatureCollection, LineString, Point as GeoPoint, Polygon } from 'geojson'
import type { SizeGroup } from '../data/types'
import type { Box, Hit, Results } from '../lib/filters'
import { milesBetween, ring, type Point } from '../lib/geo'

/** What a posting is to this person. The map shows it as filled, outlined or amber. */
export type Mark = 'open' | 'applied' | 'saved'

export interface Dot {
  id: string
  label: string
  lat: number
  lng: number
  miles: number
  ids: string[]
  /** Set when there's exactly one opening here. */
  size: SizeGroup | null
  mark: Mark
}

const RADIUS: Record<SizeGroup, number> = {
  unknown: 6,
  startup: 6.5,
  small: 8,
  mid: 9.5,
  large: 11,
}
export const GUIDES = [15, 30, 50, 100]

export function collection<G extends GeoPoint | LineString | Polygon>(
  features: Feature<G>[],
): FeatureCollection<G> {
  return { type: 'FeatureCollection', features }
}

/**
 * One dot per town. An opening with several offices in range gets a dot at each, since any of
 * them could be the one someone wants.
 */
export function dotsFor(
  hits: Hit[],
  start: Point,
  marks: Map<string, Mark>,
  limit: { miles: number | null; box: Box | null } | null,
): Dot[] {
  const dots = new Map<string, Dot>()
  for (const hit of hits) {
    for (const place of hit.posting.places) {
      if (place.lat === undefined || place.lng === undefined) continue
      const at = { lat: place.lat, lng: place.lng }
      const miles = milesBetween(start, at)
      const closest = place.id === hit.nearest?.id
      if (!limit && !closest) continue
      if (limit?.box) {
        const [w, s, e, n] = limit.box
        if (at.lng < w || at.lng > e || at.lat < s || at.lat > n) continue
      } else if (limit && limit.miles !== null && miles > limit.miles && !closest) continue

      const mark = marks.get(hit.posting.id) ?? 'open'
      const dot = dots.get(place.id)
      if (!dot) {
        dots.set(place.id, {
          ...at,
          id: place.id,
          label: place.label,
          miles,
          ids: [hit.posting.id],
          size: hit.posting.company.size,
          mark,
        })
      } else if (!dot.ids.includes(hit.posting.id)) {
        dot.ids.push(hit.posting.id)
        dot.size = null
        // One opening still worth a look makes the whole town worth a look.
        if (mark === 'saved' || (mark === 'open' && dot.mark === 'applied')) dot.mark = mark
      }
    }
  }
  return [...dots.values()]
}

export function radiusOf(dot: Dot): number {
  return dot.size ? RADIUS[dot.size] : 11 + Math.min(8, Math.sqrt(dot.ids.length) * 1.5)
}

export function dotFeatures(dots: Dot[]): FeatureCollection<GeoPoint> {
  return collection(
    dots.map((dot) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [dot.lng, dot.lat] },
      properties: {
        id: dot.id,
        miles: dot.miles,
        count: dot.ids.length,
        radius: radiusOf(dot),
        open: dot.mark === 'applied' ? 0 : 1,
        saved: dot.mark === 'saved' ? 1 : 0,
      },
    })),
  )
}

export function guideFeatures(start: Point, miles: number | null): FeatureCollection<LineString> {
  if (miles === null) return collection([])
  return collection(
    GUIDES.filter((g) => g !== miles && g <= Math.max(50, miles * 1.7)).map((g) => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: ring(start, g) },
      properties: { label: `${g} mi` },
    })),
  )
}

export function rangeFeature(start: Point, miles: number): FeatureCollection<Polygon> {
  return collection([
    {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [ring(start, miles)] },
      properties: {},
    },
  ])
}

export const resultDots = (
  results: Results,
  start: Point,
  marks: Map<string, Mark>,
  limit: { miles: number | null; box: Box | null },
) => ({
  inside: dotsFor(results.inside, start, marks, limit),
  outside: dotsFor(results.outside, start, marks, null),
})
