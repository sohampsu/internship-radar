import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { loadClosed } from '../data/load'
import type { RadarData } from '../data/types'
import { Icon } from '../design/Icon'
import { Popover } from '../design/Popover'
import { say } from '../design/Toast'
import { daysBetween, shortDate, today } from '../lib/dates'
import { follow, go, type TrackerTab } from '../lib/route'
import { useStore } from '../lib/store'
import { readPage } from '../save/page'
import { SaveButtonSetup } from '../save/SaveButtonSetup'
import { AddApplication } from './AddApplication'
import { ApplicationPanel } from './ApplicationPanel'
import { ApplicationTable } from './ApplicationTable'
import { download, writeBackup, writeSheet } from './backup'
import { Board } from './Board'
import { upcomingEvents, writeCalendar } from './calendar'
import { Due } from './Due'
import { ImportSheet } from './ImportSheet'
import { personal } from './model'
import { Stats } from './Stats'
import { TrackerMap } from './TrackerMap'
import './tracker.css'

const TABS: Record<TrackerTab, string> = {
  due: 'Due',
  board: 'Board',
  table: 'Table',
  map: 'Map',
  stats: 'Stats',
}
/** How long changes can go without a copy before the tracker says so. */
const COPY_EVERY_DAYS = 7

interface Props {
  data: RadarData
  tab: TrackerTab
  application?: string
  /** What the save button found on a page, still as it came. */
  save?: string
}

export default function Tracker({ data, tab, application, save }: Props) {
  const saved = useStore(personal)
  const [dialog, setDialog] = useState<'add' | 'import' | 'button' | null>(null)
  const page = useMemo(() => (save ? readPage(save) : null), [save])
  const [closed, setClosed] = useState<Map<string, number>>(new Map())
  useEffect(() => void loadClosed().then(setClosed), [])

  const { applications } = saved
  const shown = applications.find((app) => app.id === application)
  const open = useCallback((id: string) => go({ view: 'tracker', tab, application: id }), [tab])
  const views: Record<TrackerTab, () => ReactNode> = {
    due: () => <Due saved={saved} data={data} onOpen={open} />,
    board: () => <Board applications={applications} selected={application} onOpen={open} />,
    table: () => (
      <ApplicationTable applications={applications} selected={application} onOpen={open} />
    ),
    map: () => <TrackerMap applications={applications} selected={shown} onOpen={open} />,
    stats: () => <Stats applications={applications} data={data} />,
  }

  return (
    <div className="tracker">
      <div className="tracker-bar">
        <nav className="tabs" aria-label="Tracker views">
          {(Object.keys(TABS) as TrackerTab[]).map((t) => (
            <a
              key={t}
              {...follow({ view: 'tracker', tab: t })}
              aria-current={t === tab ? 'page' : undefined}
            >
              {TABS[t]}
            </a>
          ))}
        </nav>
        <div className="tracker-tools">
          <Popover className="btn" align="right" label="Import and export">
            {(close) => <Copies onImport={() => (close(), setDialog('import'))} />}
          </Popover>
          <button type="button" className="btn main" onClick={() => setDialog('add')}>
            <Icon name="plus" size={18} />
            <span>
              Add <span className="wide-only">application</span>
            </span>
          </button>
        </div>
      </div>

      <div className={`tracker-body${shown ? ' with-panel' : ''}`}>
        <div className={`tracker-view ${applications.length ? tab : 'welcome'}`}>
          {applications.length ? (
            <>
              <CopyReminder />
              {views[tab]()}
            </>
          ) : (
            <Welcome
              onImport={() => setDialog('import')}
              onAdd={() => setDialog('add')}
              onSaveButton={() => setDialog('button')}
            />
          )}
        </div>
        {shown && (
          <ApplicationPanel
            key={shown.id}
            app={shown}
            data={data}
            closedAt={shown.key && !data.byKey.has(shown.key) ? closed.get(shown.key) : undefined}
            onClose={() => go({ view: 'tracker', tab })}
          />
        )}
      </div>

      {page && (
        <Dialog
          key={save}
          label="Save this job"
          onClose={() => go({ view: 'tracker', tab }, { replace: true })}
        >
          <AddApplication
            data={data}
            page={page}
            onDone={(id) => go({ view: 'tracker', tab, application: id }, { replace: true })}
          />
        </Dialog>
      )}
      {dialog === 'add' && (
        <Dialog label="Add an application" onClose={() => setDialog(null)}>
          <AddApplication
            data={data}
            onDone={(id) => {
              setDialog(null)
              open(id)
            }}
          />
          <p className="note dialog-end">
            To save jobs from other sites as you find them,{' '}
            <button type="button" className="link" onClick={() => setDialog('button')}>
              add a save button to your browser
            </button>
            .
          </p>
        </Dialog>
      )}
      {dialog === 'button' && (
        <Dialog label="Save jobs from any site" onClose={() => setDialog(null)}>
          <SaveButtonSetup />
        </Dialog>
      )}
      {dialog === 'import' && (
        <Dialog label="Bring in a spreadsheet" wide onClose={() => setDialog(null)}>
          <ImportSheet data={data} onDone={() => setDialog(null)} />
        </Dialog>
      )}
    </div>
  )
}

