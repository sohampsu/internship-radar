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
}

export const switchTheme = () => choice.set(() => (theme.get() === 'dark' ? 'light' : 'dark'))
export const useTheme = () => useStore(theme)
