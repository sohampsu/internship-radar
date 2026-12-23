import { useEffect } from 'react'
import { createStore, useStore } from '../lib/store'

interface Message {
  text: string
  undo?: () => void
  at: number
}

const message = createStore<Message | null>(null)

/** Confirm an action in a few words, with a way back when there is one. */
export const say = (text: string, undo?: () => void) =>
  message.set(() => ({ text, undo, at: Date.now() }))

export function Toast() {
  const current = useStore(message)
  useEffect(() => {
    if (!current) return
    const timer = setTimeout(() => message.set(() => null), current.undo ? 8000 : 3500)
    return () => clearTimeout(timer)
  }, [current])
  return (
    <div className="toast-area" role="status">
      {current && (
        <div className="toast" key={current.at}>
          {current.text}
          {current.undo && (
            <button
              type="button"
              onClick={() => {
                current.undo?.()
                message.set(() => null)
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  )
}
