import { useState } from 'react'
import type { Employer, PastOpening } from '../data/types'
import { Icon } from '../design/Icon'
import { SizeBars } from '../design/SizeBars'
import { monthAndDay, shortDate } from '../lib/dates'
import { isLate, type Expected } from '../lib/expected'
import { distance, plural, sizeWords } from '../lib/labels'
import type { Start } from '../lib/places'
import { STAGES, type Application } from '../tracker/model'
import { reminderDay } from '../tracker/reminders'
import { CompanyFacts } from './CompanyPanel'
import { Panel } from './PostingPanel'

/** How many of last season's roles to show before asking for the rest. */
const FEW = 5

interface Props {
  expected: Expected
  start: Start
  /** How many openings it has elsewhere this season. */
  elsewhere: number
  reminder?: Application
  application?: Application
  following: boolean
  onBack: () => void
  onRemind: (expected: Expected) => void
  onOpenApplication: (id: string) => void
  onCompany: (id: string) => void
  onFollow: (id: string) => void
  onHide: (id: string) => void
}

/** What an employer did here last season, and how to be ready for it this time. */
export function ExpectedPanel(props: Props) {
  const { expected, start, elsewhere, reminder, application, following } = props
  const { employer, openings, towns, miles, listed } = expected
  const { company, page } = employer
  const [number, unit] = distance(miles)
  const due = reminder?.tasks.find((task) => !task.done)?.due
  // One more is no longer than the button would be.
  const [all, setAll] = useState(openings.length <= FEW + 1)

  return (
    <Panel label={company.name} id={company.id} back="Not open yet" onBack={props.onBack}>
      <h2>{company.name}</h2>
      <p className="panel-size">
        <SizeBars size={company.size} label={false} />
        {sizeWords(company.size_range)}
      </p>
      <p className="panel-miles">
        <b>{number}</b>
        <span>
          {unit} from {start.label}, in a straight line to {towns[0]!.city ?? towns[0]!.label}
        </span>
      </p>
      <p>
        Listed {monthAndDay(listed)} last season. Nothing within 25 miles of there yet this season
        {isLate(expected) && ', so it may be late or not hiring here'}.
      </p>

      {reminder && (
        <button
          type="button"
          className="notice"
          onClick={() => props.onOpenApplication(reminder.id)}
        >
          <Icon name="calendar" size={18} />
          <span>{due ? `Reminder set for ${shortDate(due)}` : 'In your tracker'}</span>
          <Icon name="down" size={16} />
        </button>
      )}
      {application && (
        <button
          type="button"
          className="notice"
          onClick={() => props.onOpenApplication(application.id)}
        >
          <Icon name="check" size={18} />
          <span>
            In your tracker as {STAGES[application.stage].toLowerCase()}
            {application.appliedOn && `, applied ${shortDate(application.appliedOn)}`}
          </span>
          <Icon name="down" size={16} />
        </button>
      )}

      <div className="actions">
        <a
          className="btn main"
          href={page ?? searchFor(employer)}
          target="_blank"
          rel="noreferrer noopener"
        >
          {page ? 'See its openings page' : 'Search the web'} <Icon name="out" size={17} />
        </a>
        {!reminder && (
          <button type="button" className="btn" onClick={() => props.onRemind(expected)}>
            <Icon name="calendar" size={18} /> Remind me {monthAndDay(reminderDay(listed), 'short')}
          </button>
        )}
      </div>
      {page && (
        <p className="note">
          If that page has moved,{' '}
          <a href={searchFor(employer)} target="_blank" rel="noreferrer noopener">
            search the web
          </a>
          .
        </p>
      )}

      <h3 className="panel-list-title">Last season here</h3>
      <ul className="past-openings">
        {(all ? openings : openings.slice(0, FEW)).map((opening) => (
          <li key={`${opening.title} ${opening.listed}`}>
            <b>{opening.title}</b>
            <span>
              {placesOf(opening, towns)}, {monthAndDay(opening.listed)}
            </span>
          </li>
        ))}
      </ul>
      {!all && (
        <button type="button" className="link" onClick={() => setAll(true)}>
          Show all {openings.length} roles
        </button>
      )}

      {elsewhere > 0 && (
        <button
          type="button"
          className="notice elsewhere"
          onClick={() => props.onCompany(company.id)}
        >
          <Icon name="map" size={18} />
          <span>{plural(elsewhere, 'opening')} in other places this season</span>
          <Icon name="down" size={16} />
        </button>
      )}

      <CompanyFacts company={company} />
      <div className="actions quiet">
        <button
          type="button"
          className="btn small"
          aria-pressed={following}
          onClick={() => props.onFollow(company.id)}
        >
          {following ? `Following ${company.name}` : `Follow ${company.name}`}
        </button>
        <button type="button" className="btn small" onClick={() => props.onHide(company.id)}>
          <Icon name="hide" size={17} /> Hide this company
        </button>
      </div>
    </Panel>
  )
}

const searchFor = ({ company }: Employer) =>
  `https://www.google.com/search?q=${encodeURIComponent(`${company.name} summer 2027 internship`)}`

/** The towns in range that a role was in: "Exton, PA and 2 more places". */
function placesOf(opening: PastOpening, towns: Expected['towns']): string {
  const here = towns.filter((town) => opening.places.some((place) => place.id === town.id))
  const more = here.length - 1
  return `${here[0]?.label ?? opening.places[0]?.label}${more > 0 ? ` and ${plural(more, 'more place')}` : ''}`
}
