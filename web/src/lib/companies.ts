import type { Company } from '../data/types'
import { fold } from './places'

/** Words that don't tell two companies apart. */
const COMMON = new Set(
  (
    'the inc incorporated corp corporation company co llc ltd limited lp group holdings holding ' +
    'international global technologies technology systems services solutions financial industries ' +
    'enterprises of na usa us america americas'
  ).split(' '),
)

const plain = (name: string) => fold(name.replaceAll('&', ' and '))
const core = (name: string) => {
  const words = plain(name).split(' ')
  const telling = words.filter((word) => !COMMON.has(word))
  return (telling.length ? telling : words).join(' ')
}

/** How many letters differ, counting two swapped neighbors as one slip. Stops above `limit`. */
export function slips(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1
  let before: number[] = []
  let last = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1]
      row[j] = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + (same ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        row[j] = Math.min(row[j]!, before[j - 2]! + 1)
    }
    if (Math.min(...row) > limit) return limit + 1
    before = last
    last = row
  }
  return last[b.length]!
}

export interface CompanyMatch {
  company: Company
  /** False when the name was spelled differently enough that a person should check it. */
  sure: boolean
}

/** Find the listed company a typed name means, allowing for small slips in spelling. */
export function companyFinder(companies: Iterable<Company>): (name: string) => CompanyMatch | null {
  const list = [...companies].map((company) => ({
    company,
    plain: plain(company.name),
    core: core(company.name),
  }))
  const one = (matches: typeof list) => (matches.length === 1 ? matches[0]!.company : null)

  return (name) => {
    const typed = plain(name)
    if (!typed) return null
    const exact = one(list.filter((c) => c.plain === typed))
    if (exact) return { company: exact, sure: true }
    const key = core(name)
    const same = one(list.filter((c) => c.core === key))
    if (same) return { company: same, sure: true }
    // Strict, because two real companies can be two letters apart: Andersen and The Andersons.
    const limit = key.length >= 16 ? 2 : key.length >= 6 ? 1 : 0
    if (!limit) return null
    const near = one(list.filter((c) => c.core[0] === key[0] && slips(c.core, key, limit) <= limit))
    return near ? { company: near, sure: false } : null
  }
}
