import {
  Map as MapLibre,
  Marker,
  Popup,
  setWorkerUrl,
  type FilterSpecification,
  type GeoJSONSource,
  type MapLayerMouseEvent,
  type PaddingOptions,
} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { Box } from '../lib/filters'
import { milesBetween, pointAt, ringBounds, type Point } from '../lib/geo'
import { plural } from '../lib/labels'
import type { Start } from '../lib/places'
import { collection, dotFeatures, guideFeatures, rangeFeature, type Dot } from './features'
import { MAX_MILES, MIN_MILES } from './limits'
import { addOutlines } from './outlines'
import { baseStyle, MAP_COLORS, MEDIUM, SEMIBOLD, type Theme } from './style'

// MapLibre reads tiles on a second thread, from a file the bundler has to be told about.
setWorkerUrl(workerUrl)

const US: Box = [-124.5, 25, -67, 49]
const SWEEP_MS = 900
/** Circles are revealed in steps, because each step is worked out on the map's second thread. */
const REVEAL_MS = 90
/** How long to wait for the first map tile before drawing the built-in map. */
const TILE_PATIENCE_MS = 7000

export interface View {
  theme: Theme
  start: Start
  miles: number | null
  box: Box | null
  inside: Dot[]
  outside: Dot[]
  /** Posting under the pointer in the list, or open in the panel. */
  hovered: Point | null
  selected: Point | null
  padding: PaddingOptions
  /** What the dots are, for the label shown on hover. */
  noun?: string
}

export interface Events {
  onMiles(miles: number): void
  onDot(dot: Dot): void
  onDotHover(dot: Dot | null): void
  /** The person moved the map themselves, so the list may no longer match it. */
  onMoved(box: Box): void
}

const stillness = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Everything the map does, kept apart from React so drawing never waits for a render. */
export class RadarMapController {
  private map: MapLibre
  private view: View
  private events: Events
  private handle: Marker
  private handleText: HTMLElement
  private bearing = 90
  private dragging = false
  /** How far the ring has been drawn, during the opening sweep. */
  private drawn = Infinity
  private frame = 0
  private useTiles = true
  private tilesSeen = false
  private ready = false
  /** Whether the map moved by itself to show a posting. */
  private panned = false
  private popup = new Popup({
    closeButton: false,
    closeOnClick: false,
    offset: 14,
    className: 'tip',
  })
  private dots = new Map<string, Dot>()

  constructor(container: HTMLElement, view: View, events: Events) {
    this.view = view
    this.events = events
    this.map = new MapLibre({
      container,
      style: baseStyle(view.theme, true),
      bounds: this.target(),
      fitBoundsOptions: { padding: view.padding },
      minZoom: 2.4,
      maxZoom: 15,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: { compact: true },
    })
    this.map.touchZoomRotate.disableRotation()
    this.map.keyboard.disableRotation()

    const { element, text } = this.buildHandle()
    this.handleText = text
    this.handle = new Marker({ element })
    this.placeHandle()

    this.map.on('style.load', () => this.addLayers())
    this.map.on('sourcedata', (event) => {
      if (event.sourceId === 'tiles' && event.tile) this.tilesSeen = true
    })
    this.map.on('error', (event) => {
      if ('sourceId' in event && event.sourceId === 'tiles') this.fallBack()
    })
    window.setTimeout(() => this.fallBack(), TILE_PATIENCE_MS)

    this.map.on('moveend', (event) => {
      if (!event.originalEvent) return
      const b = this.map.getBounds()
      this.events.onMoved([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()])
    })
  }

  destroy(): void {
    cancelAnimationFrame(this.frame)
    this.map.remove()
  }

  resize(): void {
    this.map.resize()
  }

  update(next: View): void {
    const last = this.view
    this.view = next
    if (next.theme !== last.theme) {
      this.ready = false
      this.map.setStyle(baseStyle(next.theme, this.useTiles))
    }
    const moved = next.start.lat !== last.start.lat || next.start.lng !== last.start.lng
    if (moved) this.bearing = 90
    if (moved || next.miles !== last.miles) this.placeHandle()
    if (!this.ready) return

    if (next.inside !== last.inside || next.outside !== last.outside) this.drawDots()
    if (next.hovered !== last.hovered || next.selected !== last.selected) this.drawHighlight()
    if (moved && next.miles !== null && !next.box) this.arrive()
    else if (moved || next.miles !== last.miles || next.box !== last.box) {
      this.drawRange()
      if (!this.dragging && !next.box) this.frameRing(moved)
    }
  }

