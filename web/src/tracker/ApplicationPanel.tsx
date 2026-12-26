import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { RadarData } from '../data/types'
import { Icon } from '../design/Icon'
import { say } from '../design/Toast'
import { ago, shortDate, today } from '../lib/dates'
import { jobKey, safeLink } from '../lib/jobKey'
import { plural } from '../lib/labels'
import { findTown } from '../lib/places'
import { go } from '../lib/route'
import { useStore } from '../lib/store'
import { download } from './backup'
import { eventsFor, writeCalendar } from './calendar'
import {
  addApplications,
  CLOSED_REASONS,
  moveTo,
  newId,
  personal,
  removeApplication,
  STAGE_ORDER,
  STAGES,
  updateApplication,
  type Application,
  type ClosedReason,
  type Contact,
  type Interview,
  type Stage,
  type Task,
} from './model'
import { openedFor } from './reminders'

interface Props {
  app: Application
  data: RadarData
  /** When the posting was taken down, in seconds, if it was. */
  closedAt?: number
  onClose: () => void
}

/** Everything about one application. Changes are saved as they're typed. */
export function ApplicationPanel({ app, data, closedAt, onClose }: Props) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    ref.current?.focus({ preventScroll: true })
    return () => before?.focus?.({ preventScroll: true })
  }, [])

  const change = (part: Partial<Application>) =>
    updateApplication(app.id, (a) => ({ ...a, ...part, updatedOn: today() }))
  const posting = app.key ? data.byKey.get(app.key) : undefined
  const opened = openedFor(app, data).length
  const events = eventsFor(app)
  const link = safeLink(app.link)

  const remove = () => {
    removeApplication(app.id)
    onClose()
    say(`Deleted ${app.company}`, () => addApplications([app]))
  }

  return (
    <aside
      ref={ref}
      className="panel application"
      tabIndex={-1}
      aria-label={`${app.company}, ${app.title || 'application'}`}
      onKeyDown={(event) => event.key === 'Escape' && onClose()}
    >
      <button type="button" className="back" onClick={onClose}>
        <Icon name="close" size={18} /> Close
      </button>

      <Line
        className="title-field"
        label="Company"
        value={app.company}
        onChange={(company) => change({ company })}
      />
      <Line
        className="role-field"
        label="Role"
        placeholder="Add the role"
        value={app.title}
        onChange={(title) => change({ title })}
      />

      <div className="stage-row">
        <Choice
          label="Stage"
          value={app.stage}
          options={STAGE_ORDER.map((s) => [s, STAGES[s]])}
          onChange={(stage) => updateApplication(app.id, (a) => moveTo(a, stage as Stage))}
        />
        {app.stage === 'closed' && (
          <Choice
            label="Why it closed"
            value={app.closedReason ?? 'rejected'}
            options={Object.entries(CLOSED_REASONS)}
            onChange={(reason) => change({ closedReason: reason as ClosedReason })}
          />
        )}
        {app.stage !== 'saved' && (
          <Line
            label="Applied on"
            type="date"
            value={app.appliedOn ?? ''}
            onChange={(appliedOn) => change({ appliedOn: appliedOn || undefined })}
          />
        )}
      </div>

      {closedAt !== undefined && app.stage !== 'closed' && (
        <p className="notice">
          The posting was taken down {ago(closedAt).toLowerCase()}. If you've applied, your
          application still counts.
        </p>
      )}

      {app.waiting && (
        <p className={opened ? 'notice' : 'note waiting-note'}>
          {opened
            ? `${app.company} has opened, with ${plural(opened, 'opening')} near here.`
            : `${app.company} has nothing on the list near here yet. If that changes before your reminder, it will show under Due.`}
        </p>
      )}

      <div className="actions">
        {opened > 0 && (
          <button
            type="button"
            className="btn main"
            onClick={() => go({ view: 'explore', company: app.companyId })}
          >
            See {plural(opened, 'opening')}
          </button>
        )}
        {link && (
          <a className="btn" href={link} target="_blank" rel="noreferrer noopener">
            {app.waiting ? `${app.company}'s openings page` : 'View posting'}{' '}
            <Icon name="out" size={17} />
          </a>
        )}
        {posting && (
          <button
            type="button"
            className="btn"
            onClick={() => go({ view: 'explore', role: posting.id })}
          >
            <Icon name="map" size={18} /> Show on the map
          </button>
        )}
      </div>

      <Tasks app={app} />
      <Interviews app={app} />
      {events.length > 0 && (
        <button
          type="button"
          className="link"
          onClick={() =>
            download('internship-dates.ics', writeCalendar(events), 'text/calendar;charset=utf-8')
          }
        >
          Save {events.length === 1 ? 'this date' : 'these dates'} for your calendar
        </button>
      )}
      <Contacts app={app} />

      <Part title="Details">
        <PlaceLine app={app} />
        <Line
          label="Link"
          type="url"
          value={app.link ?? ''}
          onChange={(value) => {
            const next = safeLink(value)
            change({
              link: value || undefined,
              key: next ? (jobKey(next) ?? undefined) : undefined,
            })
          }}
        />
        <Line
          label="Where you found it"
          value={app.foundOn ?? ''}
          suggest="foundOn"
          onChange={(foundOn) => change({ foundOn: foundOn || undefined })}
        />
        <Line
          label="Resume you sent"
          value={app.resume ?? ''}
          suggest="resume"
          onChange={(resume) => change({ resume: resume || undefined })}
        />
        <fieldset className="interest">
          <legend className="label">How much you want it</legend>
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n}>
              <input
                type="radio"
                name={`interest-${app.id}`}
                checked={app.excitement === n}
                onChange={() => change({ excitement: n })}
              />
              <span>{n}</span>
            </label>
          ))}
        </fieldset>
      </Part>

      <Part title="Notes">
        <textarea
          className="field"
          aria-label="Notes"
          rows={5}
          value={app.notes ?? ''}
          onChange={(event) => change({ notes: event.target.value || undefined })}
        />
      </Part>

      <Part title="History">
        <ol className="history">
          {app.history.map((step, i) => (
            <li key={i}>
              <span>{STAGES[step.stage]}</span>
              <span className="note">{step.on ? shortDate(step.on) : 'Date not recorded'}</span>
            </li>
          ))}
        </ol>
      </Part>

      <button type="button" className="btn small delete" onClick={remove}>
        <Icon name="trash" size={17} /> Delete this application
      </button>
    </aside>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="part">
      <h3>{title}</h3>
      {children}
    </section>
  )
}

