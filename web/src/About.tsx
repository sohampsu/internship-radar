import type { ReactNode } from 'react'
import type { StatusFile } from './data/types'
import { Icon } from './design/Icon'
import { Popover } from './design/Popover'
import { ago } from './lib/dates'

/** Says when the openings were last read, and opens a note on where everything comes from. */
export function About({ status, stale }: { status: StatusFile; stale: boolean }) {
  const when = `${stale ? 'Last updated' : 'Updated'} ${ago(status.built_at).toLowerCase()}`
  return (
    <div className={`about${stale ? ' late' : ''}`}>
      <Popover
        className="about-button"
        align="right"
        name={`${when}. Where this comes from`}
        label={
          <>
            <span className="about-when">{when}</span>
            <Icon name="info" />
          </>
        }
      >
        <h2>Where this comes from</h2>
        <dl>
          <dt>Openings</dt>
          <dd>
            <Out to="https://github.com/SimplifyJobs/Summer2027-Internships">
              Summer 2027 Tech Internships
            </Out>
            , the list Simplify and Pitt CSC keep, plus employers' own pages on Greenhouse, Lever
            and Ashby.
          </dd>
          <dt>Not open yet</dt>
          <dd>
            Employers on the same list last season, from August 30, 2025, with nothing within 25
            miles of the same town since.
          </dd>
          <dt>Company sizes</dt>
          <dd>
            Wikipedia and Wikidata. {status.companies_with_size} of {status.companies} companies
            have one, and each links to its source.
          </dd>
          <dt>Towns</dt>
          <dd>
            <Out to="https://www.geonames.org/">GeoNames</Out>, shared under{' '}
            <Out to="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</Out>.
          </dd>
          <dt>Your tracker</dt>
          <dd>Saved in this browser. Nothing you add is sent anywhere.</dd>
        </dl>
        <p>
          <Out to="https://github.com/sohampsu/internship-radar">See the code</Out>
        </p>
      </Popover>
    </div>
  )
}

const Out = ({ to, children }: { to: string; children: ReactNode }) => (
  <a href={to} target="_blank" rel="noreferrer noopener">
    {children}
  </a>
)
