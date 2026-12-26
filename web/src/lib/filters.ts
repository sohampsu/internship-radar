import type {
  Company,
  Degree,
  PinnedPlace,
  Posting,
  Role,
  SizeGroup,
  WorkMode,
} from '../data/types'
import { milesBetween, type Point } from './geo'
import type { Start } from './places'

export type Sort = 'near' | 'new' | 'large' | 'small'
/** [west, south, east, north] */
export type Box = [number, number, number, number]

export interface Search {
  start: Start
  /** Null means any distance. */
  miles: number | null
  text: string
  roles: Role[]
  sizes: SizeGroup[]
  modes: (WorkMode | 'unstated')[]
  /** Posted within this many days. */
  days: number | null
  degree: Degree | null
  sort: Sort
  hideApplied: boolean
  /** Leave out openings that don't say which season they're for. */
  statedOnly: boolean
  /** Only what the map showed when "List this view" was pressed. Replaces the distance limit. */
  box: Box | null
}

/** What the person has already done, which changes what the list shows. */
export interface Mine {
  applied: Set<string>
  appliedCompanies: Set<string>
  hiddenPostings: Set<string>
  hiddenCompanies: Set<string>
  hiddenWords: string[]
  following: Set<string>
}

export const NOBODY: Mine = {
  applied: new Set(),
  appliedCompanies: new Set(),
  hiddenPostings: new Set(),
  hiddenCompanies: new Set(),
  hiddenWords: [],
  following: new Set(),
}

export interface Hit {
  posting: Posting
  /** Distance to the closest office with a known city. Null when no city is known. */
  miles: number | null
  nearest: PinnedPlace | null
}

export interface Results {
  /** Inside the ring, or inside the map view. */
  inside: Hit[]
  /** Passes every other filter but is farther away. Drawn faintly on the map. */
  outside: Hit[]
  remote: Hit[]
  /** Names a state or country, but no city. */
  unclear: Hit[]
  hidden: number
}

const isPinned = (p: { lat?: number; lng?: number }): p is PinnedPlace =>
  p.lat !== undefined && p.lng !== undefined

export const inBox = (p: Point, [w, s, e, n]: Box) =>
  p.lng >= w && p.lng <= e && p.lat >= s && p.lat <= n

export function nearestTo(posting: Posting, start: Point, box?: Box | null): Hit {
  let miles = Infinity
  let nearest: PinnedPlace | null = null
  for (const place of posting.places) {
    if (!isPinned(place) || (box && !inBox(place, box))) continue
    const d = milesBetween(start, place)
    if (d < miles) {
      miles = d
      nearest = place
    }
  }
  return { posting, miles: nearest ? miles : null, nearest }
}

/** Everything except distance. */
export function passes(posting: Posting, search: Search, mine: Mine, now: number): boolean {
  const { roles, sizes, modes, days, degree, text } = search
  if (roles.length && !posting.roles.some((r) => roles.includes(r))) return false
  if (sizes.length && !sizes.includes(posting.company.size)) return false
  if (modes.length && !modes.includes(modeOf(posting))) return false
  if (days && posting.posted < now / 1000 - days * 86_400) return false
  // A posting that names no degree might be open to anyone, so it stays.
  if (degree && posting.degrees.length && !posting.degrees.includes(degree)) return false
  if (search.hideApplied && mine.applied.has(posting.id)) return false
  if (search.statedOnly && posting.season) return false
  return !text || words(text).every((word) => posting.text.includes(word))
}

export function modeOf(posting: Posting): WorkMode | 'unstated' {
  if (posting.mode) return posting.mode
  return posting.places.length > 0 && posting.places.every((p) => p.precision === 'remote')
    ? 'remote'
    : 'unstated'
}

export function isHidden(posting: Posting, mine: Mine): boolean {
  return (
    mine.hiddenPostings.has(posting.id) ||
    mine.hiddenCompanies.has(posting.company.id) ||
    hasHiddenWord(posting.title, mine)
  )
}

export const hasHiddenWord = (title: string, mine: Mine) =>
  mine.hiddenWords.some((word) => new RegExp(`\\b${escape(word)}\\b`, 'i').test(title))

export const words = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean)
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const SIZE_ORDER: Record<SizeGroup, number> = { startup: 1, small: 2, mid: 3, large: 4, unknown: 0 }

const byDistance = (a: Hit, b: Hit) => (a.miles ?? Infinity) - (b.miles ?? Infinity)
const byDate = (a: Hit, b: Hit) => b.posting.posted - a.posting.posted
const byName = (a: Hit, b: Hit) => a.posting.company.name.localeCompare(b.posting.company.name)
const sizeRank = (company: Company, unknown: number) => SIZE_ORDER[company.size] || unknown

export const SORTS: Record<Sort, { name: string; compare: (a: Hit, b: Hit) => number }> = {
  near: { name: 'Nearest', compare: (a, b) => byDistance(a, b) || byDate(a, b) || byName(a, b) },
  new: { name: 'Newest', compare: (a, b) => byDate(a, b) || byDistance(a, b) },
  large: {
    name: 'Largest company',
    compare: (a, b) =>
      sizeRank(b.posting.company, 0) - sizeRank(a.posting.company, 0) || byDistance(a, b),
  },
  small: {
    name: 'Smallest company',
    compare: (a, b) =>
      sizeRank(a.posting.company, 9) - sizeRank(b.posting.company, 9) || byDistance(a, b),
  },
}

export function run(postings: Posting[], search: Search, mine = NOBODY, now = Date.now()): Results {
  const results: Results = { inside: [], outside: [], remote: [], unclear: [], hidden: 0 }
  for (const posting of postings) {
    if (!passes(posting, search, mine, now)) continue
    if (isHidden(posting, mine)) {
      results.hidden++
      continue
    }
    const anywhere = nearestTo(posting, search.start)
    if (anywhere.nearest) {
      const hit = search.box ? nearestTo(posting, search.start, search.box) : anywhere
      const inside =
        hit.miles !== null &&
        (search.box !== null ||
          search.miles === null ||
          hit.miles <= search.miles ||
          // Following a company means wanting its openings wherever they are.
          mine.following.has(posting.company.id))
      if (inside) results.inside.push(hit)
      else results.outside.push(anywhere)
    }
    if (posting.places.some((p) => p.precision === 'remote')) results.remote.push(anywhere)
    else if (!anywhere.nearest) results.unclear.push(anywhere)
  }
  const { compare } = SORTS[search.sort]
  for (const list of [results.inside, results.remote, results.unclear]) list.sort(compare)
  return results
}

/** The next distance that would show something, for an empty list. */
export function nextUseful(
  outside: { miles: number | null }[],
  miles: number | null,
): { miles: number; count: number } | null {
  if (miles === null) return null
  for (const step of [15, 30, 50, 75, 100, 150, 250]) {
    if (step <= miles) continue
    const count = outside.filter((hit) => (hit.miles ?? Infinity) <= step).length
    if (count) return { miles: step, count }
  }
  return null
}
