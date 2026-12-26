import type { Company, RadarData } from '../data/types'
import { jobKey, safeLink } from '../lib/jobKey'
import { jobSite } from '../lib/jobSites'
import { nearestTo } from '../lib/filters'
import type { Start } from '../lib/places'
import { newApplication, type Application } from './model'

/** Hiring sites where the employer's name is the first part of the address after the "/". */
const NAME_IN_PATH =
  /(?:^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|smartrecruiters\.com|rippling\.com|workable\.com|jobvite\.com|breezy\.hr)$/
/** Hiring sites where it's the first part of the host: "acme.wd5.myworkdayjobs.com". */
const NAME_IN_HOST =
  /\.(?:wd\d+\.)?(myworkdayjobs\.com|myworkdaysite\.com|icims\.com|taleo\.net|oraclecloud\.com|bamboohr\.com|breezy\.hr|ultipro\.com|successfactors\.com|eightfold\.ai|applytojob\.com|recruitee\.com|teamtailor\.com)$/

/** The short name an employer uses in the address of its hiring page. */
export function employerIn(link: string): string | null {
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return null
  }
  if (jobSite(link)) return null
  const host = url.hostname.toLowerCase().replace(/^www\./, '')
  if (NAME_IN_PATH.test(host) && !NAME_IN_HOST.test(host)) {
    const name = url.pathname.split('/').find((part) => part && part !== 'embed')
    return name ? name.toLowerCase() : null
  }
  if (NAME_IN_HOST.test(host))
    return host.split('.')[0]!.replace(/^(careers?|jobs?|uscareers|external|apply)-/, '')
  const parts = host.split('.')
  return parts.at(-2) ?? null
}

let known: { data: RadarData; companies: Map<string, Company> } | undefined

/** Which company uses each short name, learned from every link in the listings. */
function employers(data: RadarData): Map<string, Company> {
  if (known?.data !== data) {
    const companies = new Map<string, Company>()
    for (const posting of data.postings)
      for (const link of posting.links) {
        const name = employerIn(link)
        if (name && !companies.has(name)) companies.set(name, posting.company)
      }
    known = { data, companies }
  }
  return known.companies
}

export interface Found {
  app: Partial<Application> & { company: string }
  /** True when the listings have this exact job. */
  listed: boolean
}

/** Work out what a pasted link points to, without opening it. */
export function fromLink(text: string, data: RadarData, start: Start): Found | null {
  const link = safeLink(text)
  if (!link) return null
  const key = jobKey(link) ?? undefined
  const posting = key ? data.byKey.get(key) : undefined
  if (posting) {
    const { nearest } = nearestTo(posting, start)
    return {
      listed: true,
      app: {
        company: posting.company.name,
        companyId: posting.company.id,
        title: posting.title,
        place: nearest?.label ?? posting.places[0]?.label ?? '',
        lat: nearest?.lat,
        lng: nearest?.lng,
        link,
        key,
        foundOn: 'Internship Radar',
      },
    }
  }
  const foundOn = jobSite(link)
  const name = employerIn(link)
  if (!name) return { listed: false, app: { company: '', link, key, foundOn } }
  const company = employers(data).get(name)
  return {
    listed: false,
    app: {
      company: company?.name ?? name.replace(/^\w/, (c) => c.toUpperCase()),
      companyId: company?.id,
      link,
      key,
    },
  }
}

export const applicationFrom = (found: Found['app'], day: string): Application =>
  newApplication(found, day)
