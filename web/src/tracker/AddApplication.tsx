import { useMemo, useState } from 'react'
import type { RadarData } from '../data/types'
import { say } from '../design/Toast'
import { search } from '../explore/state'
import { companyFinder } from '../lib/companies'
import { today } from '../lib/dates'
import { findTown } from '../lib/places'
import { fromLink } from './fromLink'
import { sameJob } from './importSheet'
import { addApplications, newApplication, personal, type Stage } from './model'

/** Add one application. A link fills in whatever the listings already know about it. */
export function AddApplication({
  data,
  onDone,
}: {
  data: RadarData
  onDone: (id: string) => void
}) {
  const [link, setLink] = useState('')
  const [typed, setTyped] = useState<{ company?: string; title?: string; place?: string }>({})
  const [stage, setStage] = useState<Stage>('saved')
  const [appliedOn, setAppliedOn] = useState(today())

  const found = useMemo(() => fromLink(link, data, search.get().start), [link, data])
  const company = typed.company ?? found?.app.company ?? ''
  const title = typed.title ?? found?.app.title ?? ''
  const place = typed.place ?? found?.app.place ?? ''

  const add = async () => {
    const match =
      typed.company === undefined && found
        ? { id: found.app.companyId, name: company }
        : { id: companyFinder(data.companies.values())(company)?.company.id, name: company }
    const spot =
      typed.place === undefined && found?.app.lat !== undefined
        ? { lat: found.app.lat, lng: found.app.lng }
        : await findTown(place).catch(() => null)
    const app = newApplication({
      company: match.name.trim(),
      companyId: match.id,
      title: title.trim(),
      place: place.trim(),
      lat: spot?.lat,
      lng: spot?.lng,
      link: found?.app.link,
      key: found?.app.key,
      foundOn: found?.app.foundOn,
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
      <label className="line whole">
        <span className="label">Link to the posting</span>
        <input
          className="field"
          type="url"
          autoFocus
          placeholder="https://"
          value={link}
          onChange={(event) => setLink(event.target.value)}
        />
      </label>
      {link && (
        <p className="note whole" role="status">
          {!found
            ? 'Paste the whole address, starting with https.'
            : found.listed
              ? 'Found it in the listings and filled in the rest.'
              : 'Not in the listings, so check the company and add the role.'}
        </p>
      )}
      <label className="line">
        <span className="label">Company</span>
        <input
          className="field"
          required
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
      <div className="actions whole">
        <button type="submit" className="btn main" disabled={!company.trim()}>
          Add application
        </button>
      </div>
    </form>
  )
}
