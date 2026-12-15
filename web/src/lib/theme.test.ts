import { afterEach, describe, expect, it, vi } from 'vitest'

import { applyTheme, resetTheme } from './theme'

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
  resetTheme()
  delete document.documentElement.dataset.theme
})

describe('applyTheme at startup', () => {
  it.each([
    { name: 'a saved dark', stored: 'dark', want: 'dark' },
    { name: 'nothing saved', stored: null, want: 'light' },
    { name: 'a saved light', stored: 'light', want: 'light' },
    { name: 'an unknown value', stored: 'sepia', want: 'light' },
  ])('sets $want for $name', ({ stored, want }) => {
    if (stored !== null) {
      localStorage.setItem('fh-theme', stored)
    }

    applyTheme()

    expect(document.documentElement).toHaveAttribute('data-theme', want)
  })

  it('sets light when storage can’t be read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })

    applyTheme()

    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
  })
})
