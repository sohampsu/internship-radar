import type { Search } from '../lib/filters'
import { fromQuery, toQuery } from '../lib/searchUrl'
import { createStore, useStore } from '../lib/store'

const LAST = 'internship-radar-search'

function first(): Search {
  if (location.search.length > 1) return fromQuery(location.search)
  try {
    return fromQuery(localStorage.getItem(LAST) ?? '')
  } catch {
    return fromQuery('')
  }
}

/** The current search. It lives in the address, so a link or a bookmark brings it back. */
export const search = createStore<Search>(first())

search.subscribe(() => {
  const query = toQuery(search.get())
  try {
    localStorage.setItem(LAST, query)
    history.replaceState(
      null,
      '',
      `${location.pathname}${query ? `?${query}` : ''}${location.hash}`,
    )
  } catch {
    // Not being able to save an address never stops a search.
  }
})

export const useSearch = () => useStore(search)
export const change = (part: Partial<Search>) => search.set((s) => ({ ...s, ...part }))
