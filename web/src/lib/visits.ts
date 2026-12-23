import type { Posting } from '../data/types'

const KEY = 'internship-radar-seen'

/**
 * Work out what is new since the last visit, and record what this visit has seen.
 *
 * A visit is one browser tab session, so reloading the page keeps the same "New" labels and
 * the next visit starts clean. The first visit marks nothing, since everything would be new.
 */
export function newSinceLastVisit(
  postings: Posting[],
  saved: Storage = localStorage,
  visit: Storage = sessionStorage,
): Set<string> {
  try {
    let before = visit.getItem(KEY)
    if (before === null) {
      before = saved.getItem(KEY) ?? ''
      visit.setItem(KEY, before)
    }
    saved.setItem(KEY, postings.map((p) => p.id).join(' '))
    if (!before) return new Set()
    const seen = new Set(before.split(' '))
    return new Set(postings.filter((p) => !seen.has(p.id)).map((p) => p.id))
  } catch {
    return new Set()
  }
}
