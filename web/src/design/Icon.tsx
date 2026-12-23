/** Small line icons, drawn on a 20 by 20 grid with one stroke weight. */
const PATHS = {
  back: 'M12 4 6 10l6 6',
  close: 'M5 5l10 10M15 5 5 15',
  down: 'M5 8l5 5 5-5',
  check: 'M4 10.5 8 14.5 16 6',
  plus: 'M10 4v12M4 10h12',
  out: 'M8 5H5v10h10v-3M11 4h5v5M16 4l-7 7',
  hide: 'M3 3l14 14M8 4.9A8.6 8.6 0 0 1 18 10a12 12 0 0 1-2 2.700M12.100 12.200A3 3 0 0 1 7.800 7.900M5 6.400A12 12 0 0 0 2 10a8.700 8.700 0 0 0 8 5.200 8 8 0 0 0 3.500-.800',
  info: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM10 9.300v4M10 6.700v.010',
  search: 'M9 15A6 6 0 1 0 9 3a6 6 0 0 0 0 12ZM17 17l-3.800-3.800',
  pin: 'M10 17.500s5.500-4.700 5.500-9a5.500 5.500 0 0 0-11 0c0 4.300 5.500 9 5.500 9ZM10 10.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  sun: 'M10 13.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM10 2v1.500M10 16.500V18M2 10h1.500M16.500 10H18M4.300 4.300l1.100 1.100M14.600 14.600l1.100 1.100M15.700 4.300l-1.100 1.100M5.400 14.600l-1.100 1.100',
  moon: 'M16.500 11.700A6.900 6.900 0 0 1 8.300 3.500a6.900 6.900 0 1 0 8.200 8.200Z',
  bookmark: 'M5.500 3.500h9V17L10 13.500 5.500 17Z',
  calendar: 'M4 5.500h12v11H4ZM4 9h12M7 3.500v3M13 3.500v3',
  trash: 'M4 6h12M8 6V4h4v2M5.500 6l.700 10.500h7.600L14.500 6',
  filter: 'M3 6h14M6 10.500h8M8.500 15h3',
  map: 'M7.500 4 3 5.800v10.200l4.500-1.800 5 1.800 4.500-1.800V4l-4.500 1.800ZM7.500 4v10.200M12.500 5.800V16',
  list: 'M7 5.500h10M7 10h10M7 14.500h10M3.500 5.500h.010M3.500 10h.010M3.500 14.500h.010',
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 20, fill }: { name: IconName; size?: number; fill?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill={fill ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
