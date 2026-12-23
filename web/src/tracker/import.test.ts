import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { join } from '../data/load'
import type { RadarData } from '../data/types'
import { companyFinder, slips } from '../lib/companies'
import { DEFAULT_START } from '../lib/places'
import { applyRows, readNote, readSheet, stageFrom, type ImportRow } from './importSheet'
import { guessColumns, parseTable, readDay, writeTable } from './sheet'

const NOW = '2026-12-22'
// Every company and row here is made up.
const SAMPLE = readFileSync('tests/fixtures/sample-applications.csv', 'utf8')
const TOWNS: Record<string, string> = {
  b: 'Boston|MA|42.358|-71.06',
  m: 'Madison|WI|43.073|-89.401\nMedia|PA|39.917|-75.388',
  w: 'West Bend|WI|43.425|-88.183',
  a: 'Atlanta|GA|33.749|-84.388',
}

let data: RadarData
beforeAll(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    const letter = url.match(/places\/(\w)\.txt/)?.[1] ?? ''
    return new Response(TOWNS[letter] ?? '')
  })
  data = join(
    [
      {
        id: 'p1',
        title: 'Software Engineer Intern',
        company: 'northwind-robotics',
        places: ['media-pa'],
        roles: ['software'],
        posted: 1_790_000_000,
        links: ['https://boards.greenhouse.io/northwind/jobs/4400001'],
      },
    ],
    [
      { id: 'northwind-robotics', name: 'Northwind Robotics' },
      { id: 'contoso-health', name: 'Contoso Health' },
    ],
    [{ id: 'media-pa', label: 'Media, PA', precision: 'city', lat: 39.917, lng: -75.388 }],
    {} as never,
  )
})

const read = (existing: ImportRow['app'][] = []) =>
  readSheet(parseTable(SAMPLE), { data, start: DEFAULT_START, existing, now: NOW })

describe('reading tables', () => {
  test('quoted cells can hold commas, quotes and line breaks', () => {
    expect(parseTable('a,"b, ""c""\nd",e\r\nf,g,h')).toEqual([
      ['a', 'b, "c"\nd', 'e'],
      ['f', 'g', 'h'],
    ])
  })

  test('cells copied from a spreadsheet are separated by tabs', () => {
    expect(parseTable('Company\tRole, title\nA\tB')).toEqual([
      ['Company', 'Role, title'],
      ['A', 'B'],
    ])
  })

  test('what is written can be read back', () => {
    const rows = [['a, b', 'say "hi"', 'two\nlines', '-5', 'plain']]
    expect(parseTable(writeTable(rows))).toEqual(rows)
  })

  test('a cell never becomes a formula in someone’s spreadsheet', () => {
    expect(writeTable([['=HYPERLINK("x")', '+1', '@me']])).toBe(`"'=HYPERLINK(""x"")",'+1,'@me\r\n`)
  })

  test.each([
    ['2026-09-14', '2026-09-14'],
    ['9/14', '2026-09-14'],
    ['12/30', '2025-12-30'],
    ['1/5/27', '2027-01-05'],
    ['Sep 14', '2026-09-14'],
    ['October 3rd, 2026', '2026-10-03'],
    ['14 Sep 2026', '2026-09-14'],
    ['13/40', null],
    ['soon', null],
  ])('reads the date %s', (text, day) => expect(readDay(text, NOW)).toBe(day))
})

describe('columns', () => {
  test('are found by heading, and by what they hold when there is none', () => {
    const { use, headings, unused } = guessColumns(parseTable(SAMPLE))
    expect(headings).toBe(0)
    expect(use).toEqual({
      company: [0],
      title: [1],
      place: [2],
      status: [3, 4],
      link: [6],
      notes: [7],
    })
    expect(unused).toEqual([5])
  })

  test('work without any headings', () => {
    const rows = parseTable('Fabrikam\tData Intern\tBoston, MA\tApplied\thttps://example.com/1')
    expect(guessColumns(rows)).toMatchObject({
      headings: -1,
      use: { company: [0], title: [1], place: [2], status: [3], link: [4] },
    })
  })
})

