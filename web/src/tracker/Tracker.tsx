import type { RadarData } from '../data/types'
import type { TrackerTab } from '../lib/route'

export default function Tracker(_: { data: RadarData; tab: TrackerTab; application?: string }) {
  return <p className="page-note">Tracker</p>
}
