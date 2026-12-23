import { useSyncExternalStore } from 'react'

/** A value shared by the whole app, saved in this browser when it is given a key. */
export interface Store<T> {
  get(): T
  set(change: (value: T) => T): void
  subscribe(listener: () => void): () => void
}

interface Options<T> {
  key?: string
  /** Turn whatever was saved, possibly by an older version, into a valid value. */
  read?: (saved: unknown) => T
}

export function createStore<T>(initial: T, { key, read }: Options<T> = {}): Store<T> {
  let value = load()
  const listeners = new Set<() => void>()
  const tell = () => listeners.forEach((listener) => listener())

  function load(): T {
    if (!key || !read) return initial
    try {
      const text = localStorage.getItem(key)
      return text === null ? initial : read(JSON.parse(text))
    } catch {
      return initial
    }
  }

  if (key && typeof window !== 'undefined') {
    // Another tab changed it.
    window.addEventListener('storage', (event) => {
      if (event.key !== key) return
      value = load()
      tell()
    })
  }

  return {
    get: () => value,
    set(change) {
      const next = change(value)
      if (Object.is(next, value)) return
      value = next
      if (key) {
        try {
          localStorage.setItem(key, JSON.stringify(value))
          storage.set(() => ({ ok: true }))
        } catch {
          storage.set(() => ({ ok: false }))
        }
      }
      tell()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

/** False when the browser refuses to save, so the app can say so instead of losing work. */
export const storage: Store<{ ok: boolean }> = createStore({ ok: true })

export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get)
}
