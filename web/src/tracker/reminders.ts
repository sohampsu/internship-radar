import type { Employer, Posting, RadarData } from '../data/types'
import { companyFinder } from '../lib/companies'
import { addDays, nextYear, today } from '../lib/dates'
import type { Expected } from '../lib/expected'
import { milesBetween } from '../lib/geo'
import { newApplication, newId, type Application } from './model'

/** How long before last season's date to look. Employers are as often early as late. */
const NOTICE_DAYS = 14
/** An opening this close to a town counts as that town's. The pipeline uses the same distance. */
const NEARBY_MILES = 25

/** When to look: two weeks before last season's date, or in a week if that's already close. */
export function reminderDay(listed: string, now = today()): string {
  const early = addDays(nextYear(listed), -NOTICE_DAYS)
  const soonest = addDays(now, 7)
  return early > soonest ? early : soonest
}

/** An entry for the tracker that says to look, with the page to look at. */
export function newReminder({ employer, towns, listed }: Expected, now = today()): Application {
  const { company, page } = employer
  const [town] = towns
  return newApplication(
    {
      company: company.name,
      companyId: company.id,
      title: 'Summer 2027 internship',
      place: town?.label ?? '',
      lat: town?.lat,
      lng: town?.lng,
      link: page,
      foundOn: 'Internship Radar',
      waiting: true,
      tasks: [{ id: newId(), label: 'Look for openings', due: reminderDay(listed, now) }],
    },
    now,
  )
}

export const reminderFor = (apps: Application[], companyId: string) =>
  apps.find((app) => app.waiting && app.companyId === companyId)

let known: { data: RadarData; postings: Map<string, Posting[]> } | undefined

/** What an employer someone is waiting for has listed near the town. */
export function openedFor(app: Application, data: RadarData): Posting[] {
  if (!app.waiting || !app.companyId || app.lat === undefined || app.lng === undefined) return []
  if (known?.data !== data) {
    const postings = new Map<string, Posting[]>()
    for (const posting of data.postings)
      postings.set(posting.company.id, [...(postings.get(posting.company.id) ?? []), posting])
    known = { data, postings }
  }
  const town = { lat: app.lat, lng: app.lng }
  return (known.postings.get(app.companyId) ?? []).filter(({ places }) =>
    places.some(
      ({ lat, lng }) =>
        lat !== undefined && lng !== undefined && milesBetween(town, { lat, lng }) <= NEARBY_MILES,
    ),
  )
}

/** Applications to these employers, matched by name since they aren't in the listings. */
export function appliedTo(apps: Application[], employers: Employer[]): Map<string, Application> {
  const find = companyFinder(employers.map((e) => e.company))
  const found = new Map<string, Application>()
  for (const app of apps) {
    if (app.stage === 'saved') continue
    const match = find(app.company)
    if (match?.sure && !found.has(match.company.id)) found.set(match.company.id, app)
  }
  return found
}
