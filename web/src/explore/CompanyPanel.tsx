import { SizeBars } from '../design/SizeBars'
import type { Company, Posting } from '../data/types'
import { ago } from '../lib/dates'
import { nearestTo } from '../lib/filters'
import { safeLink } from '../lib/jobKey'
import { distance, plural, sizeWords } from '../lib/labels'
import type { Start } from '../lib/places'
import { Fact, Panel } from './PostingPanel'

interface Props {
  company: Company
  postings: Posting[]
  start: Start
  following: boolean
  hidden: boolean
  onBack: () => void
  onOpen: (id: string) => void
  onFollow: (id: string) => void
  onHide: (id: string) => void
}

export function CompanyPanel(props: Props) {
  const { company, postings, start, following, hidden } = props
  const hits = postings
    .map((posting) => nearestTo(posting, start))
    .sort((a, b) => (a.miles ?? Infinity) - (b.miles ?? Infinity))
  return (
    <Panel label={company.name} id={company.id} onBack={props.onBack}>
      <h2>{company.name}</h2>
      <p className="panel-size">
        <SizeBars size={company.size} label={false} />
        {sizeWords(company.size_range)}
      </p>
      <div className="actions">
        <button
          type="button"
          className="btn"
          aria-pressed={following}
          onClick={() => props.onFollow(company.id)}
        >
          {following ? 'Following' : 'Follow'}
        </button>
        <button
          type="button"
          className="btn"
          aria-pressed={hidden}
          onClick={() => props.onHide(company.id)}
        >
          {hidden ? 'Hidden. Show again' : 'Hide this company'}
        </button>
      </div>
      <p className="note">
        Following keeps {company.name}'s new roles in your list even when they're out of range.
      </p>

      <CompanyFacts company={company} />

      <h3 className="panel-list-title">{plural(postings.length, 'open role')}</h3>
      <ul className="company-roles">
        {hits.map(({ posting, miles, nearest }) => (
          <li key={posting.id}>
            <button type="button" onClick={() => props.onOpen(posting.id)}>
              <b>{posting.title}</b>
              <span>
                {nearest?.label ?? posting.places[0]?.label}
                {miles !== null && `, ${distance(miles).join(' ')}`}
              </span>
              <span>{ago(posting.posted)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

/** What's known about a company, and where the figure for its size comes from. */
export function CompanyFacts({ company }: { company: Company }) {
  const website = safeLink(company.website)
  return (
    <dl className="facts">
      {company.hq && <Fact name="Headquarters">{company.hq}</Fact>}
      {company.industry && <Fact name="Industry">{capital(company.industry)}</Fact>}
      {company.founded && <Fact name="Founded">{company.founded}</Fact>}
      {website && (
        <Fact name="Website">
          <a href={website} target="_blank" rel="noreferrer noopener">
            {new URL(website).hostname.replace(/^www\./, '')}
          </a>
        </Fact>
      )}
      <Fact name="Where the size comes from">
        {company.size_source ? (
          <>
            <a href={safeLink(company.size_source_url)} target="_blank" rel="noreferrer noopener">
              {company.size_source}
            </a>
            {company.employees_as_of ? `, figure from ${company.employees_as_of}` : ', undated'}
          </>
        ) : (
          'No reliable source found, so the size is left blank.'
        )}
      </Fact>
    </dl>
  )
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
