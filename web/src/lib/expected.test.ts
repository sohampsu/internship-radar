import { describe, expect, it } from 'vitest'
import { join, joinExpected } from '../data/load'
import type { ExpectedFile, PostingFile, StatusFile } from '../data/types'
import { dueCount, dueItems } from '../tracker/due'
import { EMPTY, moveTo, newApplication, readPersonal } from '../tracker/model'
import { appliedTo, newReminder, openedFor, reminderDay } from '../tracker/reminders'
import { byMonth, isLate, whoIsExpected } from './expected'
import { NOBODY, type Mine, type Search } from './filters'
import { parseHash, toHash } from './route'
import { DEFAULT_SEARCH } from './searchUrl'

const CHRISTMAS = '2026-12-25'

const file: ExpectedFile = {
  due: 200,
  back: 120,
  companies: [
    { id: 'acorn', name: 'Acorn', size_range: '10001+', page: 'https://careers.acorn.com/' },
    { id: 'birch', name: 'Birch Labs', size_range: '11-50', page: 'javascript:alert(1)' },
    { id: 'cedar', name: 'Cedar' },
  ],
  places: [
    { id: 'exton', label: 'Exton, PA', lat: 40.029, lng: -75.621, precision: 'city' },
    { id: 'philly', label: 'Philadelphia, PA', lat: 39.952, lng: -75.165, precision: 'city' },
    { id: 'boston', label: 'Boston, MA', lat: 42.36, lng: -71.06, precision: 'city' },
  ],
  openings: [
    {
      title: 'Data Science Intern',
      company: 'acorn',
      places: ['boston', 'philly'],
      roles: ['ai_data'],
      listed: '2025-09-04',
    },
    {
      title: 'Software Engineer Intern',
      company: 'acorn',
      places: ['exton'],
      roles: ['software'],
      listed: '2026-02-18',
    },
    {
      title: 'Firmware Intern',
      company: 'birch',
      places: ['exton'],
      roles: ['hardware'],
      listed: '2026-01-09',
    },
    {
      title: 'Software Intern',
      company: 'cedar',
      places: ['boston'],
      roles: ['software'],
      listed: '2026-01-20',
    },
  ],
}
const data = joinExpected(file)
const find = (extra: Partial<Search> = {}, mine: Mine = NOBODY) =>
  whoIsExpected(data, { ...DEFAULT_SEARCH, ...extra }, mine)
const names = (list: { employer: { company: { id: string } } }[]) =>
  list.map((e) => e.employer.company.id)

describe('who has not opened yet', () => {
  it('lists employers in range by the date they opened last season', () => {
    const { inside, outside } = find()
    expect(names(inside)).toEqual(['acorn', 'birch'])
    expect(names(outside)).toEqual(['cedar'])
    expect(inside[0]!.listed).toBe('2025-09-04')
    expect(inside[0]!.towns.map((t) => t.label)).toEqual(['Exton, PA', 'Philadelphia, PA'])
    expect(inside[0]!.miles).toBeLessThan(12)
  })

  it('uses only the roles that match, so the date and the towns fit them', () => {
    const [acorn] = find({ roles: ['software'] }).inside
    expect(acorn!.listed).toBe('2026-02-18')
    expect(acorn!.towns.map((t) => t.label)).toEqual(['Exton, PA'])
    expect(names(find({ roles: ['software'] }).inside)).toEqual(['acorn'])
  })

  it('narrows by size, words, a map view and what has been hidden', () => {
    expect(names(find({ sizes: ['startup'] }).inside)).toEqual(['birch'])
    expect(names(find({ sizes: ['unknown'], miles: null }).inside)).toEqual(['cedar'])
    expect(names(find({ text: 'birch firmware' }).inside)).toEqual(['birch'])
    expect(names(find({ box: [-72, 42, -70, 43] }).inside)).toEqual(['acorn', 'cedar'])
    expect(names(find({}, { ...NOBODY, hiddenCompanies: new Set(['acorn']) }).inside)).toEqual([
      'birch',
    ])
    expect(names(find({}, { ...NOBODY, hiddenWords: ['firmware'] }).inside)).toEqual(['acorn'])
  })

  it('ignores filters that only make sense for a posting that is open', () => {
    const all = find({ degree: 'PhD', days: 1, modes: ['remote'], statedOnly: true })
    expect(names(all.inside)).toEqual(['acorn', 'birch'])
  })

  it('shows a followed employer from anywhere', () => {
    const { inside } = find({}, { ...NOBODY, following: new Set(['cedar']) })
    expect(names(inside)).toEqual(['acorn', 'birch', 'cedar'])
  })

  it('tells who had opened by now, and groups the rest by month', () => {
    const { inside } = find({ miles: null })
    expect(inside.map((e) => isLate(e, CHRISTMAS))).toEqual([true, false, false])
    expect(isLate(inside[1]!, '2027-01-08')).toBe(false)
    expect(isLate(inside[1]!, '2027-01-09')).toBe(true)
    expect(byMonth(inside.slice(1)).map((m) => [m.month, names(m.list)])).toEqual([
      ['2026-01', ['birch', 'cedar']],
    ])
  })

  it('keeps the share that came back, and never an unsafe link', () => {
    expect(data.returned).toBe(0.6)
    expect(joinExpected({ ...file, due: 0, back: 0 }).returned).toBeNull()
    expect(data.employers.get('acorn')!.page).toBe('https://careers.acorn.com/')
    expect(data.employers.get('birch')!.page).toBeUndefined()
  })

  it('has addresses of its own', () => {
    for (const hash of ['#explore', '#expected', '#expected-acorn', '#company-acorn', '#role-1a'])
      expect(toHash(parseHash(hash))).toBe(hash)
    expect(parseHash('#expected-acorn')).toEqual({
      view: 'explore',
      expected: true,
      employer: 'acorn',
    })
  })
})

