/**
 * Works out which job a link points to, so an imported application finds its posting.
 *
 * This must agree with `job_key` in pipeline/clean.py. Both are tested against
 * tests/fixtures/job_keys.json.
 */
const ID_PARAMS = [
  'opportunityid',
  'jobid',
  'job_id',
  'job',
  'jid',
  'req',
  'reqid',
  'rid',
  'showjob',
  'requisitionid',
  'career_job_req_id',
  'joblistingid',
  'jk',
  'id',
]
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const WORKDAY_REQ = /_([A-Za-z]{0,10}[-_ ]?\d[\w-]*)$/
const WORKDAY_COPY = /^(.*\d{3,}.*?)-\d{1,2}$/
const FORM_SUFFIX = /\/(apply|application|login)\/?$/i

/** Returns null when the text isn't a web link. */
export function jobKey(link: string): string | null {
  let url: URL
  try {
    url = new URL(link.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null

  const host = url.hostname.toLowerCase().replace(/^www\./, '')
  const path = safeDecode(url.pathname)
  const query = new Map([...url.searchParams].map(([k, v]) => [k.toLowerCase(), v]))
  const segments = path.split('/').filter(Boolean)
  const find = (pattern: RegExp) => path.match(pattern)?.[1]

  const greenhouse =
    query.get('gh_jid') ??
    (host.endsWith('greenhouse.io') ? (query.get('token') ?? find(/\/jobs\/(\d+)/)) : undefined)
  if (greenhouse) return `greenhouse:${greenhouse}`

  for (const [name, domain] of [
    ['lever', 'lever.co'],
    ['ashby', 'ashbyhq.com'],
  ] as const) {
    const id = host.endsWith(domain) && path.match(UUID)?.[0]
    if (id) return `${name}:${id.toLowerCase()}`
  }

  if (host.endsWith('myworkdayjobs.com') || host.endsWith('myworkdaysite.com')) {
    let tenant = host.split('.')[0] ?? ''
    const site = segments.indexOf('recruiting')
    if (host.endsWith('myworkdaysite.com') && site >= 0) tenant = segments[site + 1] ?? tenant
    const last = path.replace(FORM_SUFFIX, '').replace(/\/$/, '').split('/').at(-1) ?? ''
    const req = last.match(WORKDAY_REQ)?.[1]
    if (req)
      return `workday:${tenant.toLowerCase()}:${req.replace(WORKDAY_COPY, '$1').toLowerCase()}`
  }

  const icims = host.endsWith('icims.com') && find(/\/jobs\/(\d+)/)
  if (icims) return `icims:${host.replace(/\.icims\.com$/, '')}:${icims}`
  const oracle = host.endsWith('oraclecloud.com') && find(/\/job\/(\w+)/)
  if (oracle) return `oracle:${host.split('.')[0]}:${oracle.toLowerCase()}`
  const smart = host.endsWith('smartrecruiters.com') && find(/\/(\d{9,})/)
  if (smart) return `smartrecruiters:${smart}`
  // Its search page names the job that's open beside the results.
  const linkedin =
    host.endsWith('linkedin.com') && (find(/\/view\/(?:.*-)?(\d{6,})/) ?? query.get('currentjobid'))
  if (linkedin) return `linkedin:${linkedin}`
  const handshake = host.endsWith('joinhandshake.com') && find(/\/job[a-z-]*\/(\d{5,})/)
  if (handshake) return `handshake:${handshake}`

  const where = path.replace(FORM_SUFFIX, '').replace(/\/+$/, '').toLowerCase()
  const ids = ID_PARAMS.filter((k) => query.has(k)).map(
    (k) => `${k}=${query.get(k)!.toLowerCase()}`,
  )
  return `web:${host}${where}${ids.length ? `?${ids.join('&')}` : ''}`
}

/** Only ever put a real web address in a link, whatever a file says. */
export function safeLink(link: string | undefined): string | undefined {
  return link && /^https?:\/\//i.test(link.trim()) ? link.trim() : undefined
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}
