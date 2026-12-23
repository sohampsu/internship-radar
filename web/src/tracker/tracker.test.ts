import { describe, expect, test } from 'vitest'
import { join } from '../data/load'
import { DEFAULT_START } from '../lib/places'
import { parseHash, toHash, type Route } from '../lib/route'
import { readBackup, restore, writeBackup, writeSheet } from './backup'
import { eventsFor, upcomingEvents, writeCalendar } from './calendar'
import { dueCount, dueItems, groupOf } from './due'
import { employerIn, fromLink } from './fromLink'
import { EMPTY, followUpOn, moveTo, newApplication, type Application, type Personal } from './model'
import { parseTable } from './sheet'
import { funnel, groups, outcomeOf, weeks } from './stats'

const NOW = '2026-12-22'
const app = (values: Partial<Application> = {}) =>
  newApplication({ company: 'Northwind Robotics', ...values }, NOW)
const withApps = (...applications: Application[]): Personal => ({ ...EMPTY, applications })

const data = join(
  [
    {
      id: 'p1',
      title: 'Data Intern',
      company: 'northwind',
      places: ['media'],
      roles: ['ai_data'],
      posted: 1_790_000_000,
      links: ['https://boards.greenhouse.io/nwrobotics/jobs/4400001'],
    },
  ],
  [{ id: 'northwind', name: 'Northwind Robotics', size_range: '51-200' }],
  [{ id: 'media', label: 'Media, PA', precision: 'city', lat: 39.917, lng: -75.388 }],
  {} as never,
)

describe('moving through stages', () => {
  test('every move keeps its date', () => {
    const applied = moveTo(app(), 'applied', undefined, '2026-12-01')
    const closed = moveTo(applied, 'closed', 'rejected', '2026-12-09')
    expect(closed).toMatchObject({ appliedOn: '2026-12-01', closedReason: 'rejected' })
    expect(closed.history.map((h) => h.stage)).toEqual(['saved', 'applied', 'closed'])
    expect(moveTo(closed, 'interview').closedReason).toBeUndefined()
  })

  test('a follow-up is suggested after one week, then two, then never', () => {
    const applied = app({ stage: 'applied', appliedOn: '2026-12-01' })
    expect(followUpOn(applied)).toBe('2026-12-08')
    expect(followUpOn({ ...applied, followUps: 1 })).toBe('2026-12-15')
    expect(followUpOn({ ...applied, followUps: 2 })).toBeNull()
    expect(followUpOn(moveTo(applied, 'interview'))).toBeNull()
    expect(followUpOn(app({ stage: 'applied' }))).toBeNull()
  })
})

describe('what is due', () => {
  const saved = withApps(
    app({
      stage: 'interview',
      tasks: [
        { id: 'a', label: 'Assessment', due: '2026-12-20' },
        { id: 'b', label: 'Transcripts', due: NOW },
        { id: 'c', label: 'Questionnaire' },
        { id: 'd', label: 'Thank-you note', due: '2026-12-29' },
        { id: 'e', label: 'References', due: '2026-12-30' },
        { id: 'f', label: 'Resume', due: '2026-12-01', done: '2026-12-01' },
      ],
      interviews: [
        { id: 'g', on: '2026-12-23', time: '14:30' },
        { id: 'h', on: '2026-12-01' },
      ],
    }),
    app({ stage: 'closed', tasks: [{ id: 'x', label: 'Never shown', due: '2026-12-20' }] }),
    app({ stage: 'applied', appliedOn: '2026-12-10' }),
  )

  test('is grouped by date, without finished to-dos or closed applications', () => {
    expect(dueItems(saved, NOW).map((i) => [i.label, groupOf(i, NOW)])).toEqual([
      ['Send a follow-up', 'followup'],
      ['Assessment', 'late'],
      ['Transcripts', 'today'],
      ['Interview at 14:30', 'week'],
      ['Thank-you note', 'week'],
      ['References', 'later'],
      ['Questionnaire', 'undated'],
    ])
  })

  test('the number beside Tracker counts what needs doing now', () => {
    expect(dueCount(saved, NOW)).toBe(3)
    expect(dueItems({ ...saved, followUpPrompts: false }, NOW)).toHaveLength(6)
  })
})

describe('calendar files', () => {
  const one = app({
    title: 'Data Intern, Summer',
    stage: 'interview',
    link: 'https://example.com/jobs/1',
    tasks: [{ id: 't1', label: 'Assessment; part 2', due: '2026-12-31' }],
    interviews: [{ id: 'i1', on: '2027-01-05', time: '09:30', format: 'Video', who: 'Dana' }],
  })
  const text = writeCalendar(eventsFor(one), new Date('2026-12-22T15:00:00Z'))

  test('all-day dates end the next day, and times stay as typed', () => {
    expect(text).toContain('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101')
    expect(text).toContain('DTSTART:20270105T093000\r\nDTEND:20270105T103000')
    expect(text).toContain('SUMMARY:Assessment\\; part 2 (Northwind Robotics)')
    expect(text).toContain('DTSTAMP:20261222T150000Z')
  })

  test('no line is longer than the format allows', () => {
    const long = writeCalendar([{ id: '1', title: 'é'.repeat(120), on: NOW }])
    for (const line of long.split('\r\n'))
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75)
    expect(long.replace(/\r\n /g, '')).toContain('é'.repeat(120))
  })

  test('leaves out what has passed and what has closed', () => {
    const past = app({ interviews: [{ id: 'old', on: '2026-10-01' }] })
    const closed = moveTo(one, 'closed')
    expect(upcomingEvents(withApps(one, past), NOW).map((e) => e.id)).toEqual(['t1', 'i1'])
    expect(eventsFor(closed)).toEqual([])
  })
})

