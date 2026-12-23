import type { RadarData } from '../data/types'
import { companyFinder } from '../lib/companies'
import { today } from '../lib/dates'
import { nearestTo } from '../lib/filters'
import { jobKey, safeLink } from '../lib/jobKey'
import { findTown, fold, stateCode, type Start } from '../lib/places'
import {
  moveTo,
  newApplication,
  newId,
  STAGES,
  type Application,
  type ClosedReason,
  type Stage,
} from './model'
import { guessColumns, readDay, type Columns, type Field } from './sheet'

export type RowStatus = 'new' | 'change' | 'same' | 'repeat' | 'empty'

export interface ImportRow {
  /** The row's number in the person's own sheet. */
  line: number
  status: RowStatus
  app: Application
  /** What was worked out or couldn't be, in plain words. */
  remarks: string[]
  /** The application already in the tracker that this row is about. */
  existing?: Application
  include: boolean
}

export interface SheetPreview {
  columns: Columns
  rows: ImportRow[]
}

/** The stage a sheet's own words describe. */
export function stageFrom(status: string): { stage: Stage; reason?: ClosedReason } | null {
  const t = status.toLowerCase()
  if (!t.trim()) return null
  if (/withdr[ae]w/.test(t)) return { stage: 'closed', reason: 'withdrawn' }
  if (/ghost|no (reply|response)/.test(t)) return { stage: 'closed', reason: 'no_reply' }
  if (/reject|declin|not selected|denied|turned down/.test(t))
    return { stage: 'closed', reason: 'rejected' }
  if (/position (filled|closed)|posting closed|cancell?ed/.test(t))
    return { stage: 'closed', reason: 'posting_closed' }
  if (/offer|accepted/.test(t)) return { stage: 'offer' }
  if (/interview|phone screen|onsite|final round/.test(t)) return { stage: 'interview' }
  if (/assess|\boa\b|hackerrank|codesignal|online test/.test(t)) return { stage: 'assessment' }
  if (/not applied|to apply|sav|wish|interested/.test(t)) return { stage: 'saved' }
  if (/appl|wait|submit|pending|review/.test(t)) return { stage: 'applied' }
  return null
}

const DATE = String.raw`(\d{1,2}/\d{1,2}(?:/\d{2,4})?)`
const UNFINISHED =
  /not (done|answered|finished|started|sent|submitted) yet|still to|to do\b|need(s|ed)? to|requested|asked for|\bdue\b/i

/** Pick dates and loose ends out of a note. The note itself is always kept word for word. */
export function readNote(note: string, stage: Stage, now = today()) {
  const day = (pattern: string) => {
    const found = note.match(new RegExp(String.raw`${pattern}\D{0,14}${DATE}`, 'i'))
    return found ? (readDay(found.at(-1)!, now) ?? undefined) : undefined
  }
  const appliedOn = day(String.raw`\bapplied`)
  const closedOn =
    stage === 'closed'
      ? day(String.raw`\b(?:rejected|closed|filled|declined|withdrew|not passed)`)
      : undefined

  // How far a closed application got before it closed.
  const reached: Stage | undefined =
    stage !== 'closed'
      ? undefined
      : /after\b.*\binterview|interviewed/i.test(note)
        ? 'interview'
        : /assessment|hackerrank|codesignal|\bquiz\b/i.test(note)
          ? 'assessment'
          : undefined

  const interviews: { on: string; format: string }[] = []
  const toDo: string[] = []
  for (const part of note.split(/;|\n/).map((text) => text.trim())) {
    const interview = part.match(new RegExp(String.raw`^((?:\w+ )?interview)\D{0,6}${DATE}`, 'i'))
    const on = interview && readDay(interview[2]!, now)
    if (interview && on) interviews.push({ on, format: capital(interview[1]!) })
    if (stage === 'closed' || !UNFINISHED.test(part)) continue
    toDo.push(
      capital(
        part
          .replace(/\s*\([^)]*\)\s*$/, '')
          .replace(/,?\s*not (done|answered|finished|started) yet/i, '')
          .replace(/,?\s*still to (finish|do|send)/i, '')
          .trim(),
      ),
    )
  }
  return { appliedOn, closedOn, reached, interviews, toDo: toDo.filter(Boolean) }
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

interface Context {
  data: RadarData
  start: Start
  existing: Application[]
  now?: string
}

