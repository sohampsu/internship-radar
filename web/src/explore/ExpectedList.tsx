import { memo, useMemo, useState, type ReactNode } from 'react'
import { Icon } from '../design/Icon'
import { SizeBars } from '../design/SizeBars'
import { fromDay, monthAndDay, nextYear, today } from '../lib/dates'
import { byMonth, isLate, type Expected } from '../lib/expected'
import { plural } from '../lib/labels'
import { Group } from './Results'
import { Miles } from './Row'
import { VirtualList } from './VirtualList'

export interface ExpectedState {
  reminded: boolean
  following: boolean
  /** Has an application in the tracker already. */
  applied: boolean
}

interface Props {
  scroller: HTMLElement | null
  list: Expected[]
  /** The share of employers due by now that have come back, from 0 to 1. */
  returned: number | null
  empty: ReactNode
  selected: string | null
  stateOf: (id: string) => ExpectedState
  onOpen: (id: string) => void
  onRemind: (expected: Expected) => void
  onHover: (id: string | null) => void
}

type Item =
  | { kind: 'row'; key: string; expected: Expected }
  | { kind: 'late'; key: string; count: number }
  | { kind: 'month'; key: string; month: string; count: number }

/** Employers that opened here last season and haven't yet, in the order they opened. */
export function ExpectedList(props: Props) {
  const { scroller, list, returned, empty, selected, stateOf } = props
  const [showLate, setShowLate] = useState(false)

  const items = useMemo(() => {
    const row = (expected: Expected): Item => ({
      kind: 'row',
      key: expected.employer.company.id,
      expected,
    })
    const late = list.filter((expected) => isLate(expected))
    const items: Item[] = []
    if (late.length) {
      items.push({ kind: 'late', key: 'late', count: late.length })
      if (showLate) items.push(...late.map(row))
    }
    for (const { month, list: those } of byMonth(list.filter((expected) => !isLate(expected))))
      items.push({ kind: 'month', key: month, month, count: those.length }, ...those.map(row))
    return items
  }, [list, showLate])

  return (
    <div className="results">
      <p className="expected-about">
        They listed tech internships here last season, and nothing near the same town since.
        {returned !== null &&
          ` The dates are a guide: across the US, ${Math.round(returned * 100)}% of those due by now have come back.`}
      </p>
      {list.length === 0 && empty}
      <VirtualList
        label="Employers that haven't opened yet"
        scroller={scroller}
        items={items}
        height={(item) => (item.kind === 'row' ? 112 : item.kind === 'late' ? 62 : 46)}
      >
        {(item) =>
          item.kind === 'row' ? (
            <ExpectedRow
              expected={item.expected}
              state={stateOf(item.expected.employer.company.id)}
              selected={item.expected.employer.company.id === selected}
              onOpen={props.onOpen}
              onRemind={props.onRemind}
              onHover={props.onHover}
            />
          ) : item.kind === 'late' ? (
            <Group
              name="Open by now last season"
              count={plural(item.count, 'employer')}
              about="They may be late, or not hiring here this time. The list can also miss an opening, so check their own pages."
              open={showLate}
              onToggle={() => setShowLate(!showLate)}
            />
          ) : (
            <h2 className="month">
              {monthName(item.month)} <span>{item.count}</span>
            </h2>
          )
        }
      </VirtualList>
    </div>
  )
}

/** The month this season that matches one from last season, with the year only if it's not this one. */
function monthName(month: string): string {
  const day = nextYear(`${month}-01`)
  return fromDay(day).toLocaleDateString('en-US', {
    month: 'long',
    year: day.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric',
  })
}

interface RowProps {
  expected: Expected
  state: ExpectedState
  selected: boolean
  onOpen: (id: string) => void
  onRemind: (expected: Expected) => void
  onHover: (id: string | null) => void
}

const ExpectedRow = memo(function ExpectedRow(props: RowProps) {
  const { expected, state, selected, onOpen, onRemind, onHover } = props
  const { employer, openings, towns, miles, listed } = expected
  const { company } = employer
  const more = openings.length - 1
  return (
    <article
      className={`row${selected ? ' selected' : ''}`}
      data-employer={company.id}
      onPointerEnter={() => onHover(company.id)}
      onPointerLeave={() => onHover(null)}
    >
      <p className="miles">
        <Miles miles={miles} />
      </p>
      <div className="what">
        <h3>
          <button type="button" onClick={() => onOpen(company.id)}>
            {company.name}
          </button>{' '}
          <SizeBars size={company.size} />
        </h3>
        <p>
          {openings[0]!.title}
          {more > 0 && ` and ${plural(more, 'more role')}`}
        </p>
        <p className="where">
          {towns[0]!.label}
          {towns.length > 1 && ` and ${plural(towns.length - 1, 'more place')}`}
        </p>
        <p className="meta">
          <span>Listed {monthAndDay(listed)} last season</span>
          {state.applied && <span>Applied here before</span>}
          {state.following && <span>Following</span>}
        </p>
      </div>
      <button
        type="button"
        className={`icon-btn save${state.reminded ? ' on' : ''}`}
        aria-pressed={state.reminded}
        aria-label={`Remind me about ${company.name}`}
        title={state.reminded ? 'Reminder set' : 'Remind me'}
        onClick={() => onRemind(expected)}
      >
        <Icon name="calendar" />
      </button>
    </article>
  )
})
