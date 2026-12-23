import { useMemo, useState } from 'react'
import { Icon } from '../design/Icon'
import { shortDate, today } from '../lib/dates'
import { plural } from '../lib/labels'
import {
  CLOSED_REASONS,
  moveTo,
  STAGE_ORDER,
  STAGES,
  updateApplication,
  type Application,
  type Stage,
} from './model'

type Column = 'company' | 'title' | 'place' | 'stage' | 'applied' | 'next'

const COLUMNS: Record<Column, { name: string; sortBy: (app: Application) => string }> = {
  company: { name: 'Company', sortBy: (a) => a.company.toLowerCase() },
  title: { name: 'Role', sortBy: (a) => a.title.toLowerCase() },
  place: { name: 'Location', sortBy: (a) => a.place.toLowerCase() },
  stage: { name: 'Stage', sortBy: (a) => String(STAGE_ORDER.indexOf(a.stage)) },
  applied: { name: 'Applied', sortBy: (a) => a.appliedOn ?? '' },
  next: { name: 'Next', sortBy: (a) => nextTask(a)?.due ?? (nextTask(a) ? '9999' : '') },
}

const nextTask = (app: Application) =>
  app.stage === 'closed' ? undefined : app.tasks.find((task) => !task.done)

interface Props {
  applications: Application[]
  selected?: string
  onOpen: (id: string) => void
}

export function ApplicationTable({ applications, selected, onOpen }: Props) {
  const [text, setText] = useState('')
  const [stage, setStage] = useState<Stage | null>(null)
  const [sort, setSort] = useState<{ by: Column; down: boolean }>({ by: 'company', down: false })

  const rows = useMemo(() => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean)
    const { sortBy } = COLUMNS[sort.by]
    return applications
      .filter((app) => {
        const all = `${app.company} ${app.title} ${app.place} ${app.notes ?? ''}`.toLowerCase()
        return (!stage || app.stage === stage) && words.every((word) => all.includes(word))
      })
      .sort((a, b) => {
        const [x, y] = [sortBy(a), sortBy(b)]
        // Empty cells stay at the bottom whichever way the column is sorted.
        if (!x || !y) return x ? -1 : y ? 1 : 0
        return (sort.down ? -1 : 1) * x.localeCompare(y)
      })
  }, [applications, text, stage, sort])

  return (
    <div className="table-view">
      <div className="table-tools">
        <label className="text-search">
          <Icon name="search" size={18} />
          <span className="sr">Search your applications</span>
          <input
            type="search"
            value={text}
            placeholder="Company, role or note"
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        <div className="picks" role="group" aria-label="Stage">
          {STAGE_ORDER.map((s) => {
            const count = applications.filter((app) => app.stage === s).length
            if (!count) return null
            return (
              <button
                key={s}
                type="button"
                className={`chip${stage === s ? ' on' : ''}`}
                aria-pressed={stage === s}
                onClick={() => setStage(stage === s ? null : s)}
              >
                {STAGES[s]} {count}
              </button>
            )
          })}
        </div>
        <p className="note" aria-live="polite">
          {plural(rows.length, 'application')}
        </p>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {(Object.keys(COLUMNS) as Column[]).map((by) => (
                <th
                  key={by}
                  scope="col"
                  aria-sort={sort.by === by ? (sort.down ? 'descending' : 'ascending') : undefined}
                >
                  <button
                    type="button"
                    onClick={() => setSort({ by, down: sort.by === by && !sort.down })}
                  >
                    {COLUMNS[by].name}
                    <Icon name="down" size={13} />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((app) => {
              const next = nextTask(app)
              const late = next?.due && next.due < today()
              return (
                <tr key={app.id} className={selected === app.id ? 'selected' : undefined}>
                  <th scope="row">
                    <button type="button" className="link" onClick={() => onOpen(app.id)}>
                      {app.company}
                    </button>
                  </th>
                  <td>{app.title || <span className="blank-cell">No role yet</span>}</td>
                  <td>{app.place}</td>
                  <td>
                    <select
                      aria-label={`Stage of ${app.company}`}
                      value={app.stage}
                      onChange={(event) =>
                        updateApplication(app.id, (a) => moveTo(a, event.target.value as Stage))
                      }
                    >
                      {STAGE_ORDER.map((s) => (
                        <option key={s} value={s}>
                          {s === 'closed' && app.closedReason
                            ? CLOSED_REASONS[app.closedReason]
                            : STAGES[s]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>{app.appliedOn && shortDate(app.appliedOn).replace(/^\w+, /, '')}</td>
                  <td className={late ? 'late' : undefined}>
                    {next && next.label}
                    {next?.due && `, ${shortDate(next.due)}`}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="empty">No applications match.</p>}
      </div>
    </div>
  )
}