/** Turn a sheet into applications, one result per row, so that nothing disappears quietly. */
export async function readSheet(table: string[][], context: Context): Promise<SheetPreview> {
  const { data, start, existing, now = today() } = context
  const columns = guessColumns(table)
  const findCompany = companyFinder(data.companies.values())
  const placeOf = placeReader(data)
  const rows: ImportRow[] = []

  for (let i = columns.headings + 1; i < table.length; i++) {
    const cells = table[i]!
    const get = (field: Field) =>
      (columns.use[field] ?? []).map((column) => cells[column] ?? '').filter(Boolean)
    const remarks: string[] = []
    const line = i + 1
    const typed = get('company')[0] ?? ''
    const link = safeLink(get('link')[0])
    if (!typed && !get('title')[0] && !link) {
      // Blank rows at the end of a sheet aren't worth mentioning.
      if (cells.some(Boolean))
        rows.push({
          line,
          status: 'empty',
          app: newApplication({ company: '' }, now),
          remarks: ['No company, role or link'],
          include: false,
        })
      continue
    }

    const key = link ? (jobKey(link) ?? undefined) : undefined
    const posting = key ? data.byKey.get(key) : undefined
    const match = findCompany(typed)
    const company = posting?.company ?? match?.company
    const name = company && (!match || match.company === company) ? company.name : typed
    if (match && !match.sure && !posting) remarks.push(`Read “${typed}” as ${name}`)

    let title = get('title')[0] ?? ''
    if (!title && posting) {
      title = posting.title
      remarks.push('Role filled in from its link')
    }
    let label = get('place')[0] ?? ''
    let spot: Pick<Application, 'lat' | 'lng'> = {}
    if (label) {
      const found = await placeOf(label)
      if (found) spot = { lat: found.lat, lng: found.lng }
      else if (!/remote|united states|^usa?$/i.test(label))
        remarks.push(`Couldn't place “${label}” on the map`)
    } else if (posting) {
      const { nearest } = nearestTo(posting, start)
      label = nearest?.label ?? posting.places[0]?.label ?? ''
      if (nearest) spot = { lat: nearest.lat, lng: nearest.lng }
      if (label) remarks.push('Place filled in from its link')
    }

    // A later status column is usually the newer news, so the furthest-along word wins.
    const statuses = get('status')
    const said = statuses.map(stageFrom).filter((s) => s !== null)
    const { stage, reason } = said.sort((a, b) => rank(b.stage) - rank(a.stage))[0] ?? {
      stage: 'saved' as const,
      reason: undefined,
    }
    if (!said.length)
      remarks.push(statuses.length ? `Didn't recognize “${statuses.join(', ')}”` : 'No status')

    const notes = [...get('notes'), ...get('contact')].join('\n')
    const read = readNote(notes, stage, now)
    const appliedOn = (get('applied')[0] && readDay(get('applied')[0]!, now)) || read.appliedOn
    const due = get('due')[0] && readDay(get('due')[0]!, now)

    let app = newApplication(
      {
        company: name,
        companyId: company?.id,
        title,
        place: label,
        ...spot,
        link,
        key,
        stage: stage === 'saved' ? 'saved' : 'applied',
        appliedOn: stage === 'saved' ? undefined : (appliedOn ?? undefined),
        notes: notes || undefined,
        resume: get('resume')[0],
        tasks: [
          ...(due && stage === 'saved' ? [{ id: newId(), label: 'Apply', due }] : []),
          ...read.toDo.map((text) => ({ id: newId(), label: text })),
        ],
        interviews: read.interviews.map((interview) => ({ id: newId(), ...interview })),
        // An unknown date stays unknown instead of looking like today.
        history: [{ stage: stage === 'saved' ? 'saved' : 'applied', on: appliedOn ?? '' }],
      },
      now,
    )
    if (read.reached) app = { ...app, history: [...app.history, { stage: read.reached, on: '' }] }
    if (stage !== 'saved' && stage !== 'applied') {
      app = moveTo(app, stage, reason, read.closedOn ?? now)
      if (!read.closedOn) app.history.at(-1)!.on = ''
    }

    const [status, about, existingApp] = compare(app, existing, rows)
    if (about) remarks.unshift(about)
    rows.push({
      line,
      status,
      app,
      remarks,
      existing: existingApp,
      include: status === 'new' || status === 'change',
    })
  }
  return { columns, rows }
}

const rank = (stage: Stage) => Object.keys(STAGES).indexOf(stage)

/** Decide whether a row is new, already in the tracker, or a repeat of an earlier row. */
function compare(
  app: Application,
  existing: Application[],
  earlier: ImportRow[],
): [RowStatus, string | null, Application?] {
  const before = existing.find((other) => sameJob(app, other))
  if (before) {
    return before.stage === app.stage
      ? ['same', 'Already in your tracker', before]
      : ['change', `Moves from ${STAGES[before.stage]} to ${STAGES[app.stage]}`, before]
  }
  const twin = earlier.find((row) => row.status !== 'empty' && sameJob(app, row.app))
  if (twin) return ['repeat', `Same as row ${twin.line}`]
  return ['new', null]
}

/** The same job: the same job ID, or the same company and role with nothing to tell them apart. */
export function sameJob(a: Application, b: Application): boolean {
  if (a.key && b.key) return a.key === b.key
  const sameCompany = a.companyId
    ? a.companyId === b.companyId
    : fold(a.company) === fold(b.company)
  if (!sameCompany || fold(a.title) !== fold(b.title)) return false
  return !a.place || !b.place || fold(a.place) === fold(b.place)
}

/** Look places up in the listings first, then among all US towns. The first one found wins. */
function placeReader(data: RadarData): (label: string) => Promise<Start | null> {
  const known = new Map(
    [...data.places.values()]
      .filter((p) => p.lat !== undefined && p.lng !== undefined)
      .map((p) => [fold(p.label), { label: p.label, lat: p.lat!, lng: p.lng! }]),
  )
  return async (label) => {
    const parts = label.split(/\s*(?:\/|;|\||\bor\b|\band\b)\s*/).filter(Boolean)
    // "West Bend / Madison, WI" names the state once, for both.
    const state = parts.map((part) => stateCode(part.split(',')[1] ?? '')).findLast(Boolean)
    for (const part of parts) {
      const full = part.includes(',') || !state ? part : `${part}, ${state}`
      const found = known.get(fold(full)) ?? (await findTown(full).catch(() => null))
      if (found) return found
    }
    return null
  }
}

/** What to save once someone presses Import. Rows that change an application keep its details. */
export function applyRows(
  rows: ImportRow[],
  existing: Application[],
  now = today(),
): Application[] {
  const chosen = rows.filter((row) => row.include && row.status !== 'empty')
  const changes = new Map(
    chosen.filter((row) => row.existing).map((row) => [row.existing!.id, row] as const),
  )
  const kept = existing.map((app) => {
    const row = changes.get(app.id)
    if (!row) return app
    const on = row.app.history.at(-1)?.on || now
    return { ...moveTo(app, row.app.stage, row.app.closedReason, on), updatedOn: now }
  })
  return [...chosen.filter((row) => !row.existing).map((row) => row.app), ...kept]
}
