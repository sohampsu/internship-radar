import { describe, expect, it } from 'vitest'
import { join } from '../data/load'
import type { PostingFile, StatusFile } from '../data/types'
import { NOBODY, nextUseful, run, type Mine, type Search } from './filters'
import { milesBetween, pointAt, ringBounds } from './geo'
import { DEFAULT_SEARCH, fromQuery, toQuery } from './searchUrl'

const NOW = Date.UTC(2026, 11, 22)
const status = {} as StatusFile

const posting = (id: string, extra: Partial<PostingFile> = {}): PostingFile => ({
  id,
  title: 'Software Engineer Intern',
  company: 'big',
  places: ['wilmington'],
  roles: ['software'],
  posted: NOW / 1000 - 3 * 86_400,
  links: [`https://example.com/jobs/${id}`],
  ...extra,
})

const data = join(
  [
    posting('near'),
    posting('tiny', { company: 'tiny', places: ['philadelphia'], roles: ['ai_data', 'software'] }),
    posting('far', { places: ['boston'] }),
    posting('both', { places: ['boston', 'philadelphia'], title: 'Data Intern' }),
    posting('remote', { places: ['remote'] }),
    posting('state', { places: ['pa'] }),
    posting('phd', { degrees: ['PhD'] }),
    posting('old', { posted: NOW / 1000 - 90 * 86_400, season: 'assumed' }),
    posting('orphan', { company: 'missing' }),
    posting('bad', { links: ['javascript:alert(1)'] }),
  ],
  [
    { id: 'big', name: 'Big Rail', size_range: '10001+' },
    { id: 'tiny', name: 'Tiny Labs', size_range: '11-50' },
  ],
  [
    { id: 'wilmington', label: 'Wilmington, DE', lat: 39.746, lng: -75.547, precision: 'city' },
    { id: 'philadelphia', label: 'Philadelphia, PA', lat: 39.952, lng: -75.165, precision: 'city' },
    { id: 'boston', label: 'Boston, MA', lat: 42.36, lng: -71.06, precision: 'city' },
    { id: 'remote', label: 'Remote in the US', precision: 'remote' },
    { id: 'pa', label: 'Pennsylvania', region: 'PA', precision: 'region' },
  ],
  status,
)

const ids = (hits: { posting: { id: string } }[]) => hits.map((h) => h.posting.id)
const search = (extra: Partial<Search>): Search => ({ ...DEFAULT_SEARCH, ...extra })
const find = (extra: Partial<Search> = {}, mine: Mine = NOBODY) =>
  run(data.postings, search(extra), mine, NOW)

describe('distance', () => {
  it('matches known distances', () => {
    const philadelphia = { lat: 39.9526, lng: -75.1652 }
    const boston = { lat: 42.3601, lng: -71.0589 }
    expect(milesBetween(philadelphia, boston)).toBeCloseTo(271, 0)
    expect(milesBetween(philadelphia, philadelphia)).toBe(0)
  })

  it('draws a ring that is the right distance away', () => {
    const start = DEFAULT_SEARCH.start
    for (const bearing of [0, 90, 200])
      expect(milesBetween(start, pointAt(start, 30, bearing))).toBeCloseTo(30, 6)
    const [w, s, e, n] = ringBounds(start, 30)
    expect(w).toBeLessThan(start.lng)
    expect(n).toBeGreaterThan(s)
    expect(e).toBeGreaterThan(w)
  })
})

describe('search', () => {
  it('drops records that point nowhere or carry an unsafe link', () => {
    expect(data.byId.has('orphan')).toBe(false)
    expect(data.byId.has('bad')).toBe(false)
  })

  it('splits results by what is known about the place', () => {
    const results = find()
    expect(ids(results.inside)).toEqual(['near', 'old', 'both', 'tiny'])
    expect(ids(results.outside)).toEqual(['far'])
    expect(ids(results.remote)).toEqual(['remote'])
    expect(ids(results.unclear)).toEqual(['state'])
  })

  it('uses the closest office of a posting with several', () => {
    const both = find().inside.find((h) => h.posting.id === 'both')!
    expect(both.nearest?.label).toBe('Philadelphia, PA')
    expect(both.miles).toBeLessThan(20)
  })

  it('filters by role, size, mode, date, degree and text', () => {
    expect(ids(find({ roles: ['ai_data'] }).inside)).toEqual(['tiny'])
    expect(ids(find({ sizes: ['startup'] }).inside)).toEqual(['tiny'])
    expect(ids(find({ modes: ['remote'] }).remote)).toEqual(['remote'])
    expect(ids(find({ days: 7 }).inside)).not.toContain('old')
    expect(ids(find({ degree: 'PhD' }).inside)).toContain('phd')
    expect(ids(find({ text: 'data rail' }).inside)).toEqual(['both'])
  })

  it('can leave out openings that do not name a season', () => {
    expect(ids(find().inside)).toContain('old')
    expect(ids(find({ statedOnly: true }).inside)).toEqual(['near', 'both', 'tiny'])
  })

  it('lists a whole map view when asked, whatever the distance', () => {
    expect(ids(find({ box: [-72, 42, -70, 43] }).inside).sort()).toEqual(['both', 'far'])
  })

  it('respects hidden and followed companies', () => {
    const hidden = { ...NOBODY, hiddenCompanies: new Set(['tiny']), hiddenWords: ['data'] }
    expect(ids(find({}, hidden).inside)).toEqual(['near', 'old'])
    expect(find({}, hidden).hidden).toBe(2)
    expect(ids(find({}, { ...NOBODY, following: new Set(['big']) }).inside)).toContain('far')
  })

  it('suggests the next distance that would show something', () => {
    const empty = find({ miles: 5 })
    expect(empty.inside).toHaveLength(0)
    expect(nextUseful(empty.outside, 5)).toEqual({ miles: 15, count: 2 })
    expect(nextUseful(find({ miles: null }).outside, null)).toBeNull()
  })
})

describe('shareable address', () => {
  it('leaves the default search blank', () => {
    expect(toQuery(DEFAULT_SEARCH)).toBe('')
    expect(fromQuery('')).toEqual(DEFAULT_SEARCH)
  })

  it('survives a round trip', () => {
    const full = search({
      start: { label: 'Boston, MA', lat: 42.36, lng: -71.06 },
      miles: null,
      text: 'c++ & rust',
      roles: ['software', 'quant'],
      sizes: ['startup', 'unknown'],
      modes: ['unstated'],
      days: 14,
      degree: null,
      sort: 'small',
      hideApplied: true,
      statedOnly: true,
      box: [-72, 42, -70, 43],
    })
    expect(fromQuery(toQuery(full))).toEqual(full)
  })

  it('ignores nonsense', () => {
    const odd =
      'miles=-4&role=wizard&sort=toString&at=x,y&near=Nowhere&box=1,2&days=abc&size=constructor'
    expect(fromQuery(odd)).toEqual(DEFAULT_SEARCH)
  })
})
