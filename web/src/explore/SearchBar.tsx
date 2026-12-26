import type { ReactNode } from 'react'
import { Icon } from '../design/Icon'
import { Popover } from '../design/Popover'
import { SizeBars } from '../design/SizeBars'
import type { Degree, Role, SizeGroup, WorkMode } from '../data/types'
import type { Search } from '../lib/filters'
import { DEGREES, MODES, ROLES, SIZES } from '../lib/labels'
import { activeFilters } from '../lib/searchUrl'
import { MAX_MILES, MIN_MILES } from '../map/limits'
import { toggle } from '../tracker/model'
import { PlaceField } from './PlaceField'
import { change } from './state'

const DISTANCES = [15, 30, 50, 100]
const AGES = [
  [1, 'Past day'],
  [7, 'Past week'],
  [30, 'Past month'],
] as const

/** "Within 30 miles of Glen Mills, PA", where both parts can be changed. */
export function Sentence({ search }: { search: Search }) {
  const { miles, start, box } = search
  if (box)
    return (
      <h1 className="sentence">
        In the part of the map you chose{' '}
        <button type="button" className="link" onClick={() => change({ box: null })}>
          Go back to a distance
        </button>
      </h1>
    )
  return (
    <h1 className="sentence">
      <span>{miles === null ? 'At' : 'Within'}</span>{' '}
      <Popover
        className="blank"
        label={miles === null ? 'any distance' : `${miles} miles`}
        name={`Distance: ${miles === null ? 'any' : `${miles} miles`}. Change`}
      >
        {(close) => (
          <div className="distance">
            <label className="label" htmlFor="miles">
              Distance
            </label>
            <input
              id="miles"
              type="range"
              min={MIN_MILES}
              max={MAX_MILES}
              step={5}
              value={miles ?? MAX_MILES}
              onChange={(event) => change({ miles: Number(event.target.value) })}
            />
            <div className="picks">
              {DISTANCES.map((d) => (
                <button
                  key={d}
                  type="button"
                  className={`chip${miles === d ? ' on' : ''}`}
                  onClick={() => {
                    change({ miles: d })
                    close()
                  }}
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                className={`chip${miles === null ? ' on' : ''}`}
                onClick={() => {
                  change({ miles: null })
                  close()
                }}
              >
                Any distance
              </button>
            </div>
            <p className="hint">
              Straight-line miles, not driving. You can also drag the edge of the ring on the map.
            </p>
          </div>
        )}
      </Popover>{' '}
      <span>{miles === null ? 'from' : 'of'}</span>{' '}
      <PlaceField value={start} onPick={(next) => change({ start: next })} />
    </h1>
  )
}

interface ManyProps<T extends string> {
  label: string
  value: T[]
  options: [T, ReactNode, ReactNode?][]
  names: (value: T) => string
  onChange: (value: T[]) => void
}

function Many<T extends string>({ label, value, options, names, onChange }: ManyProps<T>) {
  const text =
    value.length === 1 ? names(value[0]!) : value.length ? `${label}: ${value.length}` : label
  return (
    <Popover
      label={text}
      on={value.length > 0}
      name={value.length ? `${label}: ${value.map(names).join(', ')}` : label}
    >
      <div role="group" aria-label={label}>
        {options.map(([option, content, detail]) => (
          <label key={option} className="option">
            <input
              type="checkbox"
              checked={value.includes(option)}
              onChange={() => onChange(toggle(value, option) as T[])}
            />
            {content}
            {detail && <small>{detail}</small>}
          </label>
        ))}
      </div>
    </Popover>
  )
}

interface OneProps<T> {
  label: string
  value: T | null
  options: (readonly [T | null, string])[]
  onChange: (value: T | null) => void
}

function One<T extends string | number>({ label, value, options, onChange }: OneProps<T>) {
  const chosen = options.find(([option]) => option === value)?.[1]
  return (
    <Popover
      label={value === null ? label : chosen}
      on={value !== null}
      name={value === null ? label : `${label}: ${chosen}`}
    >
      {(close) => (
        <div role="radiogroup" aria-label={label}>
          {options.map(([option, name]) => (
            <label key={String(option)} className="option">
              <input
                type="radio"
                name={label}
                checked={option === value}
                onChange={() => onChange(option)}
                onClick={close}
              />
              {name}
            </label>
          ))}
        </div>
      )}
    </Popover>
  )
}

interface ToggleProps {
  label: string
  on: boolean
  onChange: (on: boolean) => void
}

const Toggle = ({ label, on, onChange }: ToggleProps) => (
  <button
    type="button"
    className={`chip${on ? ' on' : ''}`}
    aria-pressed={on}
    onClick={() => onChange(!on)}
  >
    {label}
  </button>
)

interface FiltersProps {
  search: Search
  hasApplied: boolean
  /** Showing who hasn't opened yet, which only the role and company size apply to. */
  waiting: boolean
}

export function Filters({ search, hasApplied, waiting }: FiltersProps) {
  const count = waiting ? search.roles.length + search.sizes.length : activeFilters(search)
  return (
    <div className="filters" role="group" aria-label="Filters">
      <Many<Role>
        label="Role"
        value={search.roles}
        names={(r) => ROLES[r]}
        options={(Object.keys(ROLES) as Role[])
          .filter((r) => !waiting || r !== 'other')
          .map((r) => [r, ROLES[r]])}
        onChange={(roles) => change({ roles })}
      />
      <Many<SizeGroup>
        label="Company size"
        value={search.sizes}
        names={(s) => SIZES[s].name}
        options={(Object.keys(SIZES) as SizeGroup[]).map((s) => [
          s,
          <span key={s} className="with-bars">
            <SizeBars size={s} label={false} />
            {SIZES[s].name}
          </span>,
          s === 'unknown' ? undefined : SIZES[s].detail,
        ])}
        onChange={(sizes) => change({ sizes })}
      />
      {!waiting && <OpeningFilters search={search} hasApplied={hasApplied} />}
      {count > 0 && (
        <button
          type="button"
          className="link clear"
          onClick={() =>
            change({
              roles: [],
              sizes: [],
              ...(!waiting && {
                modes: [],
                days: null,
                degree: null,
                hideApplied: false,
                statedOnly: false,
              }),
            })
          }
        >
          Clear filters
        </button>
      )}
    </div>
  )
}

/** Filters on what a posting says, which only makes sense for one that's open. */
function OpeningFilters({ search, hasApplied }: { search: Search; hasApplied: boolean }) {
  return (
    <>
      <Many<WorkMode | 'unstated'>
        label="Work mode"
        value={search.modes}
        names={(m) => MODES[m]}
        options={(Object.keys(MODES) as (WorkMode | 'unstated')[]).map((m) => [m, MODES[m]])}
        onChange={(modes) => change({ modes })}
      />
      <One<number>
        label="Posted"
        value={search.days}
        options={[[null, 'Any time'], ...AGES]}
        onChange={(days) => change({ days })}
      />
      <One<Degree>
        label="Degree"
        value={search.degree}
        options={[[null, 'Any degree'], ...DEGREES.map((d) => [d, d] as const)]}
        onChange={(degree) => change({ degree })}
      />
      <Toggle
        label="Says Summer 2027"
        on={search.statedOnly}
        onChange={(statedOnly) => change({ statedOnly })}
      />
      {hasApplied && (
        <Toggle
          label="Hide applied"
          on={search.hideApplied}
          onChange={(hideApplied) => change({ hideApplied })}
        />
      )}
    </>
  )
}

export function TextSearch({ search }: { search: Search }) {
  return (
    <label className="text-search">
      <Icon name="search" size={18} />
      <span className="sr">Search titles and companies</span>
      <input
        type="search"
        placeholder="Title or company"
        value={search.text}
        onChange={(event) => change({ text: event.target.value })}
      />
    </label>
  )
}
