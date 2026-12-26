import { useMemo, useState, type ReactNode } from 'react'
import type { LocalEmployer } from '../data/types'
import { Icon } from '../design/Icon'
import type { Hit } from '../lib/filters'
import { plural } from '../lib/labels'
import { Miles, Row, type RowState } from './Row'
import { VirtualList } from './VirtualList'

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

/** What's open: the rows in range, then the ones with no town to measure to. */
export function Results(props: Props) {
  const { scroller, inside, remote, unclear, local, empty, selected, stateOf } = props
  const [open, setOpen] = useState<GroupId | null>(null)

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

  return (
    <div className="results">
      {inside.length === 0 && empty}
      <VirtualList
        label="Openings"
        scroller={scroller}
        items={items}
        height={(item) => (item.kind === 'group' ? 62 : 112)}
      >
        {(item) =>
          item.kind === 'row' ? (
            <Row
              hit={item.hit}
              state={stateOf(item.hit)}
              selected={item.hit.posting.id === selected}
              onOpen={props.onOpen}
              onSave={props.onSave}
              onHover={props.onHover}
            />
          ) : item.kind === 'local' ? (
            <LocalRow employer={item.employer} />
          ) : (
            <Group
              name={GROUPS[item.id].name}
              count={plural(item.count, item.id === 'local' ? 'employer' : 'opening')}
              about={GROUPS[item.id].about}
              open={open === item.id}
              onToggle={() => setOpen(open === item.id ? null : item.id)}
            />
          )
        }
      </VirtualList>
    </div>
  )
}

interface GroupProps {
  name: string
  count: string
  about: string
  open: boolean
  onToggle: () => void
}

/** A heading that opens to show the rows under it. */
export function Group({ name, count, about, open, onToggle }: GroupProps) {
  return (
    <section className={`group${open ? ' open' : ''}`}>
      <button type="button" aria-expanded={open} onClick={onToggle}>
        <span>
          <b>{name}</b> {count}
        </span>
        <Icon name="down" size={16} />
      </button>
      {open && <p>{about}</p>}
    </section>
  )
}

function LocalRow({ employer }: { employer: Nearby }) {
  return (
    <article className="row">
      <p className="miles">
        <Miles miles={employer.miles} />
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
