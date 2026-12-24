import { act, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useMotionPaused } from '../../lib/motion'
import { Postcards } from './Postcards'

const cards = ['One', 'Two', 'Three'].map((caption) => ({ image: '/x.webp', position: 'center', caption }))

describe('Postcards', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    renderHook(() => useMotionPaused()).result.current[1](false)
  })

  const tests = [
    { name: 'moves the next postcard forward every few seconds', paused: false, after: 'Three' },
    { name: 'stays still under Pause motion', paused: true, after: null },
  ]
  for (const tt of tests) {
    it(tt.name, () => {
      renderHook(() => useMotionPaused()).result.current[1](tt.paused)
      render(<Postcards cards={cards} />)
      expect(screen.getByText('One')).toBeInTheDocument()
      expect(screen.getByText('Two')).toBeInTheDocument()

      act(() => vi.advanceTimersByTime(7000))

      if (tt.after) {
        expect(screen.getByText(tt.after)).toBeInTheDocument()
      } else {
        expect(screen.queryByText('Three')).toBeNull()
      }
    })
  }
})
