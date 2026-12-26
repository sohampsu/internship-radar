/** Shapes of the files that `python -m pipeline build` writes. Missing fields mean "not stated". */

export type Role = 'software' | 'ai_data' | 'hardware' | 'product' | 'quant' | 'other'
export type WorkMode = 'onsite' | 'hybrid' | 'remote'
export type Precision = 'address' | 'city' | 'region' | 'country' | 'remote'
export type Degree = "Associate's" | "Bachelor's" | "Master's" | 'MBA' | 'PhD'
export type SizeGroup = 'startup' | 'small' | 'mid' | 'large' | 'unknown'

export interface PostingFile {
  id: string
  title: string
  company: string
  places: string[]
  roles: Role[]
  degrees?: Degree[]
  /** Seconds since 1970. */
  posted: number
  links: string[]
  mode?: WorkMode
  pay?: string
  /** Set when the posting doesn't say Summer 2027 and its date is all there is to go on. */
  season?: 'assumed'
}

export interface CompanyFile {
  id: string
  name: string
  size_range?: string
  employees?: number
  employees_as_of?: string
  hq?: string
  industry?: string
  founded?: number
  website?: string
  size_source?: string
  size_source_url?: string
}

export interface PlaceFile {
  id: string
  label: string
  city?: string
  region?: string
  country?: string
  lat?: number
  lng?: number
  precision: Precision
}

export interface StatusFile {
  built_at: number
  postings: number
  companies: number
  companies_with_size: number
  newest_posting: number
  us_locations: number
  us_locations_placed: number
  sources: Record<string, { ok: boolean; rows: number; read_at: number }>
}

/** Employers that listed tech internships last season, and nothing near the same towns since. */
export interface ExpectedFile {
  /** How many times an employer had listed in a town by this day last season. */
  due: number
  /** How many of those have listed near it again. */
  back: number
  companies: (CompanyFile & { page?: string })[]
  places: PlaceFile[]
  openings: {
    title: string
    company: string
    places: string[]
    roles: Role[]
    /** "2026-02-18" */
    listed: string
  }[]
}

export type Company = CompanyFile & { size: SizeGroup }
export type Place = PlaceFile
export type PinnedPlace = PlaceFile & { lat: number; lng: number }

/** A posting with its company and places looked up. */
export interface Posting {
  id: string
  title: string
  company: Company
  places: Place[]
  roles: Role[]
  degrees: Degree[]
  posted: number
  links: string[]
  keys: string[]
  mode?: WorkMode
  pay?: string
  season?: 'assumed'
  /** Lowercase title and company, for text search. */
  text: string
}

/** An internship from last season. */
export interface PastOpening {
  title: string
  places: PinnedPlace[]
  roles: Role[]
  listed: string
}

/** An employer that hasn't come back to some of last season's towns. */
export interface Employer {
  company: Company
  /** Where it lists its openings. */
  page?: string
  openings: PastOpening[]
}

export interface ExpectedData {
  employers: Map<string, Employer>
  /** The share of employers due by now that have come back, from 0 to 1. */
  returned: number | null
}

/** A nearby employer whose openings can't be read automatically. */
export interface LocalEmployer {
  name: string
  town: string
  lat: number
  lng: number
  url: string
}

export interface RadarData {
  postings: Posting[]
  byId: Map<string, Posting>
  byKey: Map<string, Posting>
  companies: Map<string, Company>
  places: Map<string, Place>
  local: LocalEmployer[]
  status: StatusFile
}
