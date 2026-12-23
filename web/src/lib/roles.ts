import type { Role } from '../data/types'

/** Word lists from reference/role_words.toml, written by the pipeline as regular expressions. */
export interface RoleRules {
  order: Role[]
  words: Partial<Record<Role, string>>
  skip: Partial<Record<Role, string>>
  exact: Partial<Record<Role, string>>
  jobs: [Role, string][]
}

const MAPPING = /\bGIS\b|geographic information|geospatial/i
const MAPPING_TECH = /software|develop|data (?:scien|engineer)|machine learning|\bAI\b/i

/**
 * Label a title the way the pipeline does (pipeline/label.py), for applications that were typed
 * in or came from a sheet. Both are tested on the same examples.
 */
export function roleLabeler(rules: RoleRules): (title: string) => Role {
  const compile = (table: Partial<Record<Role, string>>, flags: string) =>
    new Map(Object.entries(table).map(([role, words]) => [role as Role, new RegExp(words, flags)]))
  const words = compile(rules.words, 'i')
  const skip = compile(rules.skip, 'gi')
  const exact = compile(rules.exact, '')
  const jobs = rules.jobs.map(([role, names]) => [role, new RegExp(names, 'i')] as const)

  const first = (text: string): Role | undefined => {
    const found = rules.order.filter((role) => {
      const rest = skip.has(role) ? text.replace(skip.get(role)!, ' ') : text
      return words.get(role)?.test(rest) || exact.get(role)?.test(rest)
    })
    // "Software Engineer" names the job more surely than any other word in the title.
    const plainQuant = found.includes('quant') && !/software (?:engineer|develop)/i.test(text)
    const named = plainQuant
      ? undefined
      : jobs.find(([role, names]) => found.includes(role) && names.test(text))
    return named?.[0] ?? found[0]
  }

  return (title) => {
    if (MAPPING.test(title) && !MAPPING_TECH.test(title)) return 'other'
    const [job = '', ...team] = title.split(' - ')
    const found = first(job)
    if (found) return found
    if (/systems? engineer/i.test(job)) return 'hardware'
    if (/research scientist/i.test(job)) return 'other'
    return first(team.join(' - ')) ?? 'other'
  }
}