describe('reminders', () => {
  const [acorn, birch] = find().inside
  const software = find({ roles: ['software'] }).inside[0]!

  it('come two weeks before last season’s date, but never sooner than a week from now', () => {
    expect(reminderDay('2026-02-18', CHRISTMAS)).toBe('2027-02-04')
    expect(reminderDay('2026-01-09', CHRISTMAS)).toBe('2027-01-01')
    expect(reminderDay('2025-09-04', CHRISTMAS)).toBe('2027-01-01')
  })

  it('are saved with the page to look at, and shown when due', () => {
    const app = newReminder(software, CHRISTMAS)
    expect(app).toMatchObject({
      company: 'Acorn',
      companyId: 'acorn',
      place: 'Exton, PA',
      stage: 'saved',
      waiting: true,
      link: 'https://careers.acorn.com/',
    })
    const saved = { ...EMPTY, applications: [app] }
    expect(dueItems(saved, CHRISTMAS).map((i) => [i.label, i.on])).toEqual([
      ['Look for openings', '2027-02-04'],
    ])
    expect(dueCount(saved, CHRISTMAS)).toBe(0)
    expect(readPersonal(JSON.parse(JSON.stringify(saved))).applications[0]!.waiting).toBe(true)
    expect(moveTo(app, 'applied').waiting).toBeUndefined()
  })

  it('give way to the news when the employer opens near that town', () => {
    const opening = (place: string): PostingFile => ({
      id: 'new',
      title: 'Software Engineer Intern',
      company: 'acorn',
      places: [place],
      roles: ['software'],
      posted: 1_800_000_000,
      links: ['https://careers.acorn.com/job/9'],
    })
    const listings = (place: string) =>
      join([opening(place)], file.companies, file.places, {} as StatusFile)
    const app = newReminder(software, CHRISTMAS)
    const saved = { ...EMPTY, applications: [app] }
    expect(openedFor(app, listings('boston'))).toHaveLength(0)
    expect(openedFor(app, listings('philly'))).toHaveLength(1)
    expect(dueItems(saved, CHRISTMAS, listings('philly')).map((i) => [i.kind, i.label])).toEqual([
      ['opened', 'Now open: 1 opening'],
    ])
    expect(dueCount(saved, CHRISTMAS, listings('philly'))).toBe(1)
    expect(dueCount(saved, CHRISTMAS, listings('boston'))).toBe(0)
  })

  it('know an employer someone has already applied to, by its name', () => {
    const apps = [
      newApplication({ company: 'acorn inc.', stage: 'applied' }),
      newApplication({ company: 'Birch Labs' }),
      newApplication({ company: 'Someone Else', stage: 'applied' }),
    ]
    const found = appliedTo(apps, [acorn!.employer, birch!.employer])
    expect([...found.keys()]).toEqual(['acorn'])
  })
})
