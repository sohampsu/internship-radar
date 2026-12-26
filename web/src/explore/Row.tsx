import { memo } from 'react'
import { Icon } from '../design/Icon'
import { SizeBars } from '../design/SizeBars'
import { ago } from '../lib/dates'
import type { Hit } from '../lib/filters'
import { distance, MODES, plural } from '../lib/labels'

export interface RowState {
  isNew: boolean
  applied: boolean
  /** Applied to a different role at this company. */
  appliedBefore: boolean
  saved: boolean
  following: boolean
}

interface Props {
  hit: Hit
  state: RowState
  selected: boolean
  onOpen: (id: string) => void
  onSave: (id: string) => void
  onHover: (id: string | null) => void
}

export const Row = memo(function Row(props: Props) {
  const { hit, state, selected, onOpen, onSave, onHover } = props
  const { posting, miles, nearest } = hit
  const others = posting.places.length - 1
  const place = nearest ?? posting.places[0]
  return (
    <article
      className={`row${selected ? ' selected' : ''}${state.applied ? ' applied' : ''}`}
      data-posting={posting.id}
      onPointerEnter={() => onHover(posting.id)}
      onPointerLeave={() => onHover(null)}
    >
      <p className="miles">
        <Miles miles={miles} remote={place?.precision === 'remote'} region={place?.region} />
      </p>
      <div className="what">
        <h3>
          <button type="button" onClick={() => onOpen(posting.id)}>
            {posting.title}
          </button>
        </h3>
        <p className="who">
          {posting.company.name} <SizeBars size={posting.company.size} />
        </p>
        <p className="where">
          {place?.label ?? 'Location not stated'}
          {others > 0 && ` and ${plural(others, 'more place')}`}
        </p>
        <p className="meta">
          {state.applied && (
            <span className="tag gone">
              <Icon name="check" size={15} /> Applied
            </span>
          )}
          {!state.applied && state.isNew && <span className="tag new">New</span>}
          <span>{ago(posting.posted)}</span>
          {posting.mode && posting.mode !== 'remote' && <span>{MODES[posting.mode]}</span>}
          {posting.links.length > 1 && <span>{plural(posting.links.length, 'opening')}</span>}
          {posting.season && <span>Season not stated</span>}
          {!state.applied && state.appliedBefore && <span>Applied here before</span>}
          {state.following && <span>Following</span>}
        </p>
      </div>
      <button
        type="button"
        className={`icon-btn save${state.saved ? ' on' : ''}`}
        aria-pressed={state.saved}
        aria-label={`Save ${posting.title} at ${posting.company.name}`}
        onClick={() => onSave(posting.id)}
      >
        <Icon name="bookmark" fill={state.saved} />
      </button>
    </article>
  )
})

interface MilesProps {
  miles: number | null
  remote?: boolean
  region?: string
}

/** The number a row starts with, or what to say when there's no town to measure to. */
export function Miles({ miles, remote, region }: MilesProps) {
  if (miles === null)
    return <span className="no-miles">{remote ? 'Remote' : (region ?? 'US')}</span>
  const [number, unit] = distance(miles)
  return (
    <>
      <b>{number}</b>
      <span>{unit}</span>
    </>
  )
}
