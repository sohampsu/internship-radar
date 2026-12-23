import type { Point } from './geo'

/** A US town, or a ZIP code, that distances are measured from. */
export interface Start extends Point {
  /** "Glen Mills, PA" */
  label: string
}

export const DEFAULT_START: Start = { label: 'Glen Mills, PA', lat: 39.902, lng: -75.505 }

const BASE = `${import.meta.env.BASE_URL}data/`
const files = new Map<string, Promise<Start[]>>()

/** Load one small file of towns, by first letter, or ZIP codes, by first digit. */
function loadFile(path: string, read: (cells: string[]) => Start): Promise<Start[]> {
  let file = files.get(path)
  if (!file) {
    file = fetch(BASE + path)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${path} answered ${r.status}`))))
      .then((text) => text.split('\n').map((line) => read(line.split('|'))))
      .catch((error) => {
        files.delete(path)
        throw error
      })
    files.set(path, file)
  }
  return file
}

const STATES: Record<string, string> = Object.fromEntries(
  (
    'AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,' +
    'DE Delaware,DC District of Columbia,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,' +
    'IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,' +
    'MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,' +
    'NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,' +
    'NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,' +
    'PR Puerto Rico,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,' +
    'UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming'
  )
    .split(',')
    .flatMap((row) => {
      const [code = '', name = ''] = [row.slice(0, 2), row.slice(3)]
      return [
        [code.toLowerCase(), code],
        [name.toLowerCase(), code],
      ]
    }),
)

/** "PA" from "PA", "pa" or "Pennsylvania". */
export const stateCode = (text: string): string | undefined => STATES[text.trim().toLowerCase()]

export function fold(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.'’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^st /, 'saint ')
    .replace(/^ft /, 'fort ')
    .replace(/^mt /, 'mount ')
}

/** Towns are stored largest first, so the first matches are the ones people usually mean. */
export function match(starts: Start[], query: string, limit: number): Start[] {
  const [name = '', state = ''] = query.split(',').map(fold)
  const exact: Start[] = []
  const rest: Start[] = []
  for (const start of starts) {
    const [town = '', region = ''] = start.label.split(', ')
    const folded = fold(town)
    if (!folded.startsWith(name) || !region.toLowerCase().startsWith(state)) continue
    if (folded === name) exact.push(start)
    else if (rest.length < limit) rest.push(start)
  }
  return [...exact, ...rest].slice(0, limit)
}

/** The town a label such as "Media, PA" or "Media, Pennsylvania" names, or null. */
export async function findTown(label: string): Promise<Start | null> {
  const [town = '', region = ''] = label.split(',')
  const state = stateCode(region)
  if (!state || !fold(town)) return null
  const [found] = await findStarts(`${town}, ${state}`, 1)
  return found && fold(found.label.split(', ')[0] ?? '') === fold(town) ? found : null
}

/** Find towns by name, "Media, PA", or by ZIP code. */
export async function findStarts(query: string, limit = 8): Promise<Start[]> {
  const text = query.trim()
  if (/^\d{3,5}$/.test(text)) {
    const rows = await loadFile(`zips/${text[0]}.txt`, ([zip, town, state, lat, lng]) => ({
      label: `${town}, ${state} ${zip}`,
      lat: Number(lat),
      lng: Number(lng),
    }))
    return rows
      .filter((row) => row.label.endsWith(` ${text}`) || row.label.includes(` ${text}`))
      .slice(0, limit)
  }
  const letter = fold(text)[0]
  if (!letter || !/[a-z]/.test(letter)) return []
  const rows = await loadFile(`places/${letter}.txt`, ([town, state, lat, lng]) => ({
    label: `${town}, ${state}`,
    lat: Number(lat),
    lng: Number(lng),
  }))
  return match(rows, text, limit)
}
