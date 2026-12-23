import type { Degree, Role, SizeGroup, WorkMode } from '../data/types'

/** Every word the app uses for a stored value, in the order it's listed. */
export const ROLES: Record<Role, string> = {
  software: 'Software',
  ai_data: 'AI and data',
  hardware: 'Hardware',
  product: 'Product',
  quant: 'Quant',
  other: 'Other',
}

export const SIZES: Record<SizeGroup, { name: string; detail: string; bars: number }> = {
  startup: { name: 'Startup', detail: '1 to 50 people', bars: 1 },
  small: { name: 'Small', detail: '51 to 500', bars: 2 },
  mid: { name: 'Mid-size', detail: '501 to 5,000', bars: 3 },
  large: { name: 'Large', detail: '5,001 or more', bars: 4 },
  unknown: { name: 'Size unknown', detail: 'No reliable source yet', bars: 0 },
}

export const MODES: Record<WorkMode | 'unstated', string> = {
  onsite: 'On-site',
  hybrid: 'Hybrid',
  remote: 'Remote',
  unstated: 'Not stated',
}

export const DEGREES: Degree[] = ["Associate's", "Bachelor's", "Master's", 'MBA', 'PhD']

const RANGE_TO_GROUP: Record<string, SizeGroup> = {
  '1-10': 'startup',
  '11-50': 'startup',
  '51-200': 'small',
  '201-500': 'small',
  '501-1000': 'mid',
  '1001-5000': 'mid',
  '5001-10000': 'large',
  '10001+': 'large',
}

export const sizeGroup = (range?: string): SizeGroup => RANGE_TO_GROUP[range ?? ''] ?? 'unknown'

/** "1001-5000" becomes "1,001 to 5,000 people". */
export function sizeWords(range?: string): string {
  if (!range) return 'Size unknown'
  const [low, high] = range
    .replace('+', '')
    .split('-')
    .map((n) => Number(n).toLocaleString('en-US'))
  return high ? `${low} to ${high} people` : `${low} people or more`
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`
}

/** A distance as a whole number and its unit: 8.6 becomes ["9", "miles"]. */
export function distance(miles: number): [string, string] {
  if (miles < 1) return ['<1', 'mile']
  const whole = Math.round(miles)
  return [whole.toLocaleString('en-US'), whole === 1 ? 'mile' : 'miles']
}

/** "Bachelor's or Master's". */
export function either(words: string[]): string {
  return words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`
}
