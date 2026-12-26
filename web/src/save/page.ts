import { safeLink } from '../lib/jobKey'
import { jobSite } from '../lib/jobSites'
import { stateCode } from '../lib/places'

/** What the save button found on a page. A person checks it before it's added. */
export interface SavedPage {
  link: string
  company?: string
  title?: string
  place?: string
  /** Text they had selected on the page. */
  notes?: string
  /** The job site it was on, unless it was the employer's own. */
  foundOn?: string
}

/** Read what the save button put in the address. Returns null when there's no link to a page. */
export function readPage(query: string): SavedPage | null {
  const q = new URLSearchParams(query)
  const read = (name: string) => tidy(q.get(name) ?? '') || undefined
  const link = safeLink(q.get('u') ?? '')
  if (!link) return null
  const foundOn = jobSite(link)
  const heading = read('t') ?? ''
  // A job site's search page is titled after the search: "Data Intern jobs in Exton | LinkedIn".
  const seen = foundOn && /\bjobs\b/i.test(heading) ? {} : fromTitle(heading)
  const place = read('p') ?? seen.place
  return {
    link: ownPage(link),
    company: read('c')?.replace(/^\d{3,} /, '') ?? seen.company,
    title: read('r') ?? seen.title,
    place: place && tidyPlace(place),
    notes: (q.get('n') ?? '').trim() || undefined,
    foundOn,
  }
}

/** Undo codes such as "&amp;", and squeeze runs of spaces. */
function tidy(text: string): string {
  const plain = new DOMParser().parseFromString(text, 'text/html').documentElement.textContent
  return (plain ?? '').replace(/\s+/g, ' ').trim()
}

/** Search pages show a job beside the results. Link to the job instead. */
function ownPage(link: string): string {
  const url = new URL(link)
  const job = url.searchParams.get('currentJobId')
  if (job && jobSite(link) === 'LinkedIn') return `https://www.linkedin.com/jobs/view/${job}/`
  const shown = url.searchParams.get('vjk')
  return shown && jobSite(link) === 'Indeed' ? `${url.origin}/viewjob?jk=${shown}` : link
}

const ROLE =
  /\b(intern(ship)?s?|co-?ops?|engineer(ing)?|developer|analyst|scientist|researcher|designer|manager|associate|assistant|specialist|technician|programmer|trainee|fellow)\b/i
const NOT_THE_JOB =
  /^(linkedin|handshake|indeed(\.com)?|glassdoor|ziprecruiter|simplify|(our )?(careers?|jobs?)( (site|page|details|opportunities|search|at .+))?)$/i

interface Seen {
  title?: string
  company?: string
  place?: string
}

/**
 * Work out the job from a page's title. These are the wordings that hiring sites use:
 *
 *   Acorn hiring Data Intern in Exton, Pennsylvania, United States | LinkedIn
 *   Data Intern | Acorn | Handshake
 *   Data Intern - Exton, PA - Indeed.com
 *   Job Application for Data Intern at Acorn
 *   Data Intern @ Acorn
 *   Acorn - Data Intern
 */
function fromTitle(text: string): Seen {
  // A number in front counts unread messages.
  const all = text.replace(/^\(\d+\+?\) /, '')
  const hiring = all.match(/^(.+?) hiring (.+) in ([^|]+?)(?: \|.*)?$/i)
  if (hiring) return { company: hiring[1], title: hiring[2], place: hiring[3] }
  const at = all.match(/^Job Application for (.+) at (.+)$/i) ?? all.match(/^(.+) @ (.+)$/)
  if (at) return { title: at[1], company: at[2] }

  const bars = all.split(' | ')
  const parts = (bars.length > 1 ? bars : all.split(/ [-–—] /)).filter((p) => !NOT_THE_JOB.test(p))
  const place = parts.find(stateIn)
  const [first = '', ...others] = parts.filter((part) => part !== place)
  const rest = others.join(' - ')
  if (rest && ROLE.test(rest) && !ROLE.test(first)) return { company: first, title: rest, place }
  // After a bar comes the employer. After a dash it's as likely to be a team, so it isn't split.
  if (rest && bars.length > 1) return { title: first, company: employer(rest), place }
  return { title: rest ? `${first} - ${rest}` : first || undefined, place }
}

const employer = (name: string) => name.replace(/ (careers?|jobs?)$/i, '')

/** "PA" from "Exton, PA 19341" or "Exton, Pennsylvania, United States". */
function stateIn(place: string): string | undefined {
  const [, region] =
    place.match(/^[^,|]+, ([A-Za-z .]+?)(?: \d{5}(?:-\d{4})?)?(?:, (?:USA?|United States).*)?$/) ??
    []
  return region && stateCode(region)
}

const tidyPlace = (place: string) => {
  const state = stateIn(place)
  return state ? `${place.split(',')[0]!.trim()}, ${state}` : place.replace(/,\s*$/, '')
}
