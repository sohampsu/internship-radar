import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Icon } from './Icon'

interface Props {
  label: ReactNode
  /** Shown as active, for a filter that is narrowing the list. */
  on?: boolean
  className?: string
  align?: 'left' | 'right'
  /** Read out in place of the visible label when that isn't enough on its own. */
  name?: string
  children: ReactNode | ((close: () => void) => ReactNode)
}

/** A button that opens a small panel. Escape or a press outside closes it. */
export function Popover({ label, on, className = 'chip', align = 'left', name, children }: Props) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const id = useId()

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false)
    }
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', key, true)
    }
  }, [open])

  const close = () => {
    setOpen(false)
    button.current?.focus()
  }

  return (
    <div className="pop-wrap" ref={wrap}>
      <button
        ref={button}
        type="button"
        className={`${className}${on ? ' on' : ''}`}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={name}
        onClick={() => setOpen(!open)}
      >
        {label}
        <Icon name="down" size={14} />
      </button>
      {open && (
        <div className={`pop ${align}`} id={id}>
          {typeof children === 'function' ? children(close) : children}
        </div>
      )}
    </div>
  )
}
