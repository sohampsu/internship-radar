import type { RadarData } from '../data/types'
import { addDays, daysBetween, today } from '../lib/dates'
import { plural } from '../lib/labels'
import { followUpOn, type Application, type Personal } from './model'
import { openedFor } from './reminders'

export interface DueItem {
  key: string
  app: Application
  kind: 'task' | 'interview' | 'followup' | 'opened'
  label: string
  /** Missing when a task has no date yet. */
  on?: string
  taskId?: string
}

export type DueGroup = 'late' | 'today' | 'week' | 'later' | 'undated' | 'followup'

export const DUE_GROUPS: Record<DueGroup, string> = {
  late: 'Late',
  today: 'Today',
  week: 'Next 7 days',
  undated: 'No date set',
  followup: 'Worth a follow-up',
  later: 'Later',
}

/** Everything waiting on the person, soonest first. Closed applications never appear. */
export function dueItems(p: Personal, now = today(), data?: RadarData): DueItem[] {
  const items: DueItem[] = []
  for (const app of p.applications) {
    if (app.stage === 'closed') continue
    const opened = data ? openedFor(app, data).length : 0
    if (opened) {
      // There's nothing left to wait for, so this takes the place of the reminder.
      const label = `Now open: ${plural(opened, 'opening')}`
      items.push({ key: `${app.id}-opened`, app, kind: 'opened', label, on: now })
      continue
    }
    for (const task of app.tasks) {
      if (task.done) continue
      items.push({
        key: `${app.id}-${task.id}`,
        app,
        kind: 'task',
        label: task.label,
        on: task.due,
        taskId: task.id,
      })
    }
    for (const interview of app.interviews) {
      if (!interview.on || interview.on < now) continue
      items.push({
        key: `${app.id}-${interview.id}`,
        app,
        kind: 'interview',
        label: ['Interview', interview.time && `at ${interview.time}`].filter(Boolean).join(' '),
        on: interview.on,
      })
    }
    const follow = p.followUpPrompts ? followUpOn(app) : null
    if (follow && follow <= addDays(now, 0))
      items.push({
        key: `${app.id}-follow`,
        app,
        kind: 'followup',
        label: app.followUps ? 'Send a second follow-up' : 'Send a follow-up',
        on: follow,
      })
  }
  return items.sort((a, b) => (a.on ?? '9999').localeCompare(b.on ?? '9999'))
}

export function groupOf(item: DueItem, now = today()): DueGroup {
  if (item.kind === 'followup') return 'followup'
  if (!item.on) return 'undated'
  const days = daysBetween(now, item.on)
  if (days < 0) return 'late'
  if (days === 0) return 'today'
  return days <= 7 ? 'week' : 'later'
}

/** The number beside "Tracker": late, due today, or with no date and so easy to forget. */
export function dueCount(p: Personal, now = today(), data?: RadarData): number {
  return dueItems(p, now, data).filter((item) =>
    ['late', 'today', 'undated'].includes(groupOf(item, now)),
  ).length
}
