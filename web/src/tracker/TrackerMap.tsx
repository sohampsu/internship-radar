import { lazy, Suspense, useMemo, useState, type ComponentProps } from 'react'
import { change, useSearch } from '../explore/state'
import { milesBetween } from '../lib/geo'
import { plural } from '../lib/labels'
import { useTheme } from '../lib/theme'
import type { Dot } from '../map/features'
import type { Application } from './model'

const RadarMap = lazy(() => import('../map/RadarMap'))
const EDGE = { top: 56, right: 72, bottom: 56, left: 56 }

interface Props {
  applications: Application[]
  selected?: Application
  onOpen: (id: string) => void
}

/** Where the applications are. Filled is still open, outlined is closed, amber has a to-do. */
export function TrackerMap({ applications, selected, onOpen }: Props) {
  const theme = useTheme()
  const { start, miles } = useSearch()
  const [town, setTown] = useState<Dot | null>(null)
  const [failed, setFailed] = useState(false)

  const dots = useMemo(() => {
    const dots = new Map<string, Dot>()
    for (const app of applications) {
      if (app.lat === undefined || app.lng === undefined) continue
      const id = `${app.lat.toFixed(3)},${app.lng.toFixed(3)}`
      const waiting = app.stage !== 'closed' && app.tasks.some((task) => !task.done)
      const mark = app.stage === 'closed' ? 'applied' : waiting ? 'saved' : 'open'
      const dot = dots.get(id)
      if (!dot) {
        const at = { lat: app.lat, lng: app.lng }
        const label = app.place.split(' / ')[0]!
        dots.set(id, {
          ...at,
          id,
          label,
          miles: milesBetween(start, at),
          ids: [app.id],
          size: 'small',
          mark,
        })
      } else {
        dot.ids.push(app.id)
        dot.size = null
        if (mark === 'saved' || (mark === 'open' && dot.mark === 'applied')) dot.mark = mark
      }
    }
    return [...dots.values()]
  }, [applications, start])

  const unplaced = applications.filter((app) => app.lat === undefined).length
  const point = useMemo(
    () =>
      selected?.lat !== undefined && selected.lng !== undefined
        ? { lat: selected.lat, lng: selected.lng }
        : null,
    [selected],
  )
  const here = town && applications.filter((app) => town.ids.includes(app.id))

  return (
    <div className="tracker-map">
      <div className="map-area">
        {failed ? (
          <p className="page-note">This browser can't draw the map. The other views still work.</p>
        ) : (
          <Suspense fallback={<div className="map-wait" />}>
            <RadarMap
              theme={theme}
              start={start}
              miles={miles}
              box={null}
              inside={dots}
              outside={NONE}
              hovered={null}
              selected={point}
              padding={EDGE}
              noun="application"
              legend={LEGEND}
              onMiles={(next) => change({ miles: next })}
              onDot={(dot) => {
                if (dot.ids.length === 1) onOpen(dot.ids[0]!)
                setTown(dot.ids.length === 1 ? null : dot)
              }}
              onDotHover={ignore}
              onMoved={ignore}
              onFailed={() => setFailed(true)}
            />
          </Suspense>
        )}
      </div>
      {here && (
        <div className="town-list">
          <h2>{town.label}</h2>
          <ul>
            {here.map((app) => (
              <li key={app.id}>
                <button type="button" className="option" onClick={() => onOpen(app.id)}>
                  <span>
                    <b>{app.company}</b>
                    <br />
                    {app.title}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {unplaced > 0 && (
        <p className="note map-note">
          {plural(unplaced, 'application')} without a town {unplaced === 1 ? "isn't" : "aren't"}{' '}
          shown.
        </p>
      )}
    </div>
  )
}

const NONE: Dot[] = []
const LEGEND: ComponentProps<typeof RadarMap>['legend'] = [
  ['open', 'Still open'],
  ['saved', 'Something here to finish'],
  ['applied', 'All closed'],
]
const ignore = () => {}
