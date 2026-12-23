import { addDays, fromDay } from '../lib/dates'
import type { Application, Personal } from './model'

export interface CalendarEvent {
  /** Stays the same between downloads, so a calendar updates an event instead of adding one. */
  id: string
  title: string
  on: string
  /** "14:30", in the person's own time zone. All day when missing. */
  time?: string
  minutes?: number
  about?: string
  link?: string
}

const clean = (text: string) =>
  text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')

/** Calendar files allow 75 bytes to a line. Longer ones continue after a space. */
function fold(line: string): string {
  const bytes = new TextEncoder()
  const lines: string[] = []
  let current = ''
  for (const letter of line) {
    if (bytes.encode(current + letter).length > 74) {
      lines.push(current)
      current = ` ${letter}`
    } else current += letter
  }
  return [...lines, current].join('\r\n')
}

const stamp = (date: Date) => date.toISOString().replace(/[-:]|\.\d{3}/g, '')
const plainDay = (day: string) => day.replaceAll('-', '')

/** Write events in the format every calendar app opens (RFC 5545). */
export function writeCalendar(events: CalendarEvent[], now = new Date()): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Internship Radar//EN']
  for (const event of events) {
    lines.push('BEGIN:VEVENT', `UID:${event.id}@internship-radar`, `DTSTAMP:${stamp(now)}`)
    if (event.time) {
      // No time zone is written, so the event stays at the clock time that was typed.
      const [hour = 0, minute = 0] = event.time.split(':').map(Number)
      const begin = fromDay(event.on)
      begin.setHours(hour, minute)
      const end = new Date(begin.getTime() + (event.minutes ?? 60) * 60_000)
      lines.push(`DTSTART:${local(begin)}`, `DTEND:${local(end)}`)
    } else {
      lines.push(
        `DTSTART;VALUE=DATE:${plainDay(event.on)}`,
        `DTEND;VALUE=DATE:${plainDay(addDays(event.on, 1))}`,
      )
    }
    lines.push(`SUMMARY:${clean(event.title)}`)
    if (event.about) lines.push(`DESCRIPTION:${clean(event.about)}`)
    if (event.link) lines.push(`URL:${event.link}`)
    lines.push(
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${clean(event.title)}`,
      `TRIGGER:${event.time ? '-PT1H' : '-PT15H'}`,
      'END:VALARM',
      'END:VEVENT',
    )
  }
  return [...lines, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n'
}

const local = (date: Date) => {
  const two = (n: number) => String(n).padStart(2, '0')
  const day = `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}`
  return `${day}T${two(date.getHours())}${two(date.getMinutes())}00`
}

/** Dates worth having in a calendar for one application: open to-dos and interviews. */
export function eventsFor(app: Application): CalendarEvent[] {
  if (app.stage === 'closed') return []
  const about = [app.title, app.company].filter(Boolean).join(', ')
  return [
    ...app.tasks.flatMap((task) =>
      task.due && !task.done
        ? [
            {
              id: task.id,
              title: `${task.label} (${app.company})`,
              on: task.due,
              about,
              link: app.link,
            },
          ]
        : [],
    ),
    ...app.interviews.flatMap((interview) =>
      interview.on
        ? [
            {
              id: interview.id,
              title: `${interview.format || 'Interview'} with ${app.company}`,
              on: interview.on,
              time: interview.time || undefined,
              about: [about, interview.who && `With ${interview.who}`, interview.notes]
                .filter(Boolean)
                .join('\n'),
              link: app.link,
            },
          ]
        : [],
    ),
  ]
}

/** Every upcoming date in the tracker. */
export function upcomingEvents(p: Personal, now: string): CalendarEvent[] {
  return p.applications
    .flatMap(eventsFor)
    .filter((event) => event.on >= now)
    .sort((a, b) => a.on.localeCompare(b.on))
}
