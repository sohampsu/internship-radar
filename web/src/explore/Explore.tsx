import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import type { Posting, RadarData } from '../data/types'
import { Icon } from '../design/Icon'
import { Popover } from '../design/Popover'
import { today } from '../lib/dates'
import { milesBetween } from '../lib/geo'
import { nextUseful, run, SORTS, type Hit, type Sort } from '../lib/filters'
import { plural, ROLES } from '../lib/labels'
import { go } from '../lib/route'
import { useStore } from '../lib/store'
import { useTheme } from '../lib/theme'
import { newSinceLastVisit } from '../lib/visits'
import { resultDots, type Dot, type Mark } from '../map/features'
import {
  addApplications,
  findApplication,
  mineFrom,
  moveTo,
  newApplication,
  personal,
  removeApplication,
  toggle,
  updateApplication,
} from '../tracker/model'
import { CompanyPanel } from './CompanyPanel'
import './explore.css'
import { PostingPanel } from './PostingPanel'
import { Results, type Nearby } from './Results'
import type { RowState } from './Row'
import { SavedSearches } from './SavedSearches'
import { Filters, Sentence, TextSearch } from './SearchBar'
import { change, useSearch } from './state'
import { say } from '../design/Toast'

const RadarMap = lazy(() => import('../map/RadarMap'))

interface Props {
  data: RadarData
  role?: string
  company?: string
}

export function Explore({ data, role, company }: Props) {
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

  const { inside, outside } = useMemo(
    () => resultDots(results, search.start, marks, { miles: search.miles, box: search.box }),
    [results, search.start, search.miles, search.box, marks],
  )

  // Choosing a town on the map narrows the list to it, until the search changes.
  useEffect(() => setTown(null), [search])
  const listed = useMemo(
    () => (town ? shown.inside.filter((hit) => town.ids.includes(hit.posting.id)) : shown.inside),
    [shown, town],
  )

  const posting = role ? data.byId.get(role) : undefined
  const companyShown = company ? data.companies.get(company) : undefined
  const pointOf = useCallback(
    (id: string | null | undefined) => {
      if (!id) return null
      const hit = [...results.inside, ...results.outside].find((h) => h.posting.id === id)
      return hit?.nearest ?? null
    },
    [results],
  )
  const hoveredPoint = useMemo(() => pointOf(hovered), [pointOf, hovered])
  const selectedPoint = useMemo(() => pointOf(role), [pointOf, role])
  const detail = Boolean(posting || companyShown)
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

  const open = useCallback((id: string) => go({ view: 'explore', role: id }), [])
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

  const next = nextUseful(shown, search.miles)
  const roleWords = search.roles.length === 1 ? `${ROLES[search.roles[0]!].toLowerCase()} ` : ''
  const empty = (
    <div className="empty">
      <p>
        {search.miles === null || search.box
          ? `No ${roleWords}openings match.`
          : `No ${roleWords}openings within ${search.miles} miles.`}{' '}
        {next && `${next.count} within ${next.miles}.`}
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
              onMiles={(miles) => change({ miles })}
              onDot={(dot) => {
                if (dot.ids.length === 1) open(dot.ids[0]!)
                else {
                  go({ view: 'explore' })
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
            <Filters search={search} hasApplied={mine.applied.size > 0} />
          </div>
          <div className="list-head">
            <p aria-live="polite">
              <b>{plural(listed.length, 'opening')}</b>
              {town && ` in ${town.label} `}
              {town && (
                <button type="button" className="link" onClick={() => setTown(null)}>
                  Show all {shown.inside.length}
                </button>
              )}
            </p>
            <SavedSearches data={data} mine={mine} />
            <Popover
              className="blank sort"
              align="right"
              label={SORTS[search.sort].name}
              name={`Sort: ${SORTS[search.sort].name}`}
            >
              {(close) => (
                <div role="radiogroup" aria-label="Sort by">
                  {(Object.keys(SORTS) as Sort[]).map((sort) => (
                    <label key={sort} className="option">
                      <input
                        type="radio"
                        name="sort"
                        checked={search.sort === sort}
                        onChange={() => change({ sort })}
                        onClick={close}
                      />
                      {SORTS[sort].name}
                    </label>
                  ))}
                </div>
              )}
            </Popover>
            <TextSearch search={search} />
          </div>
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
          {shown.hidden > 0 && <HiddenNote count={shown.hidden} />}
        </div>
      </div>

      {posting && (
        <PostingPanel
          posting={posting}
          start={search.start}
          application={findApplication(mineRaw.applications, posting)}
          following={mine.following.has(posting.company.id)}
          onBack={() => go({ view: 'explore' })}
          onSave={toggleSaved}
          onApplied={markApplied}
          onOpenApplication={(application) => go({ view: 'tracker', tab: 'due', application })}
          onHidePosting={hidePosting}
          onCompany={(id) => go({ view: 'explore', company: id })}
          onFollow={(id) => follow(id, posting.company.name)}
        />
      )}
      {role && !posting && (
        <div className="panel">
          <button type="button" className="back" onClick={() => go({ view: 'explore' })}>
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
          onBack={() => go({ view: 'explore' })}
          onOpen={open}
          onFollow={(id) => follow(id, companyShown.name)}
          onHide={(id) => hideCompany(id, companyShown.name)}
        />
      )}
    </div>
  )
}

const NONE: Nearby[] = []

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

function fromPosting(posting: Posting) {
  return newApplication({
    company: posting.company.name,
    companyId: posting.company.id,
    title: posting.title,
    place: posting.places[0]?.label ?? '',
    lat: posting.places[0]?.lat,
    lng: posting.places[0]?.lng,
    link: posting.links[0],
    foundOn: 'Internship Radar',
  })
}

function toggleSaved(posting: Posting): void {
  const app = findApplication(personal.get().applications, posting)
  if (!app) {
    addApplications([fromPosting(posting)])
    say('Saved to your tracker')
  } else if (app.stage === 'saved') {
    removeApplication(app.id)
    say('Removed from your tracker', () => addApplications([app]))
  } else {
    go({ view: 'tracker', tab: 'due', application: app.id })
  }
}

function markApplied(posting: Posting): void {
  const existing = findApplication(personal.get().applications, posting)
  if (existing) updateApplication(existing.id, (app) => moveTo(app, 'applied'))
  else addApplications([moveTo(fromPosting(posting), 'applied', undefined, today())])
  say('Added to your tracker as applied today')
}

function hidePosting(posting: Posting): void {
  personal.set((p) => ({
    ...p,
    hidden: { ...p.hidden, postings: [...p.hidden.postings, posting.id] },
  }))
  go({ view: 'explore' })
  say(`Hid ${posting.title}`, () =>
    personal.set((p) => ({
      ...p,
      hidden: { ...p.hidden, postings: p.hidden.postings.filter((id) => id !== posting.id) },
    })),
  )
}

function hideCompany(id: string, name: string): void {
  const wasHidden = personal.get().hidden.companies.includes(id)
  personal.set((p) => ({
    ...p,
    hidden: { ...p.hidden, companies: toggle(p.hidden.companies, id) },
  }))
  say(wasHidden ? `Showing ${name} again` : `Hid ${name}`)
}

function follow(id: string, name: string): void {
  const was = personal.get().following.includes(id)
  personal.set((p) => ({ ...p, following: toggle(p.following, id) }))
  say(was ? `Stopped following ${name}` : `Following ${name}`)
}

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
