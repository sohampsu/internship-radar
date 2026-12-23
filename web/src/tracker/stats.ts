import type { RadarData, Role } from '../data/types'
import { addDays, daysBetween, fromDay, today } from '../lib/dates'
import { milesBetween, type Point } from '../lib/geo'
import { ROLES, SIZES } from '../lib/labels'
import type { Application, Stage } from './model'

/** What came of an application. A next step counts even if a rejection followed it. */
export type Outcome = 'step' | 'no' | 'waiting'

export const OUTCOMES: Record<Outcome, string> = {
  step: 'Next step',
  no: 'Turned down',
  waiting: 'No answer yet',
}

const STEPS: Stage[] = ['assessment', 'interview', 'offer']

/** Everything except roles that were only saved, or that were closed before applying. */
export const sent = (apps: Application[]) =>
  apps.filter((app) => app.stage !== 'saved' && reached(app).some((stage) => stage !== 'saved'))

const reached = (app: Application): Stage[] => [
  ...app.history.map((h) => h.stage).filter((stage) => stage !== 'closed'),
  ...(app.stage === 'closed' ? [] : [app.stage]),
]

export function outcomeOf(app: Application): Outcome {
  if (reached(app).some((stage) => STEPS.includes(stage))) return 'step'
  const turnedDown = app.closedReason === 'rejected' || app.closedReason === 'posting_closed'
  return app.stage === 'closed' && turnedDown ? 'no' : 'waiting'
}

/** How many applications got at least as far as each stage. */
export function funnel(apps: Application[]): { stage: Stage; count: number }[] {
  const order: Stage[] = ['applied', ...STEPS]
  const furthest = sent(apps).map((app) =>
    Math.max(...reached(app).map((s) => order.indexOf(s)), 0),
  )
  return order.map((stage, i) => ({ stage, count: furthest.filter((f) => f >= i).length }))
}

export type GroupBy = 'size' | 'distance' | 'role' | 'source' | 'resume'
export const GROUP_BY: Record<GroupBy, string> = {
  size: 'Company size',
  distance: 'Distance',
  role: 'Role type',
  source: 'Where you found it',
  resume: 'Resume',
}

export interface Group {
  name: string
  total: number
  counts: Record<Outcome, number>
  /** Share that got a next step. Missing for small groups, where it would mean very little. */
  rate?: number
}

/** A percentage of nine applications says more about luck than about the applications. */
export const ENOUGH = 10

export function groups(
  apps: Application[],
  by: GroupBy,
  context: { data: RadarData; start: Point; roleOf: (title: string) => Role },
): Group[] {
  const { data, start, roleOf } = context
  const nameOf = (app: Application): string => {
    if (by === 'size') {
      const size = (app.companyId && data.companies.get(app.companyId)?.size) || 'unknown'
      return SIZES[size].name
    }
    if (by === 'distance') {
      if (app.lat === undefined || app.lng === undefined) return 'Place not known'
      const miles = milesBetween(start, { lat: app.lat, lng: app.lng })
      return miles <= 30 ? 'Within 30 miles' : miles <= 100 ? '30 to 100 miles' : 'Over 100 miles'
    }
    if (by === 'role') {
      const listed = app.key ? data.byKey.get(app.key)?.roles[0] : undefined
      return app.title || listed ? ROLES[listed ?? roleOf(app.title)] : 'Role not recorded'
    }
    return (by === 'source' ? app.foundOn : app.resume) || 'Not recorded'
  }
  const order =
    by === 'size'
      ? Object.values(SIZES).map((s) => s.name)
      : by === 'distance'
        ? ['Within 30 miles', '30 to 100 miles', 'Over 100 miles', 'Place not known']
        : null

  const found = new Map<string, Group>()
  for (const app of sent(apps)) {
    const name = nameOf(app)
    const group = found.get(name) ?? { name, total: 0, counts: { step: 0, no: 0, waiting: 0 } }
    group.total++
    group.counts[outcomeOf(app)]++
    found.set(name, group)
  }
  const list = [...found.values()].map((g) =>
    g.total >= ENOUGH ? { ...g, rate: g.counts.step / g.total } : g,
  )
  return order
    ? list.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name))
    : list.sort((a, b) => b.total - a.total)
}

export interface Week {
  /** The Monday it starts on. */
  from: string
  count: number
}

/** Applications sent each week, from the first one with a date to now. */
export function weeks(
  apps: Application[],
  now = today(),
): { weeks: Week[]; dated: number; undated: number } {
  const all = sent(apps)
  const days = all.flatMap((app) => app.appliedOn || []).filter((day) => day <= now)
  const undated = all.length - days.length
  if (!days.length) return { weeks: [], dated: 0, undated }
  const monday = (day: string) => addDays(day, -((fromDay(day).getDay() + 6) % 7))
  const first = monday(days.reduce((a, b) => (a < b ? a : b)))
  const count = Math.floor(daysBetween(first, monday(now)) / 7) + 1
  const list = Array.from({ length: count }, (_, i) => ({ from: addDays(first, i * 7), count: 0 }))
  for (const day of days) list[Math.floor(daysBetween(first, day) / 7)]!.count++
  return { weeks: list.slice(-26), dated: days.length, undated }
}