interface LineProps {
  label: string
  value: string
  type?: 'text' | 'date' | 'time' | 'url'
  placeholder?: string
  className?: string
  /** Offer what's been typed in this field before. */
  suggest?: 'foundOn' | 'resume'
  onChange: (value: string) => void
}

function Line({
  label,
  value,
  type = 'text',
  placeholder,
  className,
  suggest,
  onChange,
}: LineProps) {
  const { applications } = useStore(personal)
  const known = suggest
    ? [...new Set(applications.flatMap((app) => app[suggest] || []))].filter((v) => v !== value)
    : []
  return (
    <label className={className ?? 'line'}>
      <span className={className ? 'sr' : 'label'}>{label}</span>
      <input
        className={className ? undefined : 'field'}
        type={type}
        value={value}
        placeholder={placeholder}
        list={known.length ? `known-${suggest}` : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {known.length > 0 && (
        <datalist id={`known-${suggest}`}>
          {known.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
      )}
    </label>
  )
}

function Choice(props: {
  label: string
  value: string
  options: [string, string][]
  onChange: (value: string) => void
}) {
  return (
    <label className="line">
      <span className="label">{props.label}</span>
      <select
        className="field"
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      >
        {props.options.map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
}

/** The location is looked up once typing stops, on this device, to put it on the map. */
function PlaceLine({ app }: { app: Application }) {
  const [state, setState] = useState<'idle' | 'missing'>('idle')
  return (
    <div>
      <Line
        label="Location"
        value={app.place}
        placeholder="Town, ST"
        onChange={(place) => {
          setState('idle')
          updateApplication(app.id, (a) => ({
            ...a,
            place,
            lat: undefined,
            lng: undefined,
            updatedOn: today(),
          }))
          void findTown(place).then(
            (found) => {
              if (found)
                updateApplication(app.id, (a) =>
                  a.place === place ? { ...a, lat: found.lat, lng: found.lng } : a,
                )
              else if (/, ?\w{2,}$/.test(place)) setState('missing')
            },
            () => setState('missing'),
          )
        }}
      />
      {state === 'missing' && (
        <p className="note">That isn't a US town we know, so it won't be on the map.</p>
      )}
    </div>
  )
}

type Lists = { tasks: Task; interviews: Interview; contacts: Contact }

/** Add to, change and remove from one of an application's lists. */
function listOf<K extends keyof Lists>(app: Application, key: K) {
  const set = (change: (items: Lists[K][]) => Lists[K][]) =>
    updateApplication(app.id, (a) => ({
      ...a,
      [key]: change(a[key] as Lists[K][]),
      updatedOn: today(),
    }))
  return {
    add: (item: Omit<Lists[K], 'id'>) =>
      set((items) => [...items, { id: newId(), ...item } as Lists[K]]),
    edit: (id: string, part: Partial<Lists[K]>) =>
      set((items) => items.map((item) => (item.id === id ? { ...item, ...part } : item))),
    remove: (id: string) => set((items) => items.filter((item) => item.id !== id)),
  }
}

function Tasks({ app }: { app: Application }) {
  const [label, setLabel] = useState('')
  const [due, setDue] = useState('')
  const tasks = listOf(app, 'tasks')
  return (
    <Part title="To do">
      <ul className="tasks">
        {app.tasks.map((task) => (
          <li key={task.id} className={task.done ? 'done' : undefined}>
            <input
              type="checkbox"
              checked={Boolean(task.done)}
              aria-label={`Done: ${task.label}`}
              onChange={(event) =>
                tasks.edit(task.id, { done: event.target.checked ? today() : undefined })
              }
            />
            <textarea
              className="plain-field"
              aria-label="To-do"
              rows={1}
              value={task.label}
              onChange={(event) => tasks.edit(task.id, { label: event.target.value })}
            />
            <button
              type="button"
              className="icon-btn"
              aria-label={`Delete ${task.label}`}
              onClick={() => tasks.remove(task.id)}
            >
              <Icon name="close" size={16} />
            </button>
            {task.done ? (
              <p className="note">Done {shortDate(task.done)}</p>
            ) : (
              <label className="note">
                Due{' '}
                <input
                  type="date"
                  className="plain-field"
                  aria-label={`When ${task.label} is due`}
                  value={task.due ?? ''}
                  onChange={(event) =>
                    tasks.edit(task.id, { due: event.target.value || undefined })
                  }
                />
              </label>
            )}
          </li>
        ))}
      </ul>
      <form
        className="add-task"
        onSubmit={(event) => {
          event.preventDefault()
          if (!label.trim()) return
          tasks.add({ label: label.trim(), due: due || undefined })
          setLabel('')
          setDue('')
        }}
      >
        <input
          className="field"
          aria-label="New to-do"
          placeholder="Finish the online assessment"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
        <input
          type="date"
          className="field"
          aria-label="When it's due"
          value={due}
          onChange={(event) => setDue(event.target.value)}
        />
        <button type="submit" className="btn">
          Add
        </button>
      </form>
    </Part>
  )
}

function Interviews({ app }: { app: Application }) {
  const list = listOf(app, 'interviews')
  return (
    <Part title="Interviews">
      {app.interviews.map((it) => (
        <div key={it.id} className="entry">
          <Line
            label="Date"
            type="date"
            value={it.on ?? ''}
            onChange={(on) => list.edit(it.id, { on: on || undefined })}
          />
          <Line
            label="Time"
            type="time"
            value={it.time ?? ''}
            onChange={(time) => list.edit(it.id, { time: time || undefined })}
          />
          <Line
            label="Kind"
            placeholder="Phone, video, on-site"
            value={it.format ?? ''}
            onChange={(format) => list.edit(it.id, { format })}
          />
          <Line label="With" value={it.who ?? ''} onChange={(who) => list.edit(it.id, { who })} />
          <label className="line whole">
            <span className="label">What they asked, and what's next</span>
            <textarea
              className="field"
              rows={2}
              value={it.notes ?? ''}
              onChange={(event) => list.edit(it.id, { notes: event.target.value })}
            />
          </label>
          <button type="button" className="link" onClick={() => list.remove(it.id)}>
            Remove this interview
          </button>
        </div>
      ))}
      <button type="button" className="btn small" onClick={() => list.add({})}>
        <Icon name="plus" size={16} /> Add an interview
      </button>
    </Part>
  )
}

function Contacts({ app }: { app: Application }) {
  const list = listOf(app, 'contacts')
  return (
    <Part title="People">
      {app.contacts.map((person) => (
        <div key={person.id} className="entry">
          <Line
            label="Name"
            value={person.name}
            onChange={(name) => list.edit(person.id, { name })}
          />
          <Line
            label="Their role"
            placeholder="Recruiter"
            value={person.role ?? ''}
            onChange={(role) => list.edit(person.id, { role })}
          />
          <Line
            label="Email or link"
            value={person.reach ?? ''}
            onChange={(reach) => list.edit(person.id, { reach })}
          />
          <Line
            label="Last in touch"
            type="date"
            value={person.last ?? ''}
            onChange={(last) => list.edit(person.id, { last: last || undefined })}
          />
          <button type="button" className="link" onClick={() => list.remove(person.id)}>
            Remove {person.name || 'this person'}
          </button>
        </div>
      ))}
      <button type="button" className="btn small" onClick={() => list.add({ name: '' })}>
        <Icon name="plus" size={16} /> Add a person
      </button>
    </Part>
  )
}
