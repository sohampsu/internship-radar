import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import type { RadarData } from '../data/types'
import { Icon } from '../design/Icon'
import { Popover } from '../design/Popover'
import { milesBetween } from '../lib/geo'
import { nextUseful, run, SORTS, type Hit, type Sort } from '../lib/filters'
import { plural, ROLES } from '../lib/labels'
import { follow, go, type Route } from '../lib/route'
import { useStore } from '../lib/store'
import { useTheme } from '../lib/theme'
import { newSinceLastVisit } from '../lib/visits'
import { resultDots, type Dot, type Mark } from '../map/features'
import type { Legend } from '../map/RadarMap'
import { findApplication, mineFrom, personal } from '../tracker/model'
import { reminderFor } from '../tracker/reminders'
import {
  followCompany,
  hideCompany,
  hidePosting,
  markApplied,
  toggleReminder,
  toggleSaved,
} from './actions'
import { CompanyPanel } from './CompanyPanel'
import { ExpectedList, type ExpectedState } from './ExpectedList'
import { ExpectedPanel } from './ExpectedPanel'
import './explore.css'
import { PostingPanel } from './PostingPanel'
import { Results, type Nearby } from './Results'
import type { RowState } from './Row'
import { SavedSearches } from './SavedSearches'
import { Filters, Sentence, TextSearch } from './SearchBar'
import { change, useSearch } from './state'
import { useExpected } from './useExpected'

const RadarMap = lazy(() => import('../map/RadarMap'))

const OPEN_KEY: Legend = [
  ['open', "Openings you haven't applied to"],
  ['applied', "You've applied to everyone here"],
  ['saved', 'You saved something here'],
  ['far', 'Outside your range'],
]
const EXPECTED_KEY: Legend = [
  ['expected', 'Listed here last season, not yet this season'],
  ['reminder', 'You set a reminder'],
  ['far', 'Outside your range'],
]

interface Props {
  data: RadarData
  route: Extract<Route, { view: 'explore' }>
}