describe('words and notes', () => {
  test.each([
    ['Applied', 'applied', undefined],
    ['Waiting', 'applied', undefined],
    ['Rejected', 'closed', 'rejected'],
    ['Interviewing', 'interview', undefined],
    ['OA sent', 'assessment', undefined],
    ['Offer!', 'offer', undefined],
    ['No response', 'closed', 'no_reply'],
    ['Not applied', 'saved', undefined],
  ])('“%s” means %s', (words, stage, reason) => {
    expect(stageFrom(words)).toEqual(reason ? { stage, reason } : { stage })
  })

  test('dates and loose ends come out of a note', () => {
    expect(readNote('Applied 9/14; rejected 9/25', 'closed', NOW)).toMatchObject({
      appliedOn: '2026-09-14',
      closedOn: '2026-09-25',
      toDo: [],
    })
    expect(readNote('Writing sample requested 10/19, not sent yet', 'interview', NOW).toDo).toEqual(
      ['Writing sample requested 10/19, not sent yet'],
    )
    expect(readNote('Hiring manager called 11/9', 'interview', NOW).toDo).toEqual([])
  })
})

describe('companies', () => {
  const find = companyFinder(
    ['Proseware', 'Davidsen', 'Woodgrove Financial Services', 'The Lucerne Group'].map((name) => ({
      id: name,
      name,
      size: 'unknown',
    })),
  )
  test.each([
    ['proseware ', 'Proseware', true],
    ['Prosewrae', 'Proseware', false],
    ['Woodgrove', 'Woodgrove Financial Services', true],
    ['lucerne', 'The Lucerne Group', true],
  ])('%s is read as %s', (typed, name, sure) => {
    expect(find(typed)).toMatchObject({ company: { name }, sure })
  })
  test('a different company with a similar name is left alone', () => {
    expect(find('The Davidsons')).toBeNull()
    expect(find('Pro')).toBeNull()
  })
  test('two swapped letters count as one slip', () => expect(slips('wrae', 'ware', 2)).toBe(1))
})

describe('a whole sheet', () => {
  test('every row with anything in it is accounted for', async () => {
    const { rows } = await read()
    expect(rows.map((r) => [r.line, r.status])).toEqual([
      [2, 'new'],
      [3, 'repeat'],
      [4, 'new'],
      [5, 'new'],
      [6, 'new'],
      [7, 'new'],
      [8, 'new'],
      [10, 'empty'],
    ])
  })

  test('details land where they belong', async () => {
    const { rows } = await read()
    const by = (name: string) => rows.find((r) => r.app.company === name)!
    expect(by('Northwind Robotics').app).toMatchObject({
      companyId: 'northwind-robotics',
      stage: 'applied',
      lat: 39.917,
    })
    expect(by('Contoso Health')).toMatchObject({
      app: { stage: 'closed', closedReason: 'rejected' },
      remarks: ['Read “Contoso Helth” as Contoso Health'],
    })
    expect(by('Contoso Health').app.history).toEqual([
      { stage: 'applied', on: '' },
      { stage: 'interview', on: '' },
      { stage: 'closed', on: '2026-11-19' },
    ])
    expect(by('Fabrikam').app).toMatchObject({ stage: 'interview', lat: 42.358 })
    expect(by('Fabrikam').app.tasks.map((t) => t.label)).toEqual(['Essay from 9/21'])
    expect(by('Tailspin Toys').app).toMatchObject({ appliedOn: '2026-09-08' })
    expect(by('Tailspin Toys').app.tasks[0]!.label).toBe('Design quiz, last reminder 10/5')
    expect(by('Litware').remarks).toEqual(["Couldn't place “Atlantis, PA” on the map"])
    expect(by('Litware').app.interviews[0]).toMatchObject({
      on: '2026-10-06',
      format: 'Video interview',
    })
    expect(by('Wide World, Inc.').app.lat).toBe(43.425)
  })

  test('importing again adds nothing, and a new status moves the application', async () => {
    const first = applyRows((await read()).rows, [], NOW)
    expect(first).toHaveLength(6)
    first[0]!.notes = 'Written in the tracker'

    const again = await read(first)
    expect(again.rows.filter((r) => r.include)).toEqual([])

    const later = SAMPLE.replace('Media, PA",Applied,Waiting', 'Media, PA",Applied,Rejected')
    const { rows } = await readSheet(parseTable(later), {
      data,
      start: DEFAULT_START,
      existing: first,
      now: NOW,
    })
    expect(rows[0]).toMatchObject({ status: 'change', remarks: ['Moves from Applied to Closed'] })
    const after = applyRows(rows, first, NOW)
    expect(after).toHaveLength(6)
    expect(after.find((a) => a.id === first[0]!.id)).toMatchObject({
      stage: 'closed',
      notes: 'Written in the tracker',
    })
  })
})
