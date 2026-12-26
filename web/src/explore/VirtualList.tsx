import { useVirtualizer } from '@tanstack/react-virtual'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

interface Props<T extends { key: string }> {
  label: string
  /** The element that scrolls, or null until it's on the page. */
  scroller: HTMLElement | null
  items: T[]
  /** A first guess at an item's height. The real one is measured once it's drawn. */
  height: (item: T) => number
  children: (item: T) => ReactNode
}

/** A list that only draws what's on screen, so thousands of rows scroll smoothly. */
export function VirtualList<T extends { key: string }>(props: Props<T>) {
  const { label, scroller, items, height, children } = props
  const list = useRef<HTMLDivElement>(null)
  const [margin, setMargin] = useState(0)

  // The list starts below the search controls, whose height changes with the filters.
  useLayoutEffect(() => {
    const element = list.current
    if (!element || !scroller) return
    const measure = () =>
      setMargin(
        Math.round(
          element.getBoundingClientRect().top -
            scroller.getBoundingClientRect().top +
            scroller.scrollTop,
        ),
      )
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(element.parentElement!)
    return () => watch.disconnect()
  }, [scroller, items.length === 0])

  const virtual = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroller,
    estimateSize: (i) => (items[i] ? height(items[i]) : 0),
    getItemKey: (i) => items[i]?.key ?? i,
    overscan: 6,
    scrollMargin: margin,
  })

  return (
    <div
      ref={list}
      className="rows"
      role="list"
      aria-label={label}
      style={{ height: virtual.getTotalSize() }}
    >
      {virtual.getVirtualItems().map((v) => {
        const item = items[v.index]
        return (
          item && (
            <div
              key={v.key}
              ref={virtual.measureElement}
              role="listitem"
              aria-posinset={v.index + 1}
              aria-setsize={items.length}
              data-index={v.index}
              style={{ transform: `translateY(${v.start - margin}px)` }}
            >
              {children(item)}
            </div>
          )
        )
      })}
    </div>
  )
}
