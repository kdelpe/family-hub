import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PageHead } from './PageHead'

describe('PageHead', () => {
  const tests = [
    { name: 'title only', line: undefined, action: false },
    { name: 'title, line and action', line: 'Every gathering, year by year.', action: true },
  ]
  for (const tt of tests) {
    it(tt.name, () => {
      render(<PageHead title="Events" line={tt.line}>{tt.action && <button type="button">+ New event</button>}</PageHead>)

      expect(screen.getByRole('heading', { level: 1, name: 'Events' })).toBeInTheDocument()
      if (tt.line) {
        expect(screen.getByText(tt.line)).toBeInTheDocument()
      }
      expect(screen.queryByRole('button', { name: '+ New event' }) !== null).toBe(tt.action)
    })
  }
})
