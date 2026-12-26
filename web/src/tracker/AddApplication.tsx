import { useMemo, useState } from 'react'
import type { RadarData } from '../data/types'
import { Icon } from '../design/Icon'
import { say } from '../design/Toast'
import { search } from '../explore/state'
import { companyFinder } from '../lib/companies'
import { today } from '../lib/dates'
import { findTown } from '../lib/places'
import { useStore } from '../lib/store'
import type { SavedPage } from '../save/page'
import { fromLink, type Found } from './fromLink'
import { sameJob } from './importSheet'
import { addApplications, newApplication, personal, STAGES, type Stage } from './model'

interface Props {
  data: RadarData
  /** What the save button found on a page, to check before it's added. */
  page?: SavedPage
  onDone: (id: string) => void
}

/** Add one application. A link fills in whatever the listings already know about it. */
export function AddApplication({ data, page, onDone }: Props) {
  const { applications } = useStore(personal)
  const [link, setLink] = useState(page?.link ?? '')
  const [typed, setTyped] = useState<{ company?: string; title?: string; place?: string }>({})
  const [stage, setStage] = useState<Stage>('saved')
  const [appliedOn, setAppliedOn] = useState(today())

  const found = useMemo(() => fromLink(link, data, search.get().start), [link, data])
  // The listings know best, then the page itself, then a guess from the address.
  const listed = found?.app.companyId ? found.app.company : undefined
  const company = typed.company ?? listed ?? page?.company ?? found?.app.company ?? ''
  const title = typed.title ?? found?.app.title ?? page?.title ?? ''
  const place = typed.place ?? found?.app.place ?? page?.place ?? ''
  const already = applications.find((app) => app.key && app.key === found?.app.key)

  const add = async () => {
    const companyId =
      company === listed
        ? found?.app.companyId
        : companyFinder(data.companies.values())(company)?.company.id
    const spot =
      place === found?.app.place && found.app.lat !== undefined
        ? { lat: found.app.lat, lng: found.app.lng }
        : await findTown(place).catch(() => null)
    const app = newApplication({
      company: company.trim(),
      companyId,
      title: title.trim(),
      place: place.trim(),
      lat: spot?.lat,
      lng: spot?.lng,
      link: found?.app.link,
      key: found?.app.key,
      foundOn: found?.app.foundOn,
      notes: page?.notes,
      stage,
      appliedOn: stage === 'applied' ? appliedOn || undefined : undefined,
    })
    const same = personal.get().applications.find((other) => sameJob(app, other))
    if (same) {
      say('That one is already in your tracker')
      onDone(same.id)
      return
    }
    addApplications([app])
    say(`Added ${app.company}`)
    onDone(app.id)
  }

  return (
    <form
      className="add-form"
      onSubmit={(event) => {
        event.preventDefault()
        void add()
      }}
    >
      {already && (
        <button type="button" className="notice whole" onClick={() => onDone(already.id)}>
          <Icon name="check" size={18} />
          <span>Already in your tracker as {STAGES[already.stage].toLowerCase()}. Open it</span>
          <Icon name="down" size={16} />
        </button>
      )}
      <label className="line whole">
        <span className="label">Link to the posting</span>
        <input
          className="field"
          type="url"
          data-focus={!page || undefined}
          placeholder="https://"
          value={link}
          onChange={(event) => setLink(event.target.value)}
        />
      </label>
      {link && (
        <p className="note whole" role="status">
          {whatHappened(found, page, company)}
        </p>
      )}
      <label className="line">
        <span className="label">Company</span>
        <input
          className="field"
          required
          data-focus={Boolean(page && !company) || undefined}
          value={company}
          onChange={(event) => setTyped({ ...typed, company: event.target.value })}
        />
      </label>
      <label className="line">
        <span className="label">Role</span>
        <input
          className="field"
          value={title}
          onChange={(event) => setTyped({ ...typed, title: event.target.value })}
        />
      </label>
      <label className="line">
        <span className="label">Location</span>
        <input
          className="field"
          placeholder="Town, ST"
          value={place}
          onChange={(event) => setTyped({ ...typed, place: event.target.value })}
        />
      </label>
      <fieldset className="line stage-pick">
        <legend className="label">Where it stands</legend>
        {(['saved', 'applied'] as const).map((s) => (
          <button
            key={s}
            type="button"
            className={`chip${stage === s ? ' on' : ''}`}
            aria-pressed={stage === s}
            onClick={() => setStage(s)}
          >
            {s === 'saved' ? 'Not applied yet' : 'Applied'}
          </button>
        ))}
      </fieldset>
      {stage === 'applied' && (
        <label className="line">
          <span className="label">Applied on</span>
          <input
            type="date"
            className="field"
            value={appliedOn}
            max={today()}
            onChange={(event) => setAppliedOn(event.target.value)}
          />
        </label>
      )}
      {page?.notes && (
        <p className="note whole">The text you selected on the page will be saved as a note.</p>
      )}
      <div className="actions whole">
        <button
          type="submit"
          className="btn main"
          data-focus={Boolean(page && company) || undefined}
          disabled={!company.trim()}
        >
          Add application
        </button>
      </div>
    </form>
  )
}

function whatHappened(found: Found | null, page: SavedPage | undefined, company: string): string {
  if (!found) return 'Paste the whole address, starting with https.'
  if (found.listed) return 'Found it in the listings and filled in the rest.'
  if (!page) return 'Not in the listings, so check the company and add the role.'
  return company
    ? 'Filled in from the page. Check it, then add it.'
    : "The page doesn't say who the employer is, so add that yourself."
}
