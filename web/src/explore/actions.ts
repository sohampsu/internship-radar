import type { Posting } from '../data/types'
import { say } from '../design/Toast'
import { shortDate, today } from '../lib/dates'
import type { Expected } from '../lib/expected'
import { go } from '../lib/route'
import {
  addApplications,
  findApplication,
  moveTo,
  newApplication,
  personal,
  removeApplication,
  toggle,
  updateApplication,
} from '../tracker/model'
import { newReminder, reminderFor } from '../tracker/reminders'

function fromPosting(posting: Posting) {
  return newApplication({
    company: posting.company.name,
    companyId: posting.company.id,
    title: posting.title,
    place: posting.places[0]?.label ?? '',
    lat: posting.places[0]?.lat,
    lng: posting.places[0]?.lng,
    link: posting.links[0],
    foundOn: 'Internship Radar',
  })
}

export function toggleSaved(posting: Posting): void {
  const app = findApplication(personal.get().applications, posting)
  if (!app) {
    addApplications([fromPosting(posting)])
    say('Saved to your tracker')
  } else if (app.stage === 'saved') {
    removeApplication(app.id)
    say('Removed from your tracker', () => addApplications([app]))
  } else {
    go({ view: 'tracker', tab: 'due', application: app.id })
  }
}

export function markApplied(posting: Posting): void {
  const existing = findApplication(personal.get().applications, posting)
  if (existing) updateApplication(existing.id, (app) => moveTo(app, 'applied'))
  else addApplications([moveTo(fromPosting(posting), 'applied', undefined, today())])
  say('Added to your tracker as applied today')
}

export function hidePosting(posting: Posting): void {
  personal.set((p) => ({
    ...p,
    hidden: { ...p.hidden, postings: [...p.hidden.postings, posting.id] },
  }))
  go({ view: 'explore' })
  say(`Hid ${posting.title}`, () =>
    personal.set((p) => ({
      ...p,
      hidden: { ...p.hidden, postings: p.hidden.postings.filter((id) => id !== posting.id) },
    })),
  )
}

export function hideCompany(id: string, name: string): void {
  const wasHidden = personal.get().hidden.companies.includes(id)
  personal.set((p) => ({
    ...p,
    hidden: { ...p.hidden, companies: toggle(p.hidden.companies, id) },
  }))
  say(wasHidden ? `Showing ${name} again` : `Hid ${name}`)
}

export function followCompany(id: string, name: string): void {
  const was = personal.get().following.includes(id)
  personal.set((p) => ({ ...p, following: toggle(p.following, id) }))
  say(was ? `Stopped following ${name}` : `Following ${name}`)
}

/** Set a reminder to look for an employer's openings, or take it away. */
export function toggleReminder(expected: Expected): void {
  const { company } = expected.employer
  const app = reminderFor(personal.get().applications, company.id)
  if (app) {
    removeApplication(app.id)
    say(`Removed the reminder about ${company.name}`, () => addApplications([app]))
    return
  }
  const reminder = newReminder(expected)
  addApplications([reminder])
  say(`Your tracker will remind you ${shortDate(reminder.tasks[0]!.due!)}`)
}
