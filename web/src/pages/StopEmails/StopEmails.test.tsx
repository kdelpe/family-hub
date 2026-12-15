import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '../../api/queryClient'
import { StopEmails } from './StopEmails'

const token = '0198a3c4-0000-4000-8000-000000000001'

function renderPage(path: string, answer: Response = new Response(null, { status: 204 })) {
  const fetch = vi.fn(() => Promise.resolve(answer))
  vi.stubGlobal('fetch', fetch)
  const router = createMemoryRouter([{ path: '/emails/stop', element: <StopEmails /> }], { initialEntries: [path] })
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return fetch
}

afterEach(() => vi.unstubAllGlobals())

describe('StopEmails', () => {
  it('asks first, so opening the link turns nothing off', () => {
    const fetch = renderPage(`/emails/stop?t=${token}`)

    expect(screen.getByRole('heading', { name: 'Stop reminder emails?' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Keep them' })).toHaveAttribute('href', '/')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('stops them, then points to My profile', async () => {
    const fetch = renderPage(`/emails/stop?t=${token}`)

    fireEvent.click(screen.getByRole('button', { name: 'Stop these emails' }))

    expect(await screen.findByRole('heading', { name: 'You won’t get reminder emails anymore' })).toHaveFocus()
    expect(screen.getByText('Changed your mind? Turn Reminder emails back on in My profile.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to my profile' })).toHaveAttribute('href', '/profile')
    expect(fetch).toHaveBeenCalledWith('/api/emails/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
  })

  it('reads the token even with the email’s comma stuck to the link', async () => {
    const fetch = renderPage(`/emails/stop?t=${token},`)

    fireEvent.click(screen.getByRole('button', { name: 'Stop these emails' }))

    await screen.findByRole('heading', { name: 'You won’t get reminder emails anymore' })
    expect(fetch).toHaveBeenCalledWith('/api/emails/stop', expect.objectContaining({ body: JSON.stringify({ token }) }))
  })

  it.each([
    { name: 'a link the server doesn’t know', path: `/emails/stop?t=${token}`, click: true },
    { name: 'a link with no token', path: '/emails/stop', click: false },
  ])('says so for $name, and offers My profile instead', async ({ path, click }) => {
    renderPage(path, Response.json({ error: { code: 'not_found', message: 'this stop link isn’t valid' } }, { status: 404 }))

    if (click) {
      fireEvent.click(screen.getByRole('button', { name: 'Stop these emails' }))
    }

    const heading = await screen.findByRole('heading', { name: 'This stop link isn’t working' })
    if (click) {
      expect(heading).toHaveFocus()
      expect(screen.getByRole('alert')).toContainElement(heading)
    }
    expect(screen.getByRole('link', { name: 'Go to my profile' })).toHaveAttribute('href', '/profile')
  })
})
