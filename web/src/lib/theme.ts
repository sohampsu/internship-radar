import type { Theme } from '../map/style'
import { createStore, useStore } from './store'

type Choice = Theme | 'auto'
const choice = createStore<Choice>('auto', {
  key: 'internship-radar-theme',
  read: (saved) => (saved === 'light' || saved === 'dark' ? saved : 'auto'),
})
const dark = typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-color-scheme: dark)')
const theme = createStore<Theme>('light')

function apply(): void {
  const picked = choice.get()
  const next = picked === 'auto' ? (dark?.matches ? 'dark' : 'light') : picked
  document.documentElement.dataset.theme = next
  theme.set(() => next)
}

export function startTheme(): void {
  apply()
  choice.subscribe(apply)
  dark?.addEventListener('change', apply)
  // Whatever the page says wins, in case something around the app sets it.
  new MutationObserver(() => {
    const now = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
    theme.set(() => now)
  }).observe(document.documentElement, { attributeFilter: ['data-theme'] })
}

export const switchTheme = () => choice.set(() => (theme.get() === 'dark' ? 'light' : 'dark'))
export const useTheme = () => useStore(theme)
