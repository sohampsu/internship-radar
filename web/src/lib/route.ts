import { createStore, useStore } from './store'

export type TrackerTab = 'due' | 'board' | 'table' | 'map' | 'stats'
const TABS: TrackerTab[] = ['due', 'board', 'table', 'map', 'stats']

export type Route =
  | { view: 'explore'; role?: string; company?: string }
  | { view: 'tracker'; tab: TrackerTab; application?: string }

/** Read the part of the address after the "#". Unknown values open the map. */
export function parseHash(hash: string): Route {
  const name = hash.replace(/^#/, '')
  if (name.startsWith('role-')) return { view: 'explore', role: name.slice(5) }
  if (name.startsWith('company-')) return { view: 'explore', company: name.slice(8) }
  const [page, application] = name.split('/')
  const tab = page === 'tracker' ? 'due' : TABS.find((t) => page === `tracker-${t}`)
  if (!tab) return { view: 'explore' }
  return application ? { view: 'tracker', tab, application } : { view: 'tracker', tab }
}

export function toHash(route: Route): string {
  if (route.view === 'tracker') {
    const page = route.tab === 'due' ? '#tracker' : `#tracker-${route.tab}`
    return route.application ? `${page}/${route.application}` : page
  }
  if (route.role) return `#role-${route.role}`
  return route.company ? `#company-${route.company}` : '#explore'
}

const route = createStore<Route>(parseHash(typeof location === 'undefined' ? '' : location.hash))

if (typeof window !== 'undefined') {
  const sync = () => route.set(() => parseHash(location.hash))
  window.addEventListener('popstate', sync)
  window.addEventListener('hashchange', sync)
}

/** Go somewhere, so that the browser's Back button returns. */
export function go(next: Route): void {
  const hash = toHash(next)
  if (hash !== location.hash) {
    try {
      history.pushState(null, '', hash)
    } catch {
      // Some embedded pages don't allow it. The view still changes.
    }
  }
  route.set(() => next)
}

export const useRoute = () => useStore(route)