export function Explore({ data, route }: Props) {
  const { role, company, employer } = route
  /** Which list is showing: what's open, or who hasn't opened yet. */
  const waiting = Boolean(route.expected)
  const search = useSearch()
  const mineRaw = useStore(personal)
  const theme = useTheme()
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const [town, setTown] = useState<Dot | null>(null)
  const [mapFailed, setMapFailed] = useState(false)
  const narrow = useNarrow()

  const fresh = useMemo(() => newSinceLastVisit(data.postings), [data])
  const mine = useMemo(() => mineFrom(mineRaw, data), [mineRaw, data])
  const results = useMemo(() => run(data.postings, search, mine), [data, search, mine])
  // Dragging the ring updates the list a moment after the ring, so the ring never stutters.
  const shown = useDeferredValue(results)

  const savedIds = useMemo(
    () =>
      new Set(
        mineRaw.applications
          .filter((app) => app.stage === 'saved' && app.key)
          .flatMap((app) => data.byKey.get(app.key!)?.id ?? []),
      ),
    [mineRaw, data],
  )

  const marks = useMemo(() => {
    const marks = new Map<string, Mark>()
    for (const { posting } of results.inside) {
      if (savedIds.has(posting.id)) marks.set(posting.id, 'saved')
      else if (mine.applied.has(posting.id) || mine.appliedCompanies.has(posting.company.id))
        marks.set(posting.id, 'applied')
    }
    return marks
  }, [results, savedIds, mine])

  const openDots = useMemo(
    () => resultDots(results, search.start, marks, { miles: search.miles, box: search.box }),
    [results, search.start, search.miles, search.box, marks],
  )
  const expected = useExpected(search, mine, mineRaw, waiting)
  const { inside, outside } = (waiting ? expected.dots : openDots) ?? NO_DOTS

  // Choosing a town on the map narrows the list to it, until the search changes.
  useEffect(() => setTown(null), [search, waiting])
  const inTown = useCallback((id: string) => !town || town.ids.includes(id), [town])
  const listed = useMemo(
    () => (waiting ? shown.inside : shown.inside.filter((hit) => inTown(hit.posting.id))),
    [shown, waiting, inTown],
  )
  const expectedHere = expected.lists?.inside
  const expectedListed = useMemo(
    () => expectedHere?.filter((e) => !waiting || inTown(e.employer.company.id)) ?? [],
    [expectedHere, waiting, inTown],
  )

  const posting = role ? data.byId.get(role) : undefined
  const companyShown = company ? data.companies.get(company) : undefined
  const awaited = employer ? expected.find(employer) : undefined
  const pointOf = useCallback(
    (id: string | null | undefined) => {
      if (!id) return null
      if (waiting) return expected.find(id)?.towns[0] ?? null
      const hit = [...results.inside, ...results.outside].find((h) => h.posting.id === id)
      return hit?.nearest ?? null
    },
    [results, waiting, expected.lists],
  )
  const hoveredPoint = useMemo(() => pointOf(hovered), [pointOf, hovered])
  const selectedPoint = useMemo(() => pointOf(role ?? employer), [pointOf, role, employer])
  const detail = Boolean(posting || companyShown || employer)
  const padding = useMemo(() => {
    if (!narrow) return { top: 56, right: 72, bottom: 56, left: 56 }
    // On a phone the list covers the lower edge, and an open posting most of the map.
    const covered = detail ? (window.innerHeight - 54) * PANEL_SHARE : 184
    return { top: 28, right: 34, bottom: covered + 30, left: 34 }
  }, [narrow, detail])

  const stateOf = useCallback(
    ({ posting }: Hit): RowState => ({
      isNew: fresh.has(posting.id),
      applied: mine.applied.has(posting.id),
      appliedBefore: mine.appliedCompanies.has(posting.company.id),
      saved: savedIds.has(posting.id),
      following: mine.following.has(posting.company.id),
    }),
    [fresh, mine, savedIds],
  )

  const expectedStateOf = useCallback(
    (id: string): ExpectedState => ({
      reminded: expected.reminded.has(id),
      following: mine.following.has(id),
      applied: expected.applied.has(id),
    }),
    [expected.reminded, expected.applied, mine],
  )

  const open = useCallback(
    (id: string) =>
      go(
        waiting ? { view: 'explore', expected: true, employer: id } : { view: 'explore', role: id },
      ),
    [waiting],
  )
  const back = () => go(waiting ? { view: 'explore', expected: true } : { view: 'explore' })
  const save = useCallback(
    (id: string) => {
      const posting = data.byId.get(id)
      if (posting) toggleSaved(posting)
    },
    [data],
  )

  const local = useMemo(
    () =>
      data.local
        .map((employer) => ({ ...employer, miles: milesBetween(search.start, employer) }))
        .filter(
          ({ name, miles }) =>
            (search.miles === null || miles <= search.miles) &&
            name.toLowerCase().includes(search.text.toLowerCase()),
        )
        .sort((a, b) => a.miles - b.miles),
    [data, search.start, search.miles, search.text],
  )

  const roleWords = search.roles.length === 1 ? `${ROLES[search.roles[0]!].toLowerCase()} ` : ''
  const within = search.miles === null || search.box ? '' : ` within ${search.miles} miles`
  const empty = (
    <Empty
      message={
        waiting
          ? `No employers from last season are still to open${within}.`
          : within
            ? `No ${roleWords}openings${within}.`
            : `No ${roleWords}openings match.`
      }
      next={nextUseful(
        waiting ? (expected.lists?.outside ?? []) : shown.outside,
        search.box ? null : search.miles,
      )}
    />
  )
  const total = waiting ? (expectedHere?.length ?? 0) : shown.inside.length

  return (
    <div className={`explore${mapFailed ? ' no-map' : ''}`}>
      {!mapFailed && (
        <div className="map-area">
          <Suspense fallback={<div className="map-wait" />}>
            <RadarMap
              theme={theme}
              start={search.start}
              miles={search.miles}
              box={search.box}
              inside={inside}
              outside={outside}
              hovered={hoveredPoint}
              selected={selectedPoint}
              padding={padding}
              noun={waiting ? 'employer' : 'opening'}
              legend={waiting ? EXPECTED_KEY : OPEN_KEY}
              bySize
              onMiles={(miles) => change({ miles })}
              onDot={(dot) => {
                if (dot.ids.length === 1) open(dot.ids[0]!)
                else {
                  back()
                  setTown(dot)
                  sheet?.scrollTo({ top: narrow ? sheetHalf() : 0, behavior: 'smooth' })
                }
              }}
              onDotHover={() => {}}
              onMoved={() => {}}
              onListView={(box) => change({ box })}
              onFailed={() => setMapFailed(true)}
            />
          </Suspense>
        </div>
      )}

      <div className="sheet" ref={setSheet}>
        <div className="sheet-gap" aria-hidden="true">
          <i />
        </div>
        <div
          className="sheet-body"
          onFocusCapture={(event) => {
            // On a phone, typing pulls the list up, so matches show above the keyboard.
            if (!narrow || !(event.target instanceof HTMLInputElement)) return
            if (event.target.type !== 'text' && event.target.type !== 'search') return
            sheet?.scrollTo({ top: event.currentTarget.offsetTop, behavior: 'smooth' })
          }}
        >
          <div className="search">
            <Sentence search={search} />
            <Filters search={search} hasApplied={mine.applied.size > 0} waiting={waiting} />
          </div>
          <div className="list-head">
            <nav className="tabs" aria-label="Lists">
              <a {...follow({ view: 'explore' })} aria-current={waiting ? undefined : 'page'}>
                {plural(listed.length, 'opening')}
              </a>
              {(waiting || !expected.failed) && (
                <a
                  {...follow({ view: 'explore', expected: true })}
                  aria-current={waiting ? 'page' : undefined}
                >
                  {expected.lists
                    ? `${expectedListed.length.toLocaleString('en-US')} not open yet`
                    : 'Not open yet'}
                </a>
              )}
            </nav>
            <TextSearch search={search} />
            {!waiting && <SavedSearches data={data} mine={mine} />}
            {!waiting && <SortBy value={search.sort} />}
            {town && (
              <p className="town-shown">
                In {town.label}.{' '}
                <button type="button" className="link" onClick={() => setTown(null)}>
                  Show all {total.toLocaleString('en-US')}
                </button>
              </p>
            )}
            <p className="sr" role="status">
              {plural(
                waiting ? expectedListed.length : listed.length,
                waiting ? 'employer' : 'opening',
              )}{' '}
              listed
            </p>
          </div>
          {!waiting ? (
            <Results
              scroller={sheet}
              inside={listed}
              remote={town ? [] : shown.remote}
              unclear={town ? [] : shown.unclear}
              local={town || search.box ? NONE : local}
              empty={empty}
              selected={role ?? null}
              stateOf={stateOf}
              onOpen={open}
              onSave={save}
              onHover={setHovered}
            />
          ) : expected.lists ? (
            <ExpectedList
              scroller={sheet}
              list={expectedListed}
              returned={expected.returned}
              empty={empty}
              selected={employer ?? null}
              stateOf={expectedStateOf}
              onOpen={open}
              onRemind={toggleReminder}
              onHover={setHovered}
            />
          ) : expected.failed ? (
            <div className="empty">
              <p>Last season's employers didn't load.</p>
              <button type="button" className="btn main" onClick={expected.load}>
                Try again
              </button>
            </div>
          ) : (
            <p className="empty" role="status">
              Loading last season's employers
            </p>
          )}
          {!waiting && shown.hidden > 0 && <HiddenNote count={shown.hidden} />}
        </div>
      </div>

      {posting && (
        <PostingPanel
          posting={posting}
          start={search.start}
          application={findApplication(mineRaw.applications, posting)}
          following={mine.following.has(posting.company.id)}
          onBack={back}
          onSave={toggleSaved}
          onApplied={markApplied}
          onOpenApplication={(application) => go({ view: 'tracker', tab: 'due', application })}
          onHidePosting={hidePosting}
          onCompany={(id) => go({ view: 'explore', company: id })}
          onFollow={(id) => followCompany(id, posting.company.name)}
        />
      )}
      {role && !posting && (
        <div className="panel">
          <button type="button" className="back" onClick={back}>
            <Icon name="back" size={18} /> All openings
          </button>
          <h2>This opening has closed</h2>
          <p>The employer took it down, or it was merged with another one.</p>
        </div>
      )}
      {companyShown && (
        <CompanyPanel
          company={companyShown}
          postings={data.postings.filter((p) => p.company.id === companyShown.id)}
          start={search.start}
          following={mine.following.has(companyShown.id)}
          hidden={mine.hiddenCompanies.has(companyShown.id)}
          onBack={back}
          onOpen={open}
          onFollow={(id) => followCompany(id, companyShown.name)}
          onHide={(id) => hideCompany(id, companyShown.name)}
        />
      )}
      {employer && awaited && (
        <ExpectedPanel
          key={employer}
          expected={awaited}
          start={search.start}
          elsewhere={data.postings.filter((p) => p.company.id === employer).length}
          reminder={reminderFor(mineRaw.applications, employer)}
          application={expected.applied.get(employer)}
          following={mine.following.has(employer)}
          onBack={back}
          onRemind={toggleReminder}
          onOpenApplication={(application) => go({ view: 'tracker', tab: 'due', application })}
          onCompany={(id) => go({ view: 'explore', company: id })}
          onFollow={(id) => followCompany(id, awaited.employer.company.name)}
          onHide={(id) => {
            hideCompany(id, awaited.employer.company.name)
            back()
          }}
        />
      )}
      {employer && expected.lists && !awaited && (
        <div className="panel">
          <button type="button" className="back" onClick={back}>
            <Icon name="back" size={18} /> Not open yet
          </button>
          <h2>{data.companies.get(employer)?.name ?? 'This employer'} is off this list</h2>
          <p>It has opened near every town it listed in last season.</p>
          {data.companies.has(employer) && (
            <p className="actions">
              <a className="btn main" {...follow({ view: 'explore', company: employer })}>
                See its openings
              </a>
            </p>
          )}
        </div>
      )}
    </div>
  )
}

