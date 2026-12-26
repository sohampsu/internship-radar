import type { Employer, ExpectedData, PastOpening, PinnedPlace } from '../data/types'
import { nextYear, today } from './dates'
import { hasHiddenWord, inBox, words, type Mine, type Search } from './filters'
import { milesBetween } from './geo'

/** An employer that listed internships here last season and nothing near here since. */
export interface Expected {
  employer: Employer
  /** What it listed here last season, earliest first. */
  openings: PastOpening[]
  /** Where those were, nearest first. */
  towns: PinnedPlace[]
  miles: number
  /** The day the first of them went up. */
  listed: string
}

export interface ExpectedLists {
  inside: Expected[]
  /** Passes every other filter but is farther away. Drawn faintly on the map. */
  outside: Expected[]
}

/**
 * Find who hasn't opened yet, in the order they opened last season.
 *
 * Only the place, role, company size and text narrow this list. Last season's postings can't be
 * applied to, so what they said about degrees or work mode doesn't matter.
 */
export function whoIsExpected(data: ExpectedData, search: Search, mine: Mine): ExpectedLists {
  const { start, miles, box, roles, sizes, text } = search
  const lists: ExpectedLists = { inside: [], outside: [] }
  for (const employer of data.employers.values()) {
    const { company } = employer
    if (mine.hiddenCompanies.has(company.id)) continue
    if (sizes.length && !sizes.includes(company.size)) continue
    const openings = employer.openings.filter(
      ({ title, roles: its }) =>
        (!roles.length || its.some((role) => roles.includes(role))) &&
        !hasHiddenWord(title, mine) &&
        words(text).every((word) => `${title} ${company.name}`.toLowerCase().includes(word)),
    )
    const near = (town: PinnedPlace) =>
      box
        ? inBox(town, box)
        : miles === null ||
          milesBetween(start, town) <= miles ||
          // Following a company means wanting its openings wherever they are.
          mine.following.has(company.id)
    const here = openings.filter(({ places }) => places.some(near))
    const shown = here.length ? here : openings
    const towns = [...new Map(shown.flatMap((o) => o.places).map((p) => [p.id, p])).values()]
      .filter((town) => !here.length || near(town))
      .map((town) => ({ town, miles: milesBetween(start, town) }))
      .sort((a, b) => a.miles - b.miles)
    if (!towns.length) continue
    lists[here.length ? 'inside' : 'outside'].push({
      employer,
      openings: shown,
      towns: towns.map(({ town }) => town),
      miles: towns[0]!.miles,
      listed: shown.reduce((first, o) => (o.listed < first ? o.listed : first), '9999'),
    })
  }
  lists.inside.sort((a, b) => a.listed.localeCompare(b.listed) || a.miles - b.miles)
  return lists
}

/** True when an employer had already listed by this day last season. */
export const isLate = (expected: Expected, now = today()) => nextYear(expected.listed) <= now

/** Employers still to come, in groups by the month they listed last season. */
export function byMonth(list: Expected[]): { month: string; list: Expected[] }[] {
  const months: { month: string; list: Expected[] }[] = []
  for (const expected of list) {
    const month = expected.listed.slice(0, 7)
    if (months.at(-1)?.month !== month) months.push({ month, list: [] })
    months.at(-1)!.list.push(expected)
  }
  return months
}
