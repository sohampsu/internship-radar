/** Sites that list many employers' jobs, so their own name is never the employer's. */
const JOB_SITES: [name: string, host: RegExp][] = [
  ['LinkedIn', /(^|\.)linkedin\.com$/],
  ['Handshake', /(^|\.)joinhandshake\.com$/],
  ['Indeed', /(^|\.)indeed\.[a-z.]+$/],
  ['Glassdoor', /(^|\.)glassdoor\.[a-z.]+$/],
  ['ZipRecruiter', /(^|\.)ziprecruiter\.com$/],
  ['Simplify', /(^|\.)simplify\.jobs$/],
  ['Wellfound', /(^|\.)wellfound\.com$/],
  ['Built In', /(^|\.)builtin[a-z]*\.(com|org)$/],
  ['RippleMatch', /(^|\.)ripplematch\.com$/],
]

/** The job site a link is on, or undefined for an employer's own hiring page. */
export function jobSite(link: string): string | undefined {
  try {
    const { hostname } = new URL(link)
    return JOB_SITES.find(([, host]) => host.test(hostname.toLowerCase()))?.[0]
  } catch {
    return undefined
  }
}
