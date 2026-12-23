import {
  CLOSED_REASONS,
  EMPTY,
  readPersonal,
  STAGES,
  type Application,
  type Personal,
} from './model'
import { writeTable } from './sheet'

/** Save text as a file. Returns false where the page isn't allowed to. */
export function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** A full copy, which can be brought back in without losing anything. */
export const writeBackup = (p: Personal) =>
  JSON.stringify({ app: 'internship-radar', ...p }, null, 1)

export function readBackup(text: string): Personal | null {
  try {
    const saved = JSON.parse(text) as Record<string, unknown>
    return Array.isArray(saved?.applications) ? readPersonal(saved) : null
  } catch {
    return null
  }
}

/** Put a copy back. Anything added since the copy was made is kept. */
export function restore(current: Personal, copy: Personal): Personal {
  const merge = <T>(a: T[], b: T[], key: (item: T) => string) => [
    ...new Map([...b, ...a].map((item) => [key(item), item])).values(),
  ]
  const same = (item: string) => item
  return {
    ...EMPTY,
    ...current,
    applications: merge(
      // Of two versions of one application, keep the one changed last.
      current.applications.filter((app) => {
        const other = copy.applications.find((a) => a.id === app.id)
        return !other || app.updatedOn >= other.updatedOn
      }),
      copy.applications,
      (app) => app.id,
    ),
    searches: merge(current.searches, copy.searches, (s) => s.id),
    following: merge(current.following, copy.following, same),
    hidden: {
      postings: merge(current.hidden.postings, copy.hidden.postings, same),
      companies: merge(current.hidden.companies, copy.hidden.companies, same),
      words: merge(current.hidden.words, copy.hidden.words, same),
    },
  }
}

const COLUMNS: [string, (app: Application) => string | number | undefined][] = [
  ['Company', (a) => a.company],
  ['Role', (a) => a.title],
  ['Location', (a) => a.place],
  ['Status', (a) => (a.closedReason ? CLOSED_REASONS[a.closedReason] : STAGES[a.stage])],
  ['Applied on', (a) => a.appliedOn],
  ['Link', (a) => a.link],
  ['Notes', (a) => a.notes],
  ['Found on', (a) => a.foundOn],
  ['Resume', (a) => a.resume],
  ['Interest (1 to 5)', (a) => a.excitement],
  [
    'To-dos',
    (a) =>
      a.tasks
        .map((t) => [t.label, t.done ? 'done' : t.due && `due ${t.due}`].filter(Boolean).join(', '))
        .join('; '),
  ],
  [
    'Interviews',
    (a) =>
      a.interviews.map((i) => [i.on, i.time, i.format, i.who].filter(Boolean).join(' ')).join('; '),
  ],
  [
    'Contacts',
    (a) => a.contacts.map((c) => [c.name, c.role, c.reach].filter(Boolean).join(', ')).join('; '),
  ],
]

/** A spreadsheet of every application, for Excel or Google Sheets. */
export const writeSheet = (apps: Application[]) =>
  writeTable([COLUMNS.map(([name]) => name), ...apps.map((a) => COLUMNS.map(([, get]) => get(a)))])
