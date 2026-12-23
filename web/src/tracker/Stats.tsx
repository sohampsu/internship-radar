import { useEffect, useMemo, useState } from 'react'
import { loadRoles } from '../data/load'
import type { RadarData, Role } from '../data/types'
import { Popover } from '../design/Popover'
import { useSearch } from '../explore/state'
import { fromDay, shortDate } from '../lib/dates'
import { plural } from '../lib/labels'
import { STAGES, type Application } from './model'
import {
  ENOUGH,
  funnel,
  GROUP_BY,
  groups,
  OUTCOMES,
  outcomeOf,
  sent,
  weeks,
  type Group,
  type GroupBy,
  type Outcome,
  type Week,
} from './stats'

const percent = (share: number) => `${Math.round(share * 100)}%`

/** What has come back so far. Counts always, percentages only where there's enough to go on. */
export function Stats({ applications, data }: { applications: Application[]; data: RadarData }) {
  const { start } = useSearch()
  const [by, setBy] = useState<GroupBy>('size')
  const all = useMemo(() => sent(applications), [applications])
  const count = (outcome: Outcome) => all.filter((app) => outcomeOf(app) === outcome).length
  const [roleOf, setRoleOf] = useState<(title: string) => Role>(() => () => 'other' as const)
  useEffect(() => void loadRoles().then((labeler) => setRoleOf(() => labeler)), [])
  const rows = useMemo(
    () => groups(applications, by, { data, start, roleOf }),
    [applications, by, data, start, roleOf],
  )
  const pace = useMemo(() => weeks(applications), [applications])

  if (!all.length)
    return (
      <div className="start">
        <h1>No numbers yet</h1>
        <p>Once you've applied somewhere, this shows what has come back and from whom.</p>
      </div>
    )

  return (
    <div className="stats">
      <h1>
        {plural(all.length, 'application')} sent. {count('step')} got a next step, {count('no')}{' '}
        {count('no') === 1 ? 'was' : 'were'} turned down and {count('waiting')}{' '}
        {count('waiting') === 1 ? 'has' : 'have'} had no answer yet.
      </h1>

      <section>
        <h2>How far they got</h2>
        <Funnel steps={funnel(applications)} />
      </section>

      <section>
        <div className="stats-head">
          <h2>What came back, by</h2>
          <Popover className="blank" label={GROUP_BY[by]} name={`Grouped by ${GROUP_BY[by]}`}>
            {(close) => (
              <div role="radiogroup" aria-label="Group by">
                {(Object.keys(GROUP_BY) as GroupBy[]).map((key) => (
                  <label key={key} className="option">
                    <input
                      type="radio"
                      name="group-by"
                      checked={by === key}
                      onChange={() => setBy(key)}
                      onClick={close}
                    />
                    {GROUP_BY[key]}
                  </label>
                ))}
              </div>
            )}
          </Popover>
        </div>
        <Outcomes rows={rows} heading={GROUP_BY[by]} />
        <p className="note">
          A next step is an assessment, an interview or an offer, even if a rejection came later.
          Percentages appear once a group has {ENOUGH} applications.
          {by === 'distance' && ` Distances are from ${start.label}.`}
        </p>
      </section>

      <section>
        <h2>Applications each week</h2>
        {pace.dated >= ENOUGH ? (
          <>
            <Weeks weeks={pace.weeks} />
            {pace.undated > 0 && (
              <p className="note">
                {pace.undated} without a date {pace.undated === 1 ? "isn't" : "aren't"} counted
                here.
              </p>
            )}
          </>
        ) : (
          <p>
            {pace.dated ? `Only ${pace.dated} of these` : 'None of these'} say when you applied.
            This chart appears once {ENOUGH} do. Applications you add here get the date by
            themselves.
          </p>
        )}
      </section>
    </div>
  )
}

function Funnel({ steps }: { steps: ReturnType<typeof funnel> }) {
  const top = steps[0]?.count || 1
  return (
    <ul className="funnel">
      {steps.map(({ stage, count }) => (
        <li key={stage} tabIndex={0} className="has-tip">
          <span>{STAGES[stage]}</span>
          <span className="track">
            {count > 0 && <i style={{ width: `${(count / top) * 100}%` }} />}
            <b>{count}</b>
          </span>
          {top >= ENOUGH && (
            <span className="tip-box" role="tooltip">
              <b>{percent(count / top)}</b> of everything you sent
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

const ORDER: Outcome[] = ['step', 'no', 'waiting']

function Outcomes({ rows, heading }: { rows: Group[]; heading: string }) {
  const largest = Math.max(...rows.map((row) => row.total))
  return (
    <div className="table-scroll">
      <table className="outcomes">
        <thead>
          <tr>
            <th scope="col">{heading}</th>
            <th scope="col">
              <span className="sr">Shown as a bar</span>
            </th>
            <th scope="col">Sent</th>
            {ORDER.map((outcome) => (
              <th key={outcome} scope="col">
                <i className={`swatch ${outcome}`} /> {OUTCOMES[outcome]}
              </th>
            ))}
            <th scope="col">Next-step rate</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name}>
              <th scope="row">{row.name}</th>
              <td className="bar-cell" aria-hidden="true">
                <span className="stack" style={{ width: `${(row.total / largest) * 100}%` }}>
                  {ORDER.map(
                    (outcome) =>
                      row.counts[outcome] > 0 && (
                        <i
                          key={outcome}
                          className={outcome}
                          style={{ flexGrow: row.counts[outcome] }}
                          title={`${OUTCOMES[outcome]}: ${row.counts[outcome]}`}
                        />
                      ),
                  )}
                </span>
              </td>
              <td data-name="Sent">
                <span className="value">{row.total}</span>
              </td>
              {ORDER.map((outcome) => (
                <td key={outcome} data-name={OUTCOMES[outcome]}>
                  <i className={`swatch ${outcome}`} />
                  <span className="value">{row.counts[outcome]}</span>
                </td>
              ))}
              <td data-name="Next-step rate">
                <span className="value">
                  {row.rate === undefined ? 'Too few to say' : percent(row.rate)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Weeks({ weeks }: { weeks: Week[] }) {
  const most = Math.max(...weeks.map((week) => week.count))
  const busiest = weeks.findIndex((week) => week.count === most)
  const month = (day: string) => fromDay(day).toLocaleDateString('en-US', { month: 'short' })
  return (
    <>
      <ol className="weeks" style={{ gridTemplateColumns: `repeat(${weeks.length}, 1fr)` }}>
        {weeks.map((week, i) => (
          <li key={week.from} tabIndex={0} className="has-tip">
            <span className="well">
              {i === busiest && <b>{week.count}</b>}
              <i style={{ height: `${(week.count / most) * 100}%` }} />
            </span>
            <span className="when">
              {(i === 0 || month(week.from) !== month(weeks[i - 1]!.from)) && month(week.from)}
            </span>
            <span className="tip-box" role="tooltip">
              <b>{week.count}</b> in the week of {shortDate(week.from).replace(/^\w+, /, '')}
            </span>
          </li>
        ))}
      </ol>
      <details className="as-table">
        <summary>Show as a table</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Week of</th>
              <th scope="col">Applications</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week.from}>
                <th scope="row">{shortDate(week.from)}</th>
                <td>{week.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  )
}
