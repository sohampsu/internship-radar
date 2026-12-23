import type {
  ExpressionSpecification,
  LayerSpecification,
  StyleSpecification,
  SymbolLayerSpecification,
} from 'maplibre-gl'

export type Theme = 'light' | 'dark'

/** One setting to change if the tile service ever goes away. */
const TILES = 'https://tiles.openfreemap.org/planet'

export const MEDIUM = ['Radar Medium']
export const SEMIBOLD = ['Radar Semibold']

export const MAP_COLORS = {
  light: {
    land: '#f4f5f1',
    water: '#c7dce7',
    waterText: '#4b7288',
    wood: '#e4ebdd',
    town: '#ebece6',
    road: '#ffffff',
    roadEdge: '#d6d9d0',
    small: '#e7e9e2',
    border: '#a7b0b6',
    county: '#d3d8d5',
    place: '#4d5b66',
    halo: '#f4f5f1',
    cobalt: '#2250d4',
    amber: '#f0a81c',
    gone: '#7c8994',
    faint: '#8d99a3',
    ink: '#13212e',
    paper: '#ffffff',
  },
  dark: {
    land: '#1b242c',
    water: '#0d2230',
    waterText: '#5d8ba3',
    wood: '#1c2b27',
    town: '#212b34',
    road: '#34414d',
    roadEdge: '#1b242c',
    small: '#28333d',
    border: '#55636f',
    county: '#2c3843',
    place: '#a4b3bf',
    halo: '#1b242c',
    cobalt: '#7fa3ff',
    amber: '#f3b84a',
    gone: '#7f8d99',
    faint: '#6b7985',
    ink: '#e9eef2',
    paper: '#161e26',
  },
} as const

export type MapColors = (typeof MAP_COLORS)[Theme]

const zoom = (...stops: [number, number][]): ExpressionSpecification =>
  ['interpolate', ['exponential', 1.4], ['zoom'], ...stops.flat()] as ExpressionSpecification

/** Town names sit on the town, and move beside it when a circle is already there. */
export const BESIDE_DOTS = {
  'text-variable-anchor': ['center', 'top', 'bottom', 'left', 'right'],
  'text-radial-offset': 1.05,
  'text-justify': 'auto',
} satisfies Partial<SymbolLayerSpecification['layout']>

const isLine: ExpressionSpecification = [
  'match',
  ['geometry-type'],
  ['LineString', 'MultiLineString'],
  true,
  false,
]
const classIn = (...names: string[]): ExpressionSpecification => [
  'match',
  ['get', 'class'],
  names,
  true,
  false,
]

/**
 * A quiet regional map: land, water, main roads and town names, and nothing that competes with
 * the openings. It reads the same tiles as OpenFreeMap's own Positron and Dark styles.
 */
