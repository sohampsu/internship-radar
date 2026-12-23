import type { Topology } from 'topojson-specification'
import type { Map as MapLibre } from 'maplibre-gl'
import { feature, mesh } from 'topojson-client'
import atlas from 'us-atlas/counties-10m.json?url'
import { BESIDE_DOTS, MAP_COLORS, MEDIUM, type Theme } from './style'

/**
 * A plain map of the US drawn from files the app carries itself. It takes over when the map
 * service can't be reached, so openings are still shown in the right places.
 */
export async function addOutlines(map: MapLibre, theme: Theme, before?: string): Promise<void> {
  const c = MAP_COLORS[theme]
  const [topology, towns] = await Promise.all([
    fetch(atlas).then((r) => r.json() as Promise<Topology>),
    fetch(`${import.meta.env.BASE_URL}data/cities.json`)
      .then((r) => (r.ok ? (r.json() as Promise<[string, string, number, number, number][]>) : []))
      .catch(() => []),
  ])
  if (map.getSource('nation')) return
  const { nation, states, counties } = topology.objects as Record<string, never>
  const add = (id: string, data: unknown) =>
    map.addSource(id, { type: 'geojson', data: data as GeoJSON.GeoJSON })
  add('nation', feature(topology, nation!))
  add(
    'state-lines',
    mesh(topology, states!, (a, b) => a !== b),
  )
  add(
    'county-lines',
    mesh(topology, counties!, (a, b) => a !== b),
  )
  add('towns', {
    type: 'FeatureCollection',
    features: towns.map(([name, , lat, lng, people]) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lng, lat] },
      properties: { name, people },
    })),
  })
  map.addLayer(
    { id: 'nation', type: 'fill', source: 'nation', paint: { 'fill-color': c.land } },
    before,
  )
  map.addLayer(
    {
      id: 'county-lines',
      type: 'line',
      source: 'county-lines',
      minzoom: 5.5,
      paint: { 'line-color': c.county, 'line-width': 1 },
    },
    before,
  )
  map.addLayer(
    {
      id: 'state-lines',
      type: 'line',
      source: 'state-lines',
      paint: { 'line-color': c.border, 'line-width': 1.2 },
    },
    before,
  )
  map.addLayer(
    {
      id: 'towns',
      type: 'symbol',
      source: 'towns',
      filter: [
        '>=',
        ['get', 'people'],
        ['step', ['zoom'], 900_000, 5, 300_000, 6.5, 90_000, 8, 30_000, 9, 12_000, 10, 0],
      ],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': MEDIUM,
        'text-size': ['interpolate', ['linear'], ['get', 'people'], 0, 12, 500_000, 15],
        'symbol-sort-key': ['-', 0, ['get', 'people']],
        'text-padding': 8,
        'text-max-width': 7,
        ...BESIDE_DOTS,
      },
      paint: { 'text-color': c.place, 'text-halo-color': c.halo, 'text-halo-width': 1.4 },
    },
    before,
  )
}
