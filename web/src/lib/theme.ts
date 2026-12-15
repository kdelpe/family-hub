import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'

const themeKey = 'fh-theme'
const listeners = new Set<() => void>()

// Local storage can throw (private windows, blocked storage); the choice then lasts until the page reloads.
let theme: Theme | null = null
const readTheme = (): Theme => {
  if (theme === null) {
    try {
      theme = localStorage.getItem(themeKey) === 'dark' ? 'dark' : 'light'
    } catch {
      theme = 'light'
    }
  }
  return theme
}

// On <html>, so any page can style itself by it: :root[data-theme='dark'].
export const applyTheme = () => {
  document.documentElement.dataset.theme = readTheme()
}

// Hears a change in another tab for as long as the page lives, so a sign-in page that uses no switch follows too.
// A null key: the whole storage was cleared.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === themeKey || event.key === null) {
      theme = null
      applyTheme()
      listeners.forEach((l) => l())
    }
  })
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const setTheme = (next: Theme) => {
  theme = next
  try {
    localStorage.setItem(themeKey, next)
  } catch {
    // Kept in memory only.
  }
  applyTheme()
  listeners.forEach((l) => l())
}

// Light unless Dark mode is on (design-notes §1), kept in this browser: the pages before sign-in use it too.
export function useTheme(): [Theme, (theme: Theme) => void] {
  return [useSyncExternalStore(subscribe, readTheme, () => 'light'), setTheme]
}

// Tests only: forget the remembered theme, as the module outlives each test.
export function resetTheme() {
  theme = null
}
