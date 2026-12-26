import type { RadarData } from '../data/types'
import { addDays, today } from '../lib/dates'
import type { Mine } from '../lib/filters'
import { jobKey } from '../lib/jobKey'
import { createStore, type Store } from '../lib/store'

export type Stage = 'saved' | 'applied' | 'assessment' | 'interview' | 'offer' | 'closed'
export type ClosedReason = 'rejected' | 'withdrawn' | 'no_reply' | 'posting_closed'

export const STAGES: Record<Stage, string> = {
  saved: 'Saved',
  applied: 'Applied',
  assessment: 'Assessment',
  interview: 'Interview',
  offer: 'Offer',
  closed: 'Closed',
}
export const STAGE_ORDER = Object.keys(STAGES) as Stage[]

export const CLOSED_REASONS: Record<ClosedReason, string> = {
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
  no_reply: 'No reply',
  posting_closed: 'Posting closed',
}

export interface Task {
  id: string
  label: string
  due?: string
  done?: string
}

export interface Contact {
  id: string
  name: string
  role?: string
  reach?: string
  last?: string
}

export interface Interview {
  id: string
  on?: string
  time?: string
  format?: string
  who?: string
  notes?: string
}

export interface Application {
  id: string
  company: string
  /** Set when the company is one the listings know. */
  companyId?: string
  title: string
  place: string
  lat?: number
  lng?: number
  link?: string
  /** The employer's job ID, worked out from the link. */
  key?: string
  stage: Stage
  closedReason?: ClosedReason
  history: { stage: Stage; on: string }[]
  appliedOn?: string
  foundOn?: string
  tasks: Task[]
  /** How many suggested follow-ups were done or skipped. */
  followUps: number
  contacts: Contact[]
  interviews: Interview[]
  resume?: string
  excitement?: number
  notes?: string
  /** A reminder about an employer that hasn't opened yet, so there's no posting to track. */
  waiting?: true
  addedOn: string
  updatedOn: string
}

export interface SavedSearch {
  id: string
  name: string
  query: string
  /** Postings this search has already shown. */
  seen: string[]
}

export interface Personal {
  version: 1
  applications: Application[]
  searches: SavedSearch[]
  following: string[]
  hidden: { postings: string[]; companies: string[]; words: string[] }
  followUpPrompts: boolean
  lastBackup?: string
}

export const EMPTY: Personal = {
  version: 1,
  applications: [],
  searches: [],
  following: [],
  hidden: { postings: [], companies: [], words: [] },
  followUpPrompts: true,
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []

/** Accept saved data from any version, keeping every application that has a company. */
export function readPersonal(saved: unknown): Personal {
  const data = (saved && typeof saved === 'object' ? saved : {}) as Partial<Personal>
  const hidden = (data.hidden ?? {}) as Partial<Personal['hidden']>
  return {
    ...EMPTY,
    applications: (Array.isArray(data.applications) ? data.applications : [])
      .filter((a) => a && typeof a.company === 'string')
      .map((a) => ({
        ...newApplication({ company: a.company }),
        ...a,
        // Worked out again, because the way job IDs are read has improved since some were saved.
        key: a.link ? (jobKey(a.link) ?? undefined) : a.key,
        stage: Object.hasOwn(STAGES, a.stage) ? a.stage : 'applied',
      })),
    searches: (Array.isArray(data.searches) ? data.searches : [])
      .filter((s) => s && typeof s.query === 'string')
      .map((s) => ({ ...s, seen: strings(s.seen) })),
    following: strings(data.following),
    hidden: {
      postings: strings(hidden.postings),
      companies: strings(hidden.companies),
      words: strings(hidden.words),
    },
    followUpPrompts: data.followUpPrompts !== false,
    lastBackup: typeof data.lastBackup === 'string' ? data.lastBackup : undefined,
  }
}

export const personal: Store<Personal> = createStore(EMPTY, {
  key: 'internship-radar',
  read: readPersonal,
})

export function newId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
}

export function newApplication(
  values: Partial<Application> & { company: string },
  day = today(),
): Application {
  const stage = values.stage ?? 'saved'
  return {
    id: newId(),
    title: '',
    place: '',
    tasks: [],
    contacts: [],
    interviews: [],
    followUps: 0,
    addedOn: day,
    updatedOn: day,
    ...values,
    stage,
    key: values.key ?? (values.link ? (jobKey(values.link) ?? undefined) : undefined),
    history: values.history ?? [{ stage, on: values.appliedOn ?? day }],
  }
}

/** Move an application, keeping the date of every change. */
export function moveTo(
  app: Application,
  stage: Stage,
  closedReason?: ClosedReason,
  day = today(),
): Application {
  if (app.stage === stage && app.closedReason === closedReason) return app
  return {
    ...app,
    stage,
    waiting: stage === 'saved' ? app.waiting : undefined,
    closedReason: stage === 'closed' ? (closedReason ?? app.closedReason ?? 'rejected') : undefined,
    appliedOn: stage === 'applied' ? (app.appliedOn ?? day) : app.appliedOn,
    history: app.stage === stage ? app.history : [...app.history, { stage, on: day }],
    updatedOn: day,
  }
}

const FOLLOW_UP_DAYS = [7, 14]

/** The next suggested follow-up: one week after applying, then two, while there's no reply. */
export function followUpOn(app: Application): string | null {
  const days = FOLLOW_UP_DAYS[app.followUps]
  if (app.stage !== 'applied' || !app.appliedOn || days === undefined) return null
  return addDays(app.appliedOn, days)
}

// Changes. Each one goes through the store, so it is saved and shown everywhere at once.

export function updateApplication(id: string, change: (app: Application) => Application): void {
  personal.set((p) => ({
    ...p,
    applications: p.applications.map((app) => (app.id === id ? change(app) : app)),
  }))
}

export function addApplications(apps: Application[]): void {
  personal.set((p) => ({ ...p, applications: [...apps, ...p.applications] }))
}

export function removeApplication(id: string): void {
  personal.set((p) => ({ ...p, applications: p.applications.filter((app) => app.id !== id) }))
}

export function toggle(list: string[], item: string): string[] {
  return list.includes(item) ? list.filter((i) => i !== item) : [...list, item]
}

export function findApplication(
  apps: Application[],
  posting: { keys: string[] },
): Application | undefined {
  return apps.find((app) => app.key && posting.keys.includes(app.key))
}

/** Boil the saved data down to what the listings need to know. */
export function mineFrom(p: Personal, data: RadarData): Mine {
  const applied = new Set<string>()
  const appliedCompanies = new Set<string>()
  for (const app of p.applications) {
    if (app.stage === 'saved') continue
    if (app.companyId) appliedCompanies.add(app.companyId)
    const posting = app.key ? data.byKey.get(app.key) : undefined
    if (posting) {
      applied.add(posting.id)
      appliedCompanies.add(posting.company.id)
    }
  }
  return {
    applied,
    appliedCompanies,
    hiddenPostings: new Set(p.hidden.postings),
    hiddenCompanies: new Set(p.hidden.companies),
    hiddenWords: p.hidden.words,
    following: new Set(p.following),
  }
}
