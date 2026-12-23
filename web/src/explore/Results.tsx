import { useVirtualizer } from '@tanstack/react-virtual'
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { LocalEmployer } from '../data/types'
import { Icon } from '../design/Icon'
import type { Hit } from '../lib/filters'
import { distance, plural } from '../lib/labels'
import { Row, type RowState } from './Row'

export type GroupId = 'remote' | 'unclear' | 'local'

const GROUPS: Record<GroupId, { name: string; about: string }> = {
  remote: { name: 'Remote', about: 'Not tied to a place, so not on the map.' },
  unclear: {
    name: 'City not stated',
    about: 'The posting names only a state or country, so there is no distance to show.',
  },
  local: {
    name: 'Check these yourself',
    about:
      "These nearby employers' openings can't be read automatically. Each opens a hiring page.",
  },
}

type Item =
  | { kind: 'row'; key: string; hit: Hit }
  | { kind: 'group'; key: string; id: GroupId; count: number }
  | { kind: 'local'; key: string; employer: Nearby }

export type Nearby = LocalEmployer & { miles: number }

interface Props {
  /** The element that scrolls, or null until it's on the page. */
  scroller: HTMLElement | null
  inside: Hit[]
  remote: Hit[]
  unclear: Hit[]
  local: Nearby[]
  empty: ReactNode
  selected: string | null
  stateOf: (hit: Hit) => RowState
  onOpen: (id: string) => void
  onSave: (id: string) => void
  onHover: (id: string | null) => void
}

/** The list. Only the rows on screen are drawn, so thousands scroll smoothly. */
export function Results(props: Props) {
  const { scroller, inside, remote, unclear, local, empty, selected, stateOf } = props
  const [open, setOpen] = useState<GroupId | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const [margin, setMargin] = useState(0)

  const items = useMemo(() => {
    const rows = (hits: Hit[], group: string): Item[] =>
      hits.map((hit) => ({ kind: 'row', key: `${group}-${hit.posting.id}`, hit }))
    const all = rows(inside, 'in')
    for (const [id, hits] of [
      ['remote', remote],
      ['unclear', unclear],
    ] as const) {
      if (!hits.length) continue
      all.push({ kind: 'group', key: id, id, count: hits.length })
      if (open === id) all.push(...rows(hits, id))
    }
    if (local.length) {
      all.push({ kind: 'group', key: 'local', id: 'local', count: local.length })
      if (open === 'local')
        all.push(
          ...local.map((e): Item => ({ kind: 'local', key: `local-${e.name}`, employer: e })),
        )
    }
    return all
  }, [inside, remote, unclear, local, open])

  // The list starts below the search controls, whose height changes with the filters.
  useLayoutEffect(() => {
    const element = list.current
    if (!element || !scroller) return
    const measure = () =>
      setMargin(
        Math.round(
          element.getBoundingClientRect().top -
            scroller.getBoundingClientRect().top +
            scroller.scrollTop,
        ),
      )
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(element.parentElement!)
    return () => watch.disconnect()
  }, [scroller, inside.length === 0])

  const virtual = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroller,
    estimateSize: (i) => (items[i]?.kind === 'group' ? 62 : 112),
    getItemKey: (i) => items[i]?.key ?? i,
    overscan: 6,
    scrollMargin: margin,
  })

  return (
    <div className="results">
      {inside.length === 0 && empty}
      <div
        ref={list}
        className="rows"
        role="feed"
        aria-label="Openings"
        style={{ height: virtual.getTotalSize() }}
      >
        {virtual.getVirtualItems().map((v) => {
          const item = items[v.index]
          if (!item) return null
          return (
            <div
              key={v.key}
              ref={virtual.measureElement}
              data-index={v.index}
              style={{ transform: `translateY(${v.start - margin}px)` }}
            >
              {item.kind === 'row' ? (
                <Row
                  hit={item.hit}
                  position={v.index + 1}
                  total={items.length}
                  state={stateOf(item.hit)}
                  selected={item.hit.posting.id === selected}
                  onOpen={props.onOpen}
                  onSave={props.onSave}
                  onHover={props.onHover}
                />
              ) : item.kind === 'local' ? (
                <LocalRow employer={item.employer} />
              ) : (
                <section className={`group${open === item.id ? ' open' : ''}`}>
                  <button
                    type="button"
                    aria-expanded={open === item.id}
                    onClick={() => setOpen(open === item.id ? null : item.id)}
                  >
                    <span>
                      <b>{GROUPS[item.id].name}</b>{' '}
                      {plural(item.count, item.id === 'local' ? 'employer' : 'opening')}
                    </span>
                    <Icon name="down" size={16} />
                  </button>
                  {open === item.id && <p>{GROUPS[item.id].about}</p>}
                </section>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function LocalRow({ employer }: { employer: Nearby }) {
  const [number, unit] = distance(employer.miles)
  return (
    <article className="row">
      <p className="miles">
        <b>{number}</b>
        <span>{unit}</span>
      </p>
      <div className="what">
        <h3>
          <a href={employer.url} target="_blank" rel="noreferrer noopener">
            {employer.name}
          </a>
        </h3>
        <p className="where">{employer.town}</p>
      </div>
      <Icon name="out" size={18} />
    </article>
  )
}
