import { useState } from 'react'
import { say } from '../design/Toast'
import { shortDate } from '../lib/dates'
import {
  CLOSED_REASONS,
  moveTo,
  STAGE_ORDER,
  STAGES,
  updateApplication,
  type Application,
  type Stage,
} from './model'

interface Props {
  applications: Application[]
  selected?: string
  onOpen: (id: string) => void
}

/** One column per stage. Drag an application across, or open it and change its stage. */
export function Board({ applications, selected, onOpen }: Props) {
  const [held, setHeld] = useState<string | null>(null)
  const [over, setOver] = useState<Stage | null>(null)

  const drop = (stage: Stage) => {
    const app = applications.find((a) => a.id === held)
    setHeld(null)
    setOver(null)
    if (!app || app.stage === stage) return
    updateApplication(app.id, (a) => moveTo(a, stage))
    say(`Moved ${app.company} to ${STAGES[stage]}`, () => updateApplication(app.id, () => app))
  }

  return (
    <div className="board">
      {STAGE_ORDER.map((stage) => {
        const apps = applications.filter((app) => app.stage === stage)
        // The ones wanted most come first, while there's still a choice of where to apply.
        if (stage === 'saved') apps.sort((a, b) => (b.excitement ?? 0) - (a.excitement ?? 0))
        return (
          <section
            key={stage}
            className={`column${over === stage ? ' over' : ''}`}
            aria-label={`${STAGES[stage]}, ${apps.length}`}
            onDragOver={(event) => {
              event.preventDefault()
              event.dataTransfer.dropEffect = 'move'
              setOver(stage)
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node)) setOver(null)
            }}
            onDrop={(event) => {
              event.preventDefault()
              drop(stage)
            }}
          >
            <h2>
              {STAGES[stage]} <span>{apps.length}</span>
            </h2>
            <ul>
              {apps.map((app) => (
                <li
                  key={app.id}
                  draggable
                  className={[
                    'ticket',
                    held === app.id && 'held',
                    selected === app.id && 'selected',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'move'
                    event.dataTransfer.setData('text/plain', app.company)
                    setHeld(app.id)
                  }}
                  onDragEnd={() => {
                    setHeld(null)
                    setOver(null)
                  }}
                >
                  <Ticket app={app} onOpen={onOpen} />
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

function Ticket({ app, onOpen }: { app: Application; onOpen: (id: string) => void }) {
  const next = app.stage === 'closed' ? undefined : app.tasks.find((task) => !task.done)
  const since = app.history.at(-1)?.on
  return (
    <>
      <h3>
        <button type="button" onClick={() => onOpen(app.id)}>
          {app.company}
        </button>
      </h3>
      {app.title && <p>{app.title}</p>}
      {app.place && <p className="note">{app.place}</p>}
      {next && (
        <p className="next">
          {next.label}
          {next.due && `, due ${shortDate(next.due)}`}
        </p>
      )}
      {app.closedReason && (
        <p className="note">
          {CLOSED_REASONS[app.closedReason]}
          {since && ` ${shortDate(since)}`}
        </p>
      )}
    </>
  )
}
