import { useEffect, useRef, type ReactNode } from 'react'
import { Icon } from '../design/Icon'
import { SizeBars } from '../design/SizeBars'
import type { Place, Posting } from '../data/types'
import { ago, shortDate } from '../lib/dates'
import { nearestTo } from '../lib/filters'
import { milesBetween } from '../lib/geo'
import { distance, either, MODES, plural, ROLES, sizeWords } from '../lib/labels'
import type { Start } from '../lib/places'
import { STAGES, type Application } from '../tracker/model'

export interface PanelActions {
  onBack: () => void
  onSave: (posting: Posting) => void
  onApplied: (posting: Posting) => void
  onOpenApplication: (id: string) => void
  onHidePosting: (posting: Posting) => void
  onCompany: (id: string) => void
  onFollow: (companyId: string) => void
}

interface Props extends PanelActions {
  posting: Posting
  start: Start
  application?: Application
  following: boolean
}

export function PostingPanel(props: Props) {
  const { posting, start, application, following } = props
  const { company, links } = posting
  const { miles, nearest } = nearestTo(posting, start)
  const saved = application?.stage === 'saved'
  const applied = application && !saved

  return (
    <Panel label={`${posting.title} at ${company.name}`} onBack={props.onBack} id={posting.id}>
      <h2>{posting.title}</h2>
      <p className="panel-company">
        <button type="button" className="link" onClick={() => props.onCompany(company.id)}>
          {company.name}
        </button>
      </p>

      {miles !== null && nearest ? (
        <p className="panel-miles">
          <b>{distance(miles)[0]}</b>
          <span>
            {distance(miles)[1]} from {start.label}, in a straight line to{' '}
            {nearest.city ?? nearest.label}
          </span>
        </p>
      ) : (
        <p className="panel-miles none">
          {posting.places.some((p) => p.precision === 'remote')
            ? 'Remote, so there is no commute to measure.'
            : 'The posting names no city, so there is no distance to show.'}
        </p>
      )}

      {applied && (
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
        <a className="btn main" href={links[0]} target="_blank" rel="noreferrer noopener">
          View posting <Icon name="out" size={17} />
        </a>
        {!applied && (
          <>
            <button
              type="button"
              className="btn"
              aria-pressed={saved}
              onClick={() => props.onSave(posting)}
            >
              <Icon name="bookmark" size={18} fill={saved} /> {saved ? 'Saved' : 'Save'}
            </button>
            <button type="button" className="btn" onClick={() => props.onApplied(posting)}>
              <Icon name="check" size={18} /> I applied
            </button>
          </>
        )}
      </div>

      {links.length > 1 && (
        <div className="openings">
          <h3>{plural(links.length, 'separate opening')} with this title</h3>
          <ol>
            {links.map((link, i) => (
              <li key={link}>
                <a href={link} target="_blank" rel="noreferrer noopener">
                  Opening {i + 1}
                </a>
              </li>
            ))}
          </ol>
        </div>
      )}

      <dl className="facts">
        <Fact name={posting.places.length > 1 ? 'Locations' : 'Location'}>
          <ul>
            {sortedPlaces(posting.places, start).map((place) => (
              <li key={place.id}>
                {place.label}
                {place.lat !== undefined && place.lng !== undefined && (
                  <small>
                    {distance(milesBetween(start, { lat: place.lat, lng: place.lng }))[0]} mi
                  </small>
                )}
              </li>
            ))}
          </ul>
          <p className="note">{precisionNote(posting.places)}</p>
        </Fact>
        <Fact name="Company size">
          <span className="with-bars">
            <SizeBars size={company.size} label={false} />
            {sizeWords(company.size_range)}
          </span>
        </Fact>
        <Fact name="Work mode">{posting.mode ? MODES[posting.mode] : 'Not stated'}</Fact>
        <Fact name="Open to">
          {posting.degrees.length ? `${either(posting.degrees)} students` : 'Degree not stated'}
        </Fact>
        <Fact name="Role type">
          {either(posting.roles.map((r) => ROLES[r])).replace(' or ', ' and ')}
        </Fact>
        {posting.pay && <Fact name="Pay">{posting.pay}</Fact>}
        <Fact name="Posted">{ago(posting.posted)}</Fact>
        {posting.season === 'assumed' && (
          <Fact name="Season">
            The title doesn't say. Going by its date, it's most likely Summer 2027.
          </Fact>
        )}
      </dl>

      <div className="actions quiet">
        <button
          type="button"
          className="btn small"
          aria-pressed={following}
          onClick={() => props.onFollow(company.id)}
        >
          {following ? `Following ${company.name}` : `Follow ${company.name}`}
        </button>
        {!application && (
          <button type="button" className="btn small" onClick={() => props.onHidePosting(posting)}>
            <Icon name="hide" size={17} /> Hide this role
          </button>
        )}
      </div>
    </Panel>
  )
}

function sortedPlaces(places: Place[], start: Start): Place[] {
  const far = (p: Place) =>
    p.lat !== undefined && p.lng !== undefined
      ? milesBetween(start, { lat: p.lat, lng: p.lng })
      : Infinity
  return [...places].sort((a, b) => far(a) - far(b))
}

function precisionNote(places: Place[]): string | null {
  if (places.some((p) => p.precision === 'address')) return null
  if (places.some((p) => p.precision === 'city'))
    return 'Placed at the middle of town. The office itself may be a few miles away.'
  return null
}

export function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  )
}

/** A panel that covers the list and hands the keyboard back when it closes. */
export function Panel({
  label,
  id,
  back = 'All openings',
  onBack,
  children,
}: {
  label: string
  id: string
  /** What the way back leads to. */
  back?: string
  onBack: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    ref.current?.scrollTo(0, 0)
    ref.current?.focus({ preventScroll: true })
    return () => before?.focus?.({ preventScroll: true })
  }, [id])
  return (
    <div
      ref={ref}
      className="panel"
      role="region"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={(event) => event.key === 'Escape' && onBack()}
    >
      <button type="button" className="back" onClick={onBack}>
        <Icon name="back" size={18} /> {back}
      </button>
      {children}
    </div>
  )
}
