import { useState } from 'react'
import type { RadarData } from '../data/types'
import { say } from '../design/Toast'
import { search } from '../explore/state'
import { plural } from '../lib/labels'
import { readBackup, restore } from './backup'
import { applyRows, readSheet, type ImportRow, type SheetPreview } from './importSheet'
import { CLOSED_REASONS, personal, STAGES, type Application } from './model'
import { parseTable, type Field } from './sheet'

const FIELDS: Record<Field, string> = {
  company: 'company',
  title: 'role',
  place: 'location',
  status: 'status',
  link: 'link',
  notes: 'notes',
  applied: 'date applied',
  due: 'deadline',
  resume: 'resume',
  contact: 'contact',
}

/** Bring in a sheet: choose it, check what each row became, then add it. */
export function ImportSheet({ data, onDone }: { data: RadarData; onDone: () => void }) {
  const [preview, setPreview] = useState<{ table: string[][]; sheet: SheetPreview } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [pasted, setPasted] = useState('')
  const [over, setOver] = useState(false)

  const read = async (text: string) => {
    setProblem(null)
    const copy = readBackup(text)
    if (copy) {
      const before = personal.get()
      personal.set((p) => restore(p, copy))
      say(`Brought back ${plural(copy.applications.length, 'application')}`, () =>
        personal.set(() => before),
      )
      onDone()
      return
    }
    const table = parseTable(text)
    const sheet = await readSheet(table, {
      data,
      start: search.get().start,
      existing: personal.get().applications,
    })
    if (!sheet.columns.use.company || !sheet.rows.length)
      setProblem(
        "Couldn't find any applications in that. It needs one row for each, with a company column.",
      )
    else setPreview({ table, sheet })
  }

  const readFile = (file: File | undefined) => {
    if (!file) return
    if (/\.(xlsx?|numbers|ods)$/i.test(file.name)) {
      setProblem(
        'That is a workbook. In your spreadsheet app, save or download it as CSV, then choose that file.',
      )
      return
    }
    file.text().then(read, () => setProblem("That file couldn't be opened. Try choosing it again."))
  }

  if (preview)
    return (
      <Check
        table={preview.table}
        sheet={preview.sheet}
        onBack={() => setPreview(null)}
        onAdd={(rows) => {
          const before = personal.get()
          personal.set((p) => ({ ...p, applications: applyRows(rows, p.applications) }))
          const count = rows.filter((row) => row.include).length
          say(`Brought in ${plural(count, 'application')}`, () => personal.set(() => before))
          onDone()
        }}
      />
    )

  return (
    <div className="import">
      <p>
        In Google Sheets, select your rows, copy them, and paste them here. The column headings
        help, so include those too.
      </p>
      <textarea
        className="field"
        aria-label="Rows from your spreadsheet"
        rows={6}
        value={pasted}
        placeholder="Paste rows here"
        onChange={(event) => setPasted(event.target.value)}
      />
      <div className="actions">
        <button
          type="button"
          className="btn main"
          disabled={!pasted.trim()}
          onClick={() => void read(pasted)}
        >
          Check these rows
        </button>
      </div>
      <label
        className={`drop${over ? ' over' : ''}`}
        onDragOver={(event) => {
          event.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault()
          setOver(false)
          readFile(event.dataTransfer.files[0])
        }}
      >
        <span>
          Or <span className="link">choose a file</span>, or drop one here. A CSV from any
          spreadsheet works, and so does a full copy saved from this tracker.
        </span>
        <input
          type="file"
          className="sr"
          accept=".csv,.tsv,.txt,.json"
          onChange={(event) => readFile(event.target.files?.[0])}
        />
      </label>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <p className="note">The file is read in this browser and isn't sent anywhere.</p>
    </div>
  )
}

function Check({
  table,
  sheet,
  onBack,
  onAdd,
}: {
  table: string[][]
  sheet: SheetPreview
  onBack: () => void
  onAdd: (rows: ImportRow[]) => void
}) {
  const [rows, setRows] = useState(sheet.rows)
  const [onlyFlagged, setOnlyFlagged] = useState(false)
  const flagged = rows.filter((row) => row.remarks.length > 0)
  const shown = onlyFlagged ? flagged : rows
  const chosen = rows.filter((row) => row.include)
  const count = (status: ImportRow['status']) => rows.filter((r) => r.status === status).length
  const { use, headings, unused } = sheet.columns

  const nameOf = (column: number) =>
    table[headings]?.[column] || `column ${String.fromCharCode(65 + (column % 26))}`
  const left = unused.flatMap((column) => table[headings]?.[column] || [])
  const parts = [
    [count('new'), 'new'],
    [count('change'), 'moved to a new stage'],
    [count('same'), 'already in your tracker'],
    [count('repeat'), 'repeated in the sheet'],
    [count('empty'), 'with nothing to bring in'],
  ].filter(([n]) => n) as [number, string][]

  return (
    <div className="check">
      <p>
        <b>{plural(rows.length, 'row')} read.</b>{' '}
        {parts.map(([n, what]) => `${n} ${what}`).join(', ')}.
      </p>
      <p className="note">
        Columns used:{' '}
        {(Object.entries(use) as [Field, number[]][])
          .flatMap(([field, columns]) =>
            columns.map((column) =>
              nameOf(column).toLowerCase() === FIELDS[field]
                ? nameOf(column)
                : `${nameOf(column)} (${FIELDS[field]})`,
            ),
          )
          .join(', ')}
        .{left.length > 0 && ` Not used: ${left.join(', ')}.`}
      </p>
      {flagged.length > 0 && (
        <label className="option flagged">
          <input
            type="checkbox"
            checked={onlyFlagged}
            onChange={(event) => setOnlyFlagged(event.target.checked)}
          />
          Show only the {flagged.length} worth checking
        </label>
      )}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">
                <span className="sr">Bring in</span>
              </th>
              <th scope="col">Row</th>
              <th scope="col">Company</th>
              <th scope="col">Role</th>
              <th scope="col">Location</th>
              <th scope="col">Stage</th>
              <th scope="col">Worked out from your notes</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.line} className={row.include ? undefined : 'left-out'}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Bring in row ${row.line}, ${row.app.company}`}
                    checked={row.include}
                    disabled={row.status === 'empty' || row.status === 'same'}
                    onChange={(event) =>
                      setRows(
                        rows.map((r) =>
                          r.line === row.line ? { ...r, include: event.target.checked } : r,
                        ),
                      )
                    }
                  />
                </td>
                <td>{row.line}</td>
                <th scope="row">{row.app.company}</th>
                <td>{row.app.title}</td>
                <td>{row.app.place}</td>
                <td>{stageWords(row.app)}</td>
                <td>
                  {row.remarks.map((remark) => (
                    <p key={remark} className="remark">
                      {remark}
                    </p>
                  ))}
                  {row.app.tasks.map((task) => (
                    <p key={task.id}>To do: {task.label}</p>
                  ))}
                  {row.app.interviews.map((interview) => (
                    <p key={interview.id}>
                      {interview.format} on {interview.on}
                    </p>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="actions">
        <button
          type="button"
          className="btn main"
          disabled={!chosen.length}
          onClick={() => onAdd(rows)}
        >
          Bring in {plural(chosen.length, 'application')}
        </button>
        <button type="button" className="btn" onClick={onBack}>
          Choose something else
        </button>
      </div>
    </div>
  )
}

const stageWords = (app: Application) =>
  app.closedReason ? CLOSED_REASONS[app.closedReason] : STAGES[app.stage]
