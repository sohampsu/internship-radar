import type { SizeGroup } from '../data/types'
import { SIZES } from '../lib/labels'

/** Company size as four rising bars. Unknown is an outline, so it never looks like "small". */
export function SizeBars({ size, label = true }: { size: SizeGroup; label?: boolean }) {
  const { name, detail, bars } = SIZES[size]
  return (
    <svg
      className="size-bars"
      width="25"
      height="18"
      viewBox="0 0 25 18"
      role={label ? 'img' : undefined}
      aria-label={label ? `${name}, ${detail}` : undefined}
      aria-hidden={label ? undefined : true}
    >
      {label && <title>{`${name}, ${detail}`}</title>}
      {[6, 10, 14, 18].map((height, i) =>
        bars ? (
          <rect
            key={height}
            x={i * 6.5}
            y={18 - height}
            width="5"
            height={height}
            rx="1"
            fill="currentColor"
            opacity={i < bars ? 1 : 0.2}
          />
        ) : (
          <rect
            key={height}
            x={i * 6.5 + 0.5}
            y={18 - height + 0.5}
            width="4"
            height={height - 1}
            rx="0.8"
            fill="none"
            stroke="currentColor"
            opacity="0.45"
          />
        ),
      )}
    </svg>
  )
}