  /** Bring a posting into the part of the map that isn't covered, or go back when it closes. */
  show(point: Point | null): void {
    if (!point) {
      if (this.panned) this.frameRing(true)
      this.panned = false
      return
    }
    const { top, right, bottom, left } = this.view.padding as Required<PaddingOptions>
    const { width, height } = this.map.getContainer().getBoundingClientRect()
    const { x, y } = this.map.project(point)
    if (x > left && x < width - right && y > top && y < height - bottom) return
    this.panned = true
    const middle: [number, number] = [(left - right) / 2, (top - bottom) / 2]
    this.map.easeTo({ center: point, offset: middle, duration: stillness() ? 0 : 500 })
  }

  zoom(step: 1 | -1): void {
    if (step > 0) this.map.zoomIn()
    else this.map.zoomOut()
  }

  recenter(): void {
    this.frameRing(true)
  }

  private target(): Box {
    const { box, miles, start } = this.view
    return box ?? (miles === null ? US : ringBounds(start, miles))
  }

  private frameRing(animate: boolean): void {
    this.map.fitBounds(this.target(), {
      padding: this.view.padding,
      duration: stillness() || !animate ? 0 : 700,
      maxZoom: 12,
    })
  }

  /** Go to a new starting point with nothing drawn, then draw outward from it. */
  private arrive(): void {
    cancelAnimationFrame(this.frame)
    this.drawn = 0
    this.drawRange()
    this.reveal()
    this.map.once('moveend', () => this.sweep())
    this.frameRing(true)
  }

  private fallBack(): void {
    if (this.tilesSeen || !this.useTiles) return
    this.useTiles = false
    this.ready = false
    this.map.setStyle(baseStyle(this.view.theme, false))
  }

  private source(id: string): GeoJSONSource | undefined {
    return this.map.getSource<GeoJSONSource>(id)
  }

  private addLayers(): void {
    const { map } = this
    const c = MAP_COLORS[this.view.theme]
    const empty = collection([])
    const firstLabel = map.getStyle().layers.find((layer) => layer.type === 'symbol')?.id

    // No simplifying, or the ring would start out as an octagon.
    map.addSource('range', { type: 'geojson', data: empty, tolerance: 0 })
    map.addSource('guides', { type: 'geojson', data: empty })
    map.addSource('outside', { type: 'geojson', data: empty })
    map.addSource('highlight', { type: 'geojson', data: empty })
    map.addSource('inside', {
      type: 'geojson',
      data: empty,
      cluster: true,
      clusterRadius: 26,
      clusterMaxZoom: 11,
      clusterProperties: {
        count: ['+', ['get', 'count']],
        miles: ['min', ['get', 'miles']],
        open: ['max', ['get', 'open']],
        saved: ['max', ['get', 'saved']],
        expected: ['max', ['get', 'expected']],
      },
    })

    map.addLayer(
      {
        id: 'range',
        type: 'fill',
        source: 'range',
        paint: { 'fill-color': c.cobalt, 'fill-opacity': this.view.theme === 'dark' ? 0.13 : 0.08 },
      },
      firstLabel,
    )
    map.addLayer(
      {
        id: 'guides',
        type: 'line',
        source: 'guides',
        paint: { 'line-color': c.faint, 'line-width': 1, 'line-dasharray': [2, 4] },
      },
      firstLabel,
    )
    map.addLayer({
      id: 'guide-names',
      type: 'symbol',
      source: 'guides',
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 420,
        'text-field': ['get', 'label'],
        'text-font': MEDIUM,
        'text-size': 12,
      },
      paint: { 'text-color': c.place, 'text-halo-color': c.halo, 'text-halo-width': 2 },
    })
    map.addLayer({
      id: 'range-edge',
      type: 'line',
      source: 'range',
      paint: { 'line-color': c.cobalt, 'line-width': 2 },
    })
    map.addLayer({
      id: 'outside',
      type: 'circle',
      source: 'outside',
      paint: {
        'circle-radius': 3.5,
        'circle-color': c.faint,
        'circle-opacity': 0.75,
        'circle-stroke-color': c.paper,
        'circle-stroke-width': 1,
      },
    })
    // The starting point. It sits under the circles, so it never hides a number.
    map.addSource('start', { type: 'geojson', data: empty })
    map.addLayer({
      id: 'start',
      type: 'symbol',
      source: 'start',
      layout: {
        'text-field': '+',
        'text-font': SEMIBOLD,
        'text-size': 34,
        // A plus sign sits a little below the middle of its line.
        'text-offset': [0, -0.14],
        'text-allow-overlap': true,
        'text-padding': 0,
      },
      paint: { 'text-color': c.ink, 'text-halo-color': c.halo, 'text-halo-width': 2 },
    })
    const radius = [
      'case',
      ['has', 'point_count'],
      ['+', 11, ['min', 11, ['*', 1.3, ['sqrt', ['get', 'count']]]]],
      ['get', 'radius'],
    ] as never
    map.addLayer({
      id: 'highlight',
      type: 'circle',
      source: 'highlight',
      paint: {
        'circle-radius': 19,
        'circle-color': c.cobalt,
        'circle-opacity': 0.18,
        'circle-stroke-color': c.cobalt,
        'circle-stroke-width': 1.5,
      },
    })
    map.addLayer({
      id: 'inside',
      type: 'circle',
      source: 'inside',
      paint: {
        'circle-radius': radius,
        // Filled means there's something here to apply to. Outlined means there isn't.
        'circle-color': ['case', ['==', ['get', 'open'], 1], c.cobalt, c.paper],
        'circle-stroke-color': [
          'case',
          ['==', ['get', 'saved'], 1],
          c.amber,
          ['==', ['get', 'open'], 1],
          c.paper,
          ['==', ['get', 'expected'], 1],
          c.cobalt,
          c.gone,
        ],
        'circle-stroke-width': [
          'case',
          ['==', ['get', 'saved'], 1],
          3,
          ['==', ['get', 'open'], 1],
          1.5,
          2.5,
        ],
      },
    })
    map.addLayer({
      id: 'counts',
      type: 'symbol',
      source: 'inside',
      filter: ['>', ['get', 'count'], 1],
      layout: {
        'text-field': ['to-string', ['get', 'count']],
        'text-font': SEMIBOLD,
        'text-size': 13,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: { 'text-color': ['case', ['==', ['get', 'open'], 1], c.paper, c.ink] },
    })

    // Invisible letters the size of each circle. Labels keep clear of other labels but not of
    // circles, so this is what makes a town's name step aside instead of hiding under one.
    for (const source of ['outside', 'inside']) {
      map.addLayer({
        id: `elbow-room-${source}`,
        type: 'symbol',
        source,
        layout: {
          'text-field': 'O',
          'text-font': SEMIBOLD,
          'text-size': source === 'outside' ? 8 : ['case', ['>', ['get', 'count'], 1], 28, 15],
          'text-allow-overlap': true,
          'text-padding': 0,
        },
        paint: { 'text-opacity': 0 },
      })
    }

    map.on('click', 'inside', this.onClick)
    map.on('mousemove', 'inside', this.onHover)
    map.on('mouseleave', 'inside', this.onLeave)
    if (!this.useTiles) void addOutlines(map, this.view.theme, 'range')

    const first = !this.ready && this.drawn === Infinity
    this.ready = true
    this.drawDots()
    this.drawHighlight()
    this.drawRange()
    this.reveal()
    if (first && this.view.miles !== null) this.sweep()
  }

