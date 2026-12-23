import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon } from '../design/Icon'
import { SizeBars } from '../design/SizeBars'
import type { Box } from '../lib/filters'
import { RadarMapController, type Events, type View } from './controller'
import './map.css'

type Props = View &
  Events & {
    /** Offered after the person moves the map. */
    onListView?: (box: Box) => void
    onFailed: () => void
  }

export default function RadarMap(props: Props) {
  const container = useRef<HTMLDivElement>(null)
  const controller = useRef<RadarMapController>(null)
  const latest = useRef(props)
  const [moved, setMoved] = useState<Box | null>(null)
  useLayoutEffect(() => {
    latest.current = props
  })

  useEffect(() => {
    const element = container.current
    if (!element) return
    let map: RadarMapController
    try {
      map = new RadarMapController(element, latest.current, {
        onMiles: (miles) => latest.current.onMiles(miles),
        onDot: (dot) => latest.current.onDot(dot),
        onDotHover: (dot) => latest.current.onDotHover(dot),
        onMoved: (box) => {
          latest.current.onMoved(box)
          setMoved(box)
        },
      })
    } catch {
      // No WebGL. The list works without the map.
      latest.current.onFailed()
      return
    }
    controller.current = map
    const resize = new ResizeObserver(() => map.resize())
    resize.observe(element)
    return () => {
      resize.disconnect()
      controller.current = null
      map.destroy()
    }
  }, [])

  const { theme, start, miles, box, inside, outside, hovered, selected, padding } = props
  useEffect(() => {
    controller.current?.update({
      theme,
      start,
      miles,
      box,
      inside,
      outside,
      hovered,
      selected,
      padding,
    })
  }, [theme, start, miles, box, inside, outside, hovered, selected, padding])

  useEffect(() => controller.current?.show(selected), [selected, padding])

  // A new place or distance puts the ring back in view, so there's nothing left to offer.
  useEffect(() => setMoved(null), [start, miles, box])

  return (
    <div className="map">
      <div className="map-canvas" ref={container} role="region" aria-label="Map of openings" />
      {moved && props.onListView && (
        <button
          type="button"
          className="btn small map-offer"
          onClick={() => {
            props.onListView?.(moved)
            setMoved(null)
          }}
        >
          List what's in this view
        </button>
      )}
      <div className="map-tools">
        <button type="button" onClick={() => controller.current?.zoom(1)} aria-label="Zoom in">
          <Icon name="plus" />
        </button>
        <button type="button" onClick={() => controller.current?.zoom(-1)} aria-label="Zoom out">
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
            <path d="M4 10h12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
        <button
          type="button"
          onClick={() => {
            controller.current?.recenter()
            setMoved(null)
          }}
          aria-label="Back to my range"
        >
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <circle cx="10" cy="10" r="6.5" stroke="currentColor" strokeWidth="1.6" />
            <path
              d="M10 7v6M7 10h6"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
      <details className="map-key">
        <summary>Map key</summary>
        <ul>
          <li>
            <i className="key-dot open" /> Something here is new to you
          </li>
          <li>
            <i className="key-dot applied" /> You've applied to everyone here
          </li>
          <li>
            <i className="key-dot saved" /> You saved something here
          </li>
          <li>
            <i className="key-dot far" /> Outside your range
          </li>
          <li>
            <span className="key-bars">
              <SizeBars size="small" label={false} />
            </span>
            A bigger circle is a bigger company. A number is how many openings share a town.
          </li>
        </ul>
      </details>
    </div>
  )
}
