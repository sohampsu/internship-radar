import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { loadExpected } from '../data/load'
import type { ExpectedData } from '../data/types'
import { whoIsExpected, type Expected } from '../lib/expected'
import { NOBODY, type Mine, type Search } from '../lib/filters'
import { expectedListDots } from '../map/features'
import type { Personal } from '../tracker/model'
import { appliedTo } from '../tracker/reminders'

/** Kept between visits to this screen, so coming back from the tracker shows it at once. */
let loaded: ExpectedData | null = null

/** Everything the "not open yet" list and its map need. It loads after the openings and the map. */
export function useExpected(
  search: Search,
  mine: Mine,
  { applications }: Personal,
  waiting: boolean,
) {
  const [data, setData] = useState(loaded)
  const [failed, setFailed] = useState(false)
  const load = useCallback(() => {
    setFailed(false)
    loadExpected().then(
      (data) => setData((loaded = data)),
      () => setFailed(true),
    )
  }, [])
  useEffect(() => {
    if (loaded) return
    const timer = setTimeout(load, waiting ? 0 : 1500)
    return () => clearTimeout(timer)
  }, [load, waiting])

  // Dragging the ring updates this a moment after the ring, so the ring never stutters.
  const settled = useDeferredValue(search)
  const lists = useMemo(() => data && whoIsExpected(data, settled, mine), [data, settled, mine])
  const reminded = useMemo(
    () => new Set(applications.flatMap((app) => (app.waiting && app.companyId) || [])),
    [applications],
  )
  const dots = useMemo(
    () => lists && expectedListDots(lists, settled.start, reminded),
    [lists, settled.start, reminded],
  )
  const applied = useMemo(
    () => (data ? appliedTo(applications, [...data.employers.values()]) : new Map()),
    [data, applications],
  )

  /** One employer, even when the filters leave it out. */
  const find = (id: string): Expected | undefined => {
    const shown = [...(lists?.inside ?? []), ...(lists?.outside ?? [])]
    const found = shown.find(({ employer }) => employer.company.id === id)
    const employer = data?.employers.get(id)
    if (found || !employer) return found
    const everywhere = { ...search, miles: null, box: null, roles: [], sizes: [], text: '' }
    const only = { employers: new Map([[id, employer]]), returned: null }
    return whoIsExpected(only, everywhere, NOBODY).inside[0]
  }

  return { lists, dots, reminded, applied, find, failed, load, returned: data?.returned ?? null }
}
