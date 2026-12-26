import { useMemo } from 'react'
import type { RadarData } from '../data/types'
import { Icon } from '../design/Icon'
import { Popover } from '../design/Popover'
import { say } from '../design/Toast'
import { run, type Mine, type Search } from '../lib/filters'
import { MODES, ROLES, SIZES } from '../lib/labels'
import { fromQuery, toQuery } from '../lib/searchUrl'
import { useStore } from '../lib/store'
import { newId, personal, type SavedSearch } from '../tracker/model'
import { search as current, useSearch } from './state'

/** "Software, startup, within 30 miles of Glen Mills, PA" */
export function describe(search: Search): string {
  const parts = [
    ...search.roles.map((r) => ROLES[r]),
    ...search.sizes.map((s) => SIZES[s].name.toLowerCase()),
    ...search.modes.map((m) => MODES[m].toLowerCase()),
    ...(search.statedOnly ? ['says Summer 2027'] : []),
    ...(search.text ? [`“${search.text}”`] : []),
  ]
  const where = search.box
    ? 'on part of the map'
    : search.miles === null
      ? 'at any distance'
      : `within ${search.miles} miles of ${search.start.label}`
  const text = parts.length ? `${parts.join(', ')} ${where}` : `Openings ${where}`
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const idsFor = (data: RadarData, query: string, mine: Mine) => {
  const { inside, remote } = run(data.postings, fromQuery(query), mine)
  return [...new Set([...inside, ...remote].map((hit) => hit.posting.id))]
}

export function SavedSearches({ data, mine }: { data: RadarData; mine: Mine }) {
  const { searches } = useStore(personal)
  const search = useSearch()
  const query = toQuery(search)
  const already = searches.some((s) => s.query === query)

  const news = useMemo(
    () =>
      new Map(
        searches.map((s) => {
          const seen = new Set(s.seen)
          return [s.id, idsFor(data, s.query, mine).filter((id) => !seen.has(id)).length]
        }),
      ),
    [searches, data, mine],
  )
  const total = [...news.values()].reduce((sum, n) => sum + n, 0)

  const saveIt = () => {
    const saved: SavedSearch = {
      id: newId(),
      name: describe(search),
      query,
      seen: idsFor(data, query, mine),
    }
    personal.set((p) => ({ ...p, searches: [saved, ...p.searches] }))
    say('Search saved. New openings will be counted here.')
  }

  const openIt = (saved: SavedSearch) => {
    const count = news.get(saved.id) ?? 0
    // New openings come first the moment they're looked at, and then count as seen.
    current.set(() => ({ ...fromQuery(saved.query), ...(count ? { sort: 'new' as const } : {}) }))
    personal.set((p) => ({
      ...p,
      searches: p.searches.map((s) =>
        s.id === saved.id
          ? { ...s, seen: [...new Set([...s.seen, ...idsFor(data, s.query, mine)])] }
          : s,
      ),
    }))
  }

  return (
    <Popover
      className="blank"
      align="right"
      label={<>Searches{total > 0 && <span className="count">{total}</span>}</>}
      name={`Saved searches${total ? `, ${total} new openings` : ''}`}
    >
      {(close) => (
        <div className="saved-searches">
          {searches.map((saved) => (
            <div key={saved.id} className="saved">
              <button
                type="button"
                className="option"
                onClick={() => {
                  openIt(saved)
                  close()
                }}
              >
                <span>{saved.name}</span>
                {(news.get(saved.id) ?? 0) > 0 && (
                  <span className="count">{news.get(saved.id)} new</span>
                )}
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Delete saved search: ${saved.name}`}
                onClick={() => {
                  personal.set((p) => ({
                    ...p,
                    searches: p.searches.filter((s) => s.id !== saved.id),
                  }))
                  say('Search deleted', () =>
                    personal.set((p) => ({ ...p, searches: [saved, ...p.searches] })),
                  )
                }}
              >
                <Icon name="trash" size={17} />
              </button>
            </div>
          ))}
          {searches.length === 0 && (
            <p className="note">
              Save a search to see how many new openings it has each time you come back.
            </p>
          )}
          <button type="button" className="btn small" disabled={already} onClick={saveIt}>
            {already ? 'This search is saved' : 'Save this search'}
          </button>
        </div>
      )}
    </Popover>
  )
}
