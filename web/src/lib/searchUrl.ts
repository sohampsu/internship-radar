import type { Degree, Role, SizeGroup, WorkMode } from '../data/types'
import { SORTS, type Box, type Search, type Sort } from './filters'
import { DEGREES, MODES, ROLES, SIZES } from './labels'
import { DEFAULT_START } from './places'

export const DEFAULT_SEARCH: Search = {
  start: DEFAULT_START,
  miles: 30,
  text: '',
  roles: [],
  sizes: [],
  modes: [],
  days: null,
  degree: "Bachelor's",
  sort: 'near',
  hideApplied: false,
  statedOnly: false,
  box: null,
}

const list = <T extends string>(value: string | null, allowed: object): T[] =>
  (value ?? '').split(' ').filter((item): item is T => Object.hasOwn(allowed, item))

/** Write a search as a short, readable address. Defaults are left out. */
export function toQuery(search: Search): string {
  const q = new URLSearchParams()
  const { start } = search
  if (start.label !== DEFAULT_START.label) {
    q.set('near', start.label)
    q.set('at', `${start.lat.toFixed(3)},${start.lng.toFixed(3)}`)
  }
  if (search.miles !== DEFAULT_SEARCH.miles) q.set('miles', String(search.miles ?? 'any'))
  if (search.text) q.set('q', search.text)
  if (search.roles.length) q.set('role', search.roles.join(' '))
  if (search.sizes.length) q.set('size', search.sizes.join(' '))
  if (search.modes.length) q.set('mode', search.modes.join(' '))
  if (search.days) q.set('days', String(search.days))
  if (search.degree !== DEFAULT_SEARCH.degree) q.set('degree', search.degree ?? 'any')
  if (search.sort !== DEFAULT_SEARCH.sort) q.set('sort', search.sort)
  if (search.hideApplied) q.set('applied', 'hide')
  if (search.statedOnly) q.set('season', 'stated')
  if (search.box) q.set('box', search.box.map((n) => n.toFixed(3)).join(','))
  return q.toString()
}

/** Read an address back. Anything missing or malformed falls back to the default. */
export function fromQuery(query: string): Search {
  const q = new URLSearchParams(query)
  const search: Search = { ...DEFAULT_SEARCH }

  const [lat, lng] = (q.get('at') ?? '').split(',').map(Number)
  const label = q.get('near')
  if (label && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat!) <= 90)
    search.start = { label: label.slice(0, 60), lat: lat!, lng: lng! }

  const miles = q.get('miles')
  if (miles === 'any') search.miles = null
  else if (Number(miles) >= 1 && Number(miles) <= 500) search.miles = Math.round(Number(miles))

  search.text = (q.get('q') ?? '').slice(0, 80)
  search.roles = list<Role>(q.get('role'), ROLES)
  search.sizes = list<SizeGroup>(q.get('size'), SIZES)
  search.modes = list<WorkMode | 'unstated'>(q.get('mode'), MODES)
  if (Number(q.get('days')) > 0) search.days = Math.min(365, Math.round(Number(q.get('days'))))
  const degree = q.get('degree')
  if (degree === 'any') search.degree = null
  else if (DEGREES.includes(degree as Degree)) search.degree = degree as Degree
  const sort = q.get('sort')
  if (sort && Object.hasOwn(SORTS, sort)) search.sort = sort as Sort
  search.hideApplied = q.get('applied') === 'hide'
  search.statedOnly = q.get('season') === 'stated'
  const box = (q.get('box') ?? '').split(',').map(Number)
  if (box.length === 4 && box.every(Number.isFinite)) search.box = box as Box
  return search
}

/** Filters a person has turned on, not counting the place and distance. */
export function activeFilters(search: Search): number {
  return (
    Number(search.roles.length > 0) +
    Number(search.sizes.length > 0) +
    Number(search.modes.length > 0) +
    Number(search.days !== null) +
    Number(search.degree !== null) +
    Number(search.hideApplied) +
    Number(search.statedOnly)
  )
}
