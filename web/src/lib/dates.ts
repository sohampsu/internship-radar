/** Dates are kept as "YYYY-MM-DD" in the person's own time zone, so a due date never shifts. */

const DAY = 86_400_000

export function toDay(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function fromDay(day: string): Date {
  const [y = 1970, m = 1, d = 1] = day.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export const today = () => toDay(new Date())

export function addDays(day: string, count: number): string {
  const date = fromDay(day)
  date.setDate(date.getDate() + count)
  return toDay(date)
}

/** The same date a year later. */
export const nextYear = (day: string) => `${Number(day.slice(0, 4)) + 1}${day.slice(4)}`

/** "February 18", or "Feb 18". */
export const monthAndDay = (day: string, month: 'long' | 'short' = 'long') =>
  fromDay(day).toLocaleDateString('en-US', { month, day: 'numeric' })

/** Whole days from one day to another. Negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((fromDay(to).getTime() - fromDay(from).getTime()) / DAY)
}

/** "Today", "6 days ago", "5 weeks ago", from a time in seconds. */
export function ago(seconds: number, now = Date.now()): string {
  const days = daysBetween(toDay(new Date(seconds * 1000)), toDay(new Date(now)))
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 21) return `${days} days ago`
  if (days < 70) return `${Math.round(days / 7)} weeks ago`
  return `${Math.round(days / 30)} months ago`
}

/** "Tue, Dec 22", with the year only when it isn't this one. */
export function shortDate(day: string, now = today()): string {
  return fromDay(day).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: day.slice(0, 4) === now.slice(0, 4) ? undefined : 'numeric',
  })
}

/** "Today", "Tomorrow", "In 5 days", "3 days late". */
export function dueIn(day: string, now = today()): string {
  const days = daysBetween(now, day)
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days > 1) return `In ${days} days`
  return days === -1 ? '1 day late' : `${-days} days late`
}
