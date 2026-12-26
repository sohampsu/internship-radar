import type { RadarData } from '../data/types'
import { Icon } from '../design/Icon'
import { say } from '../design/Toast'
import { daysBetween, shortDate, today } from '../lib/dates'
import { go } from '../lib/route'
import { DUE_GROUPS, dueItems, groupOf, type DueGroup, type DueItem } from './due'
import {
  addApplications,
  newId,
  personal,
  removeApplication,
  updateApplication,
  type Personal,
} from './model'

interface Props {
  saved: Personal
  data: RadarData
  onOpen: (id: string) => void
}

/** What needs doing, by date. The number says how many days away it is. */
export function Due({ saved, data, onOpen }: Props) {
  const items = dueItems(saved, today(), data)
  const groups = new Map<DueGroup, DueItem[]>()
  for (const item of items) {
    const group = groupOf(item)
    groups.set(group, [...(groups.get(group) ?? []), item])
  }

  if (!items.length)
    return (
      <div className="start">
        <h1>Nothing is due</h1>
        <p>
          Add a to-do or an interview to any application and it will show up here by date. A week
          after you apply somewhere, you'll also see a prompt to follow up.
        </p>
      </div>
    )

  return (
    <div className="due">
      {(Object.keys(DUE_GROUPS) as DueGroup[]).map((group) => {
        const list = groups.get(group)
        if (!list) return null
        return (
          <section key={group}>
            <h2>
              {DUE_GROUPS[group]} <span>{list.length}</span>
            </h2>
            <ul>
              {list.map((item) => (
                <Item key={item.key} item={item} onOpen={onOpen} />
              ))}
            </ul>
            {group === 'followup' && (
              <p className="note">
                These come up one and two weeks after you apply, if you haven't heard back.{' '}
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    personal.set((p) => ({ ...p, followUpPrompts: false }))
                    say('Follow-up prompts are off', () =>
                      personal.set((p) => ({ ...p, followUpPrompts: true })),
                    )
                  }}
                >
                  Turn these off
                </button>
              </p>
            )}
          </section>
        )
      })}
      {!saved.followUpPrompts && (
        <p className="note">
          Follow-up prompts are off.{' '}
          <button
            type="button"
            className="link"
            onClick={() => personal.set((p) => ({ ...p, followUpPrompts: true }))}
          >
            Turn them on
          </button>
        </p>
      )}
    </div>
  )
}

function Item({ item, onOpen }: { item: DueItem; onOpen: (id: string) => void }) {
  const { app, kind, on, taskId } = item
  const days = on ? daysBetween(today(), on) : null

  const finish = () => {
    updateApplication(app.id, (a) => ({
      ...a,
      tasks: a.tasks.map((t) => (t.id === taskId ? { ...t, done: today() } : t)),
      updatedOn: today(),
    }))
    say('Marked as done', () =>
      updateApplication(app.id, (a) => ({
        ...a,
        tasks: a.tasks.map((t) => (t.id === taskId ? { ...t, done: undefined } : t)),
      })),
    )
  }

  const followUp = (sent: boolean) =>
    updateApplication(app.id, (a) => ({
      ...a,
      followUps: a.followUps + 1,
      tasks: sent ? [...a.tasks, { id: newId(), label: 'Followed up', done: today() }] : a.tasks,
      updatedOn: today(),
    }))

  return (
    <li className={`due-item${days !== null && days < 0 && kind === 'task' ? ' late' : ''}`}>
      <p className="miles">
        {kind === 'followup' ? (
          <span className="no-miles">{on && shortDate(on).replace(/^\w+, /, '')}</span>
        ) : days === null ? (
          <span className="no-miles">No date</span>
        ) : days === 0 ? (
          <span className="no-miles">Today</span>
        ) : (
          <>
            <b>{Math.abs(days)}</b>
            <span>
              {Math.abs(days) === 1 ? 'day' : 'days'}
              {days < 0 && ' late'}
            </span>
          </>
        )}
      </p>
      <div className="what">
        <h3>
          <button type="button" onClick={() => onOpen(app.id)}>
            {item.label}
          </button>
        </h3>
        <p className="who">{app.company}</p>
        {app.title && <p className="where">{app.title}</p>}
        {on && kind !== 'followup' && <p className="where">{shortDate(on)}</p>}
      </div>
      <div className="due-actions">
        {kind === 'task' && (
          <>
            {!on && (
              <label>
                <span className="sr">When {item.label} is due</span>
                <input
                  type="date"
                  className="field"
                  onChange={(event) => {
                    const due = event.target.value
                    if (!due || due < '2000') return
                    updateApplication(app.id, (a) => ({
                      ...a,
                      tasks: a.tasks.map((t) => (t.id === taskId ? { ...t, due } : t)),
                      updatedOn: today(),
                    }))
                  }}
                />
              </label>
            )}
            <button type="button" className="btn small" onClick={finish}>
              <Icon name="check" size={17} /> Done
            </button>
          </>
        )}
        {kind === 'opened' && (
          <>
            <button
              type="button"
              className="btn small"
              onClick={() => go({ view: 'explore', company: app.companyId })}
            >
              See {app.company}
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => {
                removeApplication(app.id)
                say(`Removed the reminder about ${app.company}`, () => addApplications([app]))
              }}
            >
              <Icon name="check" size={17} /> Done
            </button>
          </>
        )}
        {kind === 'followup' && (
          <>
            <button type="button" className="btn small" onClick={() => followUp(true)}>
              <Icon name="check" size={17} /> Sent
            </button>
            <button type="button" className="btn small" onClick={() => followUp(false)}>
              Skip
            </button>
          </>
        )}
      </div>
    </li>
  )
}