describe('copies', () => {
  const kept = withApps(app({ notes: 'a "quoted", note\nwith lines', excitement: 4 }))

  test('a full copy brings everything back', () => {
    expect(readBackup(writeBackup(kept))!.applications).toEqual(kept.applications)
    expect(readBackup('{"hello": 1}')).toBeNull()
    expect(readBackup('Company,Role')).toBeNull()
  })

  test('restoring keeps newer changes and anything added since', () => {
    const [old] = kept.applications as [Application]
    const newer = { ...old, stage: 'offer' as const, updatedOn: '2026-12-25' }
    const added = app({ company: 'Added later' })
    const after = restore(withApps(newer, added), kept)
    expect(after.applications).toHaveLength(2)
    expect(after.applications.find((a) => a.id === old.id)!.stage).toBe('offer')
  })

  test('the spreadsheet has one row for each application', () => {
    const rows = parseTable(writeSheet(kept.applications))
    expect(rows).toHaveLength(2)
    expect(rows[1]![rows[0]!.indexOf('Notes')]).toBe('a "quoted", note\nwith lines')
  })
})

describe('stats', () => {
  const applied = (n: number, values: Partial<Application> = {}) =>
    Array.from({ length: n }, () => app({ stage: 'applied', appliedOn: '2026-12-14', ...values }))
  const rejected = moveTo(app({ stage: 'applied' }), 'closed', 'rejected')
  const afterInterview = moveTo(moveTo(app({ stage: 'applied' }), 'interview'), 'closed')

  test('a next step counts even when a rejection came later', () => {
    expect(outcomeOf(rejected)).toBe('no')
    expect(outcomeOf(afterInterview)).toBe('step')
    expect(outcomeOf(app({ stage: 'applied' }))).toBe('waiting')
    expect(outcomeOf(moveTo(app({ stage: 'applied' }), 'closed', 'no_reply'))).toBe('waiting')
  })

  test('the funnel counts everyone who got at least that far', () => {
    const apps = [...applied(3), rejected, afterInterview, app()]
    expect(funnel(apps).map((s) => s.count)).toEqual([5, 1, 1, 0])
  })

  test('small groups get counts but no percentage', () => {
    const apps = [...applied(9, { companyId: 'northwind' }), ...applied(10), afterInterview]
    expect(groups(apps, 'size', { data, start: DEFAULT_START, roleOf: () => 'other' })).toEqual([
      { name: 'Small', total: 9, counts: { step: 0, no: 0, waiting: 9 } },
      { name: 'Size unknown', total: 11, counts: { step: 1, no: 0, waiting: 10 }, rate: 1 / 11 },
    ])
  })

  test('weeks start on Monday, and undated applications are counted apart', () => {
    const apps = [
      ...applied(2, { appliedOn: '2026-12-06' }), // a Sunday
      ...applied(3, { appliedOn: '2026-12-07' }),
      ...applied(1, { appliedOn: undefined }),
    ]
    expect(weeks(apps, NOW)).toEqual({
      weeks: [
        { from: '2026-11-30', count: 2 },
        { from: '2026-12-07', count: 3 },
        { from: '2026-12-14', count: 0 },
        { from: '2026-12-21', count: 0 },
      ],
      dated: 5,
      undated: 1,
    })
  })
})

describe('adding by link', () => {
  test('a listed job fills in everything', () => {
    const found = fromLink(
      'https://job-boards.greenhouse.io/nwrobotics/jobs/4400001?utm_source=x',
      data,
      DEFAULT_START,
    )
    expect(found).toMatchObject({
      listed: true,
      app: { company: 'Northwind Robotics', title: 'Data Intern', place: 'Media, PA' },
    })
  })

  test('another job at a listed employer still finds the company', () => {
    const link = 'https://boards.greenhouse.io/nwrobotics/jobs/999'
    expect(fromLink(link, data, DEFAULT_START)).toMatchObject({
      listed: false,
      app: { company: 'Northwind Robotics', companyId: 'northwind' },
    })
  })

  test.each([
    ['https://jobs.lever.co/acme/123', 'acme'],
    ['https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/x/y_R1', 'acme'],
    ['https://careers-acme.icims.com/jobs/1/job', 'acme'],
    ['https://www.acme.com/careers/1', 'acme'],
  ])('%s belongs to %s', (link, name) => expect(employerIn(link)).toBe(name))

  test('anything but a web address is ignored', () => {
    expect(fromLink('javascript:alert(1)', data, DEFAULT_START)).toBeNull()
    expect(fromLink('acme jobs', data, DEFAULT_START)).toBeNull()
  })
})

describe('addresses', () => {
  test.each<[Route, string]>([
    [{ view: 'explore' }, '#explore'],
    [{ view: 'explore', role: 'ab12' }, '#role-ab12'],
    [{ view: 'tracker', tab: 'due' }, '#tracker'],
    [{ view: 'tracker', tab: 'board', application: 'x1' }, '#tracker-board/x1'],
    [{ view: 'tracker', tab: 'due', application: 'x1' }, '#tracker/x1'],
  ])('%o is %s', (route, hash) => {
    expect(toHash(route)).toBe(hash)
    expect(parseHash(hash)).toEqual(route)
  })
})