interface WelcomeProps {
  onImport: () => void
  onAdd: () => void
  onSaveButton: () => void
}

function Welcome({ onImport, onAdd, onSaveButton }: WelcomeProps) {
  return (
    <div className="start">
      <h1>Keep track of where you've applied</h1>
      <p>
        Bring in the spreadsheet you already use, or add applications one at a time. Openings you've
        applied to are then marked on the map, and anything still to finish shows up by date.
      </p>
      <div className="actions">
        <button type="button" className="btn main" onClick={onImport}>
          Bring in a spreadsheet
        </button>
        <button type="button" className="btn" onClick={onAdd}>
          Add one application
        </button>
      </div>
      <p>
        You can also{' '}
        <button type="button" className="link" onClick={onSaveButton}>
          add a save button to your browser
        </button>{' '}
        and save jobs from other sites as you find them.
      </p>
      <p className="note">
        Your applications are saved in this browser and nowhere else. Nobody else can see them.
      </p>
    </div>
  )
}

function saveCopy(): void {
  const p = personal.get()
  download(`internship-radar-${today()}.json`, writeBackup(p), 'application/json')
  personal.set((now) => ({ ...now, lastBackup: today() }))
  say('Copy saved to your downloads')
}

function Copies({ onImport }: { onImport: () => void }) {
  const p = useStore(personal)
  const events = upcomingEvents(p, today())
  return (
    <div className="copies">
      <button type="button" className="option" onClick={onImport}>
        Bring in a spreadsheet or copy
      </button>
      <button type="button" className="option" onClick={saveCopy}>
        Save a full copy
      </button>
      <button
        type="button"
        className="option"
        disabled={!p.applications.length}
        onClick={() =>
          download(`applications-${today()}.csv`, writeSheet(p.applications), 'text/csv')
        }
      >
        Save as a spreadsheet
      </button>
      <button
        type="button"
        className="option"
        disabled={!events.length}
        onClick={() =>
          download('internship-dates.ics', writeCalendar(events), 'text/calendar;charset=utf-8')
        }
      >
        Save dates for your calendar
        <small>{events.length || 'None yet'}</small>
      </button>
      <p className="note">
        Everything here is saved only in this browser.{' '}
        {p.lastBackup
          ? `Your last full copy was ${shortDate(p.lastBackup)}.`
          : 'Clearing its data would erase it, so save a copy now and then.'}
      </p>
    </div>
  )
}

function CopyReminder() {
  const { applications, lastBackup } = useStore(personal)
  const since =
    lastBackup ?? applications.reduce((d, a) => (a.addedOn < d ? a.addedOn : d), today())
  const changed = applications.some((app) => !lastBackup || app.updatedOn > lastBackup)
  if (!changed || daysBetween(since, today()) <= COPY_EVERY_DAYS) return null
  return (
    <p className="reminder">
      {lastBackup
        ? `You've made changes since your last copy on ${shortDate(lastBackup)}.`
        : 'Your applications are only in this browser.'}{' '}
      <button type="button" className="link" onClick={saveCopy}>
        Save a full copy
      </button>
    </p>
  )
}

/** A window over the page. Escape, the close button or a press outside shuts it. */
function Dialog({
  label,
  wide,
  onClose,
  children,
}: {
  label: string
  wide?: boolean
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    dialog?.querySelector<HTMLElement>('[data-focus]')?.focus()
    return () => dialog?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : undefined}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onPointerDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="dialog-body">
        <header>
          <h2>{label}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