function tileLayers(c: MapColors): LayerSpecification[] {
  const from = { source: 'tiles' }
  const road = (
    id: string,
    classes: string[],
    minzoom: number,
    color: string,
    width: ExpressionSpecification,
  ): LayerSpecification => ({
    ...from,
    id,
    type: 'line',
    'source-layer': 'transportation',
    minzoom,
    filter: ['all', isLine, classIn(...classes)],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': color, 'line-width': width },
  })
  const town = (
    id: string,
    classes: string[],
    minzoom: number,
    size: ExpressionSpecification,
    font: string[],
    rank?: number,
  ): LayerSpecification => ({
    ...from,
    id,
    type: 'symbol',
    'source-layer': 'place',
    minzoom,
    filter: rank
      ? ['all', classIn(...classes), ['<=', ['coalesce', ['get', 'rank'], 99], rank]]
      : classIn(...classes),
    layout: {
      'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
      'text-font': font,
      'text-size': size,
      'text-max-width': 7,
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 99],
      'text-padding': 6,
      ...BESIDE_DOTS,
    },
    paint: { 'text-color': c.place, 'text-halo-color': c.halo, 'text-halo-width': 1.4 },
  })

  return [
    {
      ...from,
      id: 'town-area',
      type: 'fill',
      'source-layer': 'landuse',
      filter: classIn('residential', 'suburb', 'neighbourhood'),
      maxzoom: 13,
      paint: { 'fill-color': c.town },
    },
    {
      ...from,
      id: 'wood',
      type: 'fill',
      'source-layer': 'landcover',
      filter: classIn('wood', 'grass'),
      paint: { 'fill-color': c.wood, 'fill-opacity': 0.8 },
    },
    {
      ...from,
      id: 'park',
      type: 'fill',
      'source-layer': 'park',
      paint: { 'fill-color': c.wood, 'fill-opacity': 0.8 },
    },
    {
      ...from,
      id: 'water',
      type: 'fill',
      'source-layer': 'water',
      paint: { 'fill-color': c.water },
    },
    {
      ...from,
      id: 'river',
      type: 'line',
      'source-layer': 'waterway',
      filter: classIn('river'),
      paint: { 'line-color': c.water, 'line-width': zoom([7, 0.6], [12, 2.4], [16, 6]) },
    },
    road('road-small', ['minor', 'service'], 12, c.small, zoom([12, 0.6], [16, 5])),
    road('road-mid', ['secondary', 'tertiary'], 9, c.small, zoom([9, 0.5], [12, 1.6], [16, 8])),
    road(
      'road-main-edge',
      ['primary', 'trunk'],
      8,
      c.roadEdge,
      zoom([8, 1.2], [12, 3.4], [16, 12]),
    ),
    road('road-main', ['primary', 'trunk'], 8, c.road, zoom([8, 0.6], [12, 2.2], [16, 9])),
    road(
      'highway-edge',
      ['motorway'],
      5,
      c.roadEdge,
      zoom([5, 1.4], [8, 2.8], [12, 5.5], [16, 16]),
    ),
    road('highway', ['motorway'], 5, c.road, zoom([5, 0.5], [8, 1.5], [12, 3.6], [16, 12])),
    {
      ...from,
      id: 'county',
      type: 'line',
      'source-layer': 'boundary',
      minzoom: 7,
      filter: ['==', ['get', 'admin_level'], 6],
      paint: { 'line-color': c.county, 'line-width': 1, 'line-dasharray': [3, 2] },
    },
    {
      ...from,
      id: 'state',
      type: 'line',
      'source-layer': 'boundary',
      filter: ['all', ['<=', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]],
      paint: { 'line-color': c.border, 'line-width': zoom([3, 0.7], [8, 1.3], [12, 2]) },
    },
    {
      ...from,
      id: 'water-name',
      type: 'symbol',
      'source-layer': 'water_name',
      minzoom: 5,
      layout: {
        'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
        'text-font': MEDIUM,
        'text-size': 12,
        'text-max-width': 6,
        'symbol-placement': 'point',
      },
      paint: { 'text-color': c.waterText, 'text-halo-color': c.water, 'text-halo-width': 1 },
    },
    town('village', ['village', 'hamlet', 'suburb'], 11, zoom([11, 11.5], [14, 14]), MEDIUM),
    town('town', ['town'], 7.5, zoom([8, 11.5], [12, 15]), MEDIUM),
    town('city', ['city'], 4, zoom([4, 11.5], [8, 15], [12, 20]), SEMIBOLD, 12),
    {
      ...from,
      id: 'state-name',
      type: 'symbol',
      'source-layer': 'place',
      minzoom: 3.5,
      maxzoom: 7,
      filter: classIn('state'),
      layout: {
        'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
        'text-font': MEDIUM,
        'text-size': 13,
      },
      paint: { 'text-color': c.faint, 'text-halo-color': c.halo, 'text-halo-width': 1.2 },
    },
  ]
}

export function baseStyle(theme: Theme, useTiles: boolean): StyleSpecification {
  const c = MAP_COLORS[theme]
  return {
    version: 8,
    // No `glyphs` address: labels are drawn in this browser with the app's own typeface.
    sources: useTiles ? { tiles: { type: 'vector', url: TILES } } : {},
    layers: [
      {
        id: 'land',
        type: 'background',
        paint: { 'background-color': useTiles ? c.land : c.water },
      },
      ...(useTiles ? tileLayers(c) : []),
    ],
  }
}
