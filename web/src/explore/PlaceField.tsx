import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { findStarts, type Start } from '../lib/places'

/** Type a town or ZIP code. The list is searched on this device, so nothing typed is sent. */
export function PlaceField({ value, onPick }: { value: Start; onPick: (start: Start) => void }) {
  const [text, setText] = useState<string | null>(null)
  const [found, setFound] = useState<Start[]>([])
  const [at, setAt] = useState(0)
  const [state, setState] = useState<'idle' | 'none' | 'failed'>('idle')
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  const editing = text !== null
  const query = text?.trim() ?? ''

  useEffect(() => {
    if (query.length < 2) {
      setFound([])
      setState('idle')
      return
    }
    let current = true
    findStarts(query)
      .then((list) => {
        if (!current) return
        setFound(list)
        setAt(0)
        setState(list.length ? 'idle' : 'none')
      })
      .catch(() => current && setState('failed'))
    return () => {
      current = false
    }
  }, [query])

  const pick = (start: Start) => {
    onPick(start)
    setText(null)
    input.current?.blur()
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      setText(null)
      input.current?.blur()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const choice = found[at]
      if (choice) pick(choice)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      if (found.length) setAt((at + step + found.length) % found.length)
    }
  }

  return (
    <span className="place">
      <input
        ref={input}
        type="text"
        role="combobox"
        aria-label="Starting point: a town or ZIP code"
        aria-expanded={found.length > 0}
        aria-controls={id}
        aria-autocomplete="list"
        aria-activedescendant={found.length ? `${id}-${at}` : undefined}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        value={text ?? value.label}
        placeholder="Town or ZIP code"
        size={Math.max(9, (text ?? value.label).length)}
        onFocus={(event) => {
          setText('')
          event.currentTarget.select()
        }}
        onBlur={() => setText(null)}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {editing && query.length >= 2 && (
        <ul className="pop place-list" id={id} role="listbox" aria-label="Matching places">
          {found.map((start, i) => (
            <li
              key={`${start.label}${start.lat}`}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === at}
              className={i === at ? 'at' : undefined}
              // Before the field loses focus, which would close the list.
              onPointerDown={(event) => {
                event.preventDefault()
                pick(start)
              }}
              onPointerEnter={() => setAt(i)}
            >
              {start.label}
            </li>
          ))}
          {state === 'none' && <li className="note">No US town or ZIP code matches that.</li>}
          {state === 'failed' && (
            <li className="note">
              The town list didn't load. Check your connection and try again.
            </li>
          )}
        </ul>
      )}
    </span>
  )
}
