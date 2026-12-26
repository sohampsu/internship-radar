import { jobKey, safeLink } from '../lib/jobKey'
import { sizeGroup } from '../lib/labels'
import { roleLabeler, type RoleRules } from '../lib/roles'
import type {
  Company,
  CompanyFile,
  Employer,
  ExpectedData,
  ExpectedFile,
  LocalEmployer,
  PinnedPlace,
  PlaceFile,
  Posting,
  PostingFile,
  RadarData,
  StatusFile,
} from './types'

const BASE = `${import.meta.env.BASE_URL}data/`

async function read<T>(name: string): Promise<T> {
  const response = await fetch(BASE + name)
  if (!response.ok) throw new Error(`${name} answered ${response.status}`)
  return (await response.json()) as T
}

/** Join the files into the records the app uses. Anything pointing nowhere is left out. */
export function join(
  postings: PostingFile[],
  companyFiles: CompanyFile[],
  placeFiles: PlaceFile[],
  status: StatusFile,
  local: LocalEmployer[] = [],
): RadarData {
  const companies = new Map<string, Company>(
    companyFiles.map((c) => [c.id, { ...c, size: sizeGroup(c.size_range) }]),
  )
  const places = new Map(placeFiles.map((p) => [p.id, p]))
  const joined: Posting[] = []
  for (const p of postings) {
    const company = companies.get(p.company)
    const links = p.links.filter((link) => safeLink(link))
    if (!company || !links.length) continue
    joined.push({
      id: p.id,
      title: p.title,
      company,
      places: p.places.flatMap((id) => places.get(id) ?? []),
      roles: p.roles,
      degrees: p.degrees ?? [],
      posted: p.posted,
      links,
      keys: links.flatMap((link) => jobKey(link) ?? []),
      mode: p.mode,
      pay: p.pay,
      season: p.season,
      text: `${p.title} ${company.name}`.toLowerCase(),
    })
  }
  return {
    postings: joined,
    byId: new Map(joined.map((p) => [p.id, p])),
    byKey: new Map(joined.flatMap((p) => p.keys.map((key) => [key, p] as const))),
    companies,
    places,
    local,
    status,
  }
}

export async function loadData(): Promise<RadarData> {
  return join(
    ...(await Promise.all([
      read<PostingFile[]>('postings.json'),
      read<CompanyFile[]>('companies.json'),
      read<PlaceFile[]>('locations.json'),
      read<StatusFile>('status.json'),
      read<LocalEmployer[]>('local.json'),
    ])),
  )
}

/** The words that decide a role type, for applications that aren't in the listings. */
export const loadRoles = () => read<RoleRules>('roles.json').then(roleLabeler)

export function joinExpected(file: ExpectedFile): ExpectedData {
  const places = new Map(file.places.map((p) => [p.id, p as PinnedPlace]))
  const employers = new Map<string, Employer>(
    file.companies.map(({ page, ...company }) => [
      company.id,
      {
        company: { ...company, size: sizeGroup(company.size_range) },
        page: safeLink(page),
        openings: [],
      },
    ]),
  )
  for (const { company, places: ids, ...opening } of file.openings)
    employers
      .get(company)
      ?.openings.push({ ...opening, places: ids.flatMap((id) => places.get(id) ?? []) })
  return { employers, returned: file.due ? file.back / file.due : null }
}

let expected: Promise<ExpectedData> | undefined

/** Who hasn't opened yet. Loaded after the openings, since not everyone looks at it. */
export function loadExpected(): Promise<ExpectedData> {
  expected ??= read<ExpectedFile>('expected.json')
    .then(joinExpected)
    .catch((error) => {
      expected = undefined
      throw error
    })
  return expected
}

let closed: Promise<Map<string, number>> | undefined

/** Job IDs that have closed, with the time each closed. Only the tracker needs these. */
export function loadClosed(): Promise<Map<string, number>> {
  closed ??= read<Record<string, number>>('closed.json')
    .then((rows) => new Map(Object.entries(rows)))
    .catch(() => {
      closed = undefined
      return new Map<string, number>()
    })
  return closed
}
