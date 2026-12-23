import { today } from '../lib/dates'

/** Read comma- or tab-separated text into rows of cells, including quoted cells. */
export function parseTable(text: string): string[][] {
  const first = text.slice(0, text.search(/\r?\n|$/))
  const gap = first.includes('\t') ? '\t' : !first.includes(',') && first.includes(';') ? ';' : ','
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const source = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"' && cell.trim() === '') {
      quoted = true
      cell = ''
    } else if (c === gap) {
      row.push(cell)
      cell = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i++
      rows.push([...row, cell])
      row = []
      cell = ''
    } else cell += c
  }
  if (cell || row.length) rows.push([...row, cell])
  return rows.map((cells) => cells.map((value) => value.trim()))
}

/** Write rows as CSV. A cell can't start a formula when the file is opened in a spreadsheet. */
export function writeTable(rows: (string | number | undefined)[][]): string {
  const cell = (value: string | number | undefined) => {
    let text = String(value ?? '')
    if (/^[=+@\t\r]/.test(text) || /^-(?!\d)/.test(text)) text = `'${text}`
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
  }
  return rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
}

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')

/**
 * Read a date the way people type them: 2026-10-28, 10/28, 10/28/26, Oct 28, 28 Oct 2026.
 * One without a year is the most recent such day, because a sheet records what has happened.
 */
export function readDay(text: string, now = today()): string | null {
  const t = text.trim().toLowerCase()
  let y: number | undefined
  let m: number
  let d: number
  let found: RegExpMatchArray | null
  if ((found = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)))
    [y, m, d] = [Number(found[1]), Number(found[2]), Number(found[3])]
  else if ((found = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?(?!\d)/)))
    [m, d, y] = [Number(found[1]), Number(found[2]), found[3] ? Number(found[3]) : undefined]
  else if ((found = t.match(/^([a-z]{3})[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?(?!\d)/)))
    [m, d, y] = [
      MONTHS.indexOf(found[1]!) + 1,
      Number(found[2]),
      found[3] ? Number(found[3]) : undefined,
    ]
  else if ((found = t.match(/^(\d{1,2}) ([a-z]{3})[a-z]*\.?(?: (\d{4}))?(?!\d)/)))
    [d, m, y] = [
      Number(found[1]),
      MONTHS.indexOf(found[2]!) + 1,
      found[3] ? Number(found[3]) : undefined,
    ]
  else return null

  if (m < 1 || m > 12 || d < 1 || d > new Date(2000, m, 0).getDate()) return null
  const write = (year: number) =>
    `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  if (y !== undefined) return write(y < 100 ? 2000 + y : y)
  const year = Number(now.slice(0, 4))
  return write(year) <= now ? write(year) : write(year - 1)
}

export type Field =
  | 'company'
  | 'title'
  | 'place'
  | 'status'
  | 'link'
  | 'notes'
  | 'applied'
  | 'due'
  | 'resume'
  | 'contact'

export interface Columns {
  /** Which columns hold each field. More than one column can hold a status or notes. */
  use: Partial<Record<Field, number[]>>
  /** The row the headings are on, or -1 when there are none. */
  headings: number
  unused: number[]
}

const HEADINGS: [Field, RegExp][] = [
  ['due', /deadline|due|close(s|d)? on|apply by/],
  ['applied', /(date|day|when).*(appl|submit)|(appl|submit).*(date|on\b)|^date$|^applied$/],
  ['link', /link|url|website|apply here/],
  ['resume', /resume|résumé|\bcv\b/],
  ['contact', /contact|recruiter|referr/],
  ['notes', /note|comment|detail|remark/],
  ['status', /^(status|stage|state|result|outcome|response|progress)/],
  ['company', /compan|employer|organi[sz]ation|^firm/],
  ['title', /title|role|position|program|^job/],
  ['place', /location|city|place|where|office/],
]

const STATUS =
  /^(applied|waiting|rejected|interview\w*|offer\w*|saved|submitted|pending|withdrawn)$/i

/** Work out what each column holds, from its heading or, failing that, from what's in it. */
export function guessColumns(rows: string[][]): Columns {
  const width = Math.max(0, ...rows.map((row) => row.length))
  const meaning = (text: string) => {
    const t = text.toLowerCase().trim()
    return t.length > 40 ? undefined : HEADINGS.find(([, words]) => words.test(t))?.[0]
  }
  const headings = rows
    .slice(0, 5)
    .findIndex((row) => new Set(row.map(meaning).filter(Boolean)).size >= 2)
  const body = rows.slice(headings + 1)
  const use: Columns['use'] = {}
  const unused: number[] = []
  const share = (column: number, test: (text: string) => boolean) => {
    const filled = body.map((row) => row[column] ?? '').filter(Boolean)
    return filled.length ? filled.filter(test).length / filled.length : 0
  }
  const add = (field: Field, column: number) => (use[field] ??= []).push(column)

  for (let column = 0; column < width; column++) {
    const heading = headings >= 0 ? (rows[headings]![column] ?? '') : ''
    const field = heading ? meaning(heading) : undefined
    if (field) add(field, column)
    else if (heading || !body.some((row) => row[column])) unused.push(column)
    else if (share(column, (t) => /^https?:\/\//.test(t)) > 0.6) add('link', column)
    else if (share(column, (t) => STATUS.test(t)) > 0.6) add('status', column)
    else if (share(column, (t) => /, [A-Z]{2}$/.test(t)) > 0.6) add('place', column)
    else if (headings >= 0) add('notes', column)
    else if (!use.company) add('company', column)
    else if (!use.title) add('title', column)
    else add('notes', column)
  }
  return { use, headings, unused }
}