  private drawDots(): void {
    const { inside, outside } = this.view
    this.dots = new Map(inside.map((dot) => [dot.id, dot]))
    this.source('inside')?.setData(dotFeatures(inside))
    this.source('outside')?.setData(dotFeatures(outside))
  }

  private drawHighlight(): void {
    const points = [this.view.selected, this.view.hovered].filter((p) => p !== null)
    this.source('highlight')?.setData(
      collection(
        points.map((p) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
          properties: {},
        })),
      ),
    )
  }

  private drawRange(): void {
    const { start, miles, box } = this.view
    this.source('start')?.setData(
      collection([
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [start.lng, start.lat] },
          properties: {},
        },
      ]),
    )
    const shown = miles === null || box ? null : Math.min(miles, this.drawn)
    this.source('range')?.setData(shown ? rangeFeature(start, shown) : collection([]))
    this.source('guides')?.setData(box ? collection([]) : guideFeatures(start, miles))
  }

  /** Show the circles the ring has passed. */
  private reveal(): void {
    const reached: FilterSpecification | null =
      this.drawn === Infinity ? null : ['<=', ['get', 'miles'], this.drawn]
    this.map.setFilter('inside', reached)
    this.map.setFilter(
      'counts',
      reached ? ['all', ['>', ['get', 'count'], 1], reached] : ['>', ['get', 'count'], 1],
    )
  }

  /** Draw the ring outward once, so openings appear in order of distance. */
  private sweep(): void {
    cancelAnimationFrame(this.frame)
    const full = this.view.miles
    if (full === null || stillness()) {
      this.drawn = Infinity
      this.drawRange()
      this.reveal()
      return
    }
    const began = performance.now()
    let revealed = began
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / SWEEP_MS)
      this.drawn = t < 1 ? Math.max(0.5, full * (1 - (1 - t) ** 2)) : Infinity
      if (this.ready) {
        this.drawRange()
        if (t === 1 || now - revealed > REVEAL_MS) {
          revealed = now
          this.reveal()
        }
      }
      if (t < 1) this.frame = requestAnimationFrame(step)
    }
    this.frame = requestAnimationFrame(step)
  }

  private onClick = (event: MapLayerMouseEvent): void => {
    const found = event.features?.[0]
    if (!found) return
    if (found.properties.point_count) {
      const source = this.source('inside')
      void source?.getClusterExpansionZoom(found.properties.cluster_id as number).then((zoom) => {
        this.map.easeTo({ center: event.lngLat, zoom: zoom + 0.3 })
      })
      return
    }
    const dot = this.dots.get(found.properties.id as string)
    if (dot) this.events.onDot(dot)
  }

  private onHover = (event: MapLayerMouseEvent): void => {
    const found = event.features?.[0]
    if (!found) return
    this.map.getCanvas().style.cursor = 'pointer'
    const dot = this.dots.get(found.properties.id as string)
    const count = Number(found.properties.count)
    const at = (found.geometry as GeoJSON.Point).coordinates as [number, number]
    this.popup
      .setLngLat(at)
      .setText(
        dot
          ? `${dot.label}: ${plural(count, this.view.noun ?? 'opening')}`
          : `${plural(count, this.view.noun ?? 'opening')} in this area`,
      )
      .addTo(this.map)
    this.events.onDotHover(dot ?? null)
  }

  private onLeave = (): void => {
    this.map.getCanvas().style.cursor = ''
    this.popup.remove()
    this.events.onDotHover(null)
  }

  // The ring's handle: drag it, or use the arrow keys, to change the distance.

  private buildHandle(): { element: HTMLElement; text: HTMLElement } {
    const element = document.createElement('div')
    element.className = 'ring-handle'
    element.tabIndex = 0
    element.setAttribute('role', 'slider')
    element.setAttribute('aria-label', 'Distance from your starting point')
    element.setAttribute('aria-valuemin', String(MIN_MILES))
    element.setAttribute('aria-valuemax', String(MAX_MILES))
    const text = document.createElement('span')
    element.append(text)

    element.addEventListener('keydown', (event) => {
      const by = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[event.key]
      if (!by || this.view.miles === null) return
      event.preventDefault()
      event.stopPropagation()
      this.events.onMiles(clamp(Math.round(this.view.miles / 5) * 5 + by))
    })
    element.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      element.setPointerCapture(event.pointerId)
      this.dragging = true
      this.drawn = Infinity
      cancelAnimationFrame(this.frame)
      this.reveal()
      element.classList.add('held')
    })
    element.addEventListener('pointermove', (event) => {
      if (!this.dragging) return
      const box = this.map.getContainer().getBoundingClientRect()
      const at = this.map.unproject([event.clientX - box.left, event.clientY - box.top])
      const { start } = this.view
      this.bearing = bearingTo(start, at)
      const miles = milesBetween(start, at)
      const rounded = clamp(miles < 50 ? Math.round(miles) : Math.round(miles / 5) * 5)
      if (rounded !== this.view.miles) this.events.onMiles(rounded)
      else this.placeHandle()
    })
    const release = () => {
      if (!this.dragging) return
      this.dragging = false
      element.classList.remove('held')
      this.frameRing(true)
    }
    element.addEventListener('pointerup', release)
    element.addEventListener('pointercancel', release)
    // Without this a drag on the handle would also pan the map.
    for (const type of ['mousedown', 'touchstart', 'dblclick', 'click'])
      element.addEventListener(type, (event) => event.stopPropagation())
    return { element, text }
  }

  private placeHandle(): void {
    const { start, miles, box } = this.view
    if (miles === null || box) {
      this.handle.remove()
      return
    }
    this.handleText.textContent = `${miles} mi`
    const element = this.handle.getElement()
    element.setAttribute('aria-valuenow', String(miles))
    element.setAttribute('aria-valuetext', `${miles} miles`)
    this.handle.setLngLat(pointAt(start, miles, this.bearing))
    if (!element.isConnected) this.handle.addTo(this.map)
  }
}

const clamp = (miles: number) => Math.min(MAX_MILES, Math.max(MIN_MILES, miles))

function bearingTo(from: Point, to: Point): number {
  const rad = Math.PI / 180
  const dLng = (to.lng - from.lng) * rad
  const y = Math.sin(dLng) * Math.cos(to.lat * rad)
  const x =
    Math.cos(from.lat * rad) * Math.sin(to.lat * rad) -
    Math.sin(from.lat * rad) * Math.cos(to.lat * rad) * Math.cos(dLng)
  return (Math.atan2(y, x) / rad + 360) % 360
}