const NONE: Nearby[] = []
const NO_DOTS: { inside: Dot[]; outside: Dot[] } = { inside: [], outside: [] }

function useNarrow(): boolean {
  const query = '(max-width: 859px)'
  const [narrow, setNarrow] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const media = matchMedia(query)
    const update = () => setNarrow(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return narrow
}

/** How much of a phone's screen an open posting covers. The stylesheet has the same number. */
const PANEL_SHARE = 0.72

const sheetHalf = () => Math.round(window.innerHeight * 0.38)

interface EmptyProps {
  message: string
  /** The next distance that would show something. */
  next: { miles: number; count: number } | null
}

const Empty = ({ message, next }: EmptyProps) => (
  <div className="empty">
    <p>
      {message} {next && `${next.count} within ${next.miles}.`}
    </p>
    {next ? (
      <button type="button" className="btn main" onClick={() => change({ miles: next.miles })}>
        Widen to {next.miles} miles
      </button>
    ) : (
      <p className="note">Try clearing a filter or two.</p>
    )}
  </div>
)

const SortBy = ({ value }: { value: Sort }) => (
  <Popover
    className="blank sort"
    align="right"
    label={SORTS[value].name}
    name={`Sort: ${SORTS[value].name}`}
  >
    {(close) => (
      <div role="radiogroup" aria-label="Sort by">
        {(Object.keys(SORTS) as Sort[]).map((sort) => (
          <label key={sort} className="option">
            <input
              type="radio"
              name="sort"
              checked={value === sort}
              onChange={() => change({ sort })}
              onClick={close}
            />
            {SORTS[sort].name}
          </label>
        ))}
      </div>
    )}
  </Popover>
)

function HiddenNote({ count }: { count: number }) {
  const { hidden } = useStore(personal)
  return (
    <div className="hidden-note">
      <Popover
        className="link"
        label={`${plural(count, 'opening')} hidden`}
        name={`${plural(count, 'opening')} hidden. Change`}
      >
        <div className="hidden-list">
          <p className="note">
            {plural(hidden.postings.length, 'role')},{' '}
            {plural(hidden.companies.length, 'company', 'companies')} and{' '}
            {plural(hidden.words.length, 'word')} hidden.
          </p>
          <label className="label" htmlFor="hide-word">
            Hide titles containing
          </label>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              const input = event.currentTarget.elements.namedItem('word') as HTMLInputElement
              const word = input.value.trim()
              if (!word) return
              personal.set((p) => ({
                ...p,
                hidden: { ...p.hidden, words: [...new Set([...p.hidden.words, word])] },
              }))
              input.value = ''
            }}
          >
            <input id="hide-word" name="word" className="field" placeholder="For example, sales" />
          </form>
          <button
            type="button"
            className="btn small"
            onClick={() =>
              personal.set((p) => ({ ...p, hidden: { postings: [], companies: [], words: [] } }))
            }
          >
            Show everything again
          </button>
        </div>
      </Popover>
    </div>
  )
}
