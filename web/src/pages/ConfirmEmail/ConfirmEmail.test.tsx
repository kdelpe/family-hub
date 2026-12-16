import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { startSession, type User } from '../../api/auth'
import { ConfirmEmail } from './ConfirmEmail'

function SignIn() {
  const { state } = useLocation()
  return <p>Sign in page: {JSON.stringify(state)}</p>
}

let router: ReturnType<typeof createMemoryRouter>

// here: what /auth/me answers after the confirm: nobody (401), someone else signed in on this browser, or an outage.
type Here = 'nobody' | 'someone' | 'unknown'
const meAnswers: Record<Here, () => Response> = {
  nobody: () => new Response(null, { status: 401 }),
  someone: () => Response.json({ id: 'b', email: 'b@example.com' }),
  unknown: () => new Response(null, { status: 503 }),
}

function renderAt(url: string, answer?: { status: number; body?: unknown }, client = new QueryClient(), here: Here = 'nobody') {
  const fetch = vi.fn((input: RequestInfo | URL) =>
    String(input).endsWith('/auth/me')
      ? Promise.resolve(meAnswers[here]())
      : answer
        ? Promise.resolve(new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status }))
        : Promise.reject(new TypeError('Failed to fetch')),
  )
  vi.stubGlobal('fetch', fetch)
  const created = createMemoryRouter(
    [
      { path: '/auth/confirm-email', element: <ConfirmEmail /> },
      { path: '/auth/login', element: <SignIn /> },
    ],
    { initialEntries: [url] },
  )
  router = created
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={created} />
    </QueryClientProvider>,
  )
  return { fetch }
}

function confirmWith(password: string) {
  fireEvent.change(screen.getByLabelText('Current password'), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: 'Confirm my new email' }))
}

afterEach(() => vi.unstubAllGlobals())

describe('ConfirmEmail', () => {
  it('waits for a click, then sends them to sign in with the new email', async () => {
    const { fetch } = renderAt('/auth/confirm-email#t=abc', { status: 200, body: { email: 'new@example.com' } })
    expect(fetch).not.toHaveBeenCalled()

    confirmWith('my password')

    expect(await screen.findByText(/Sign in page/)).toHaveTextContent('{"notice":"email","email":"new@example.com"}')
    expect(JSON.parse(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toEqual({ token: 'abc', current_password: 'my password' })
  })

  it.each([
    { name: 'an old or used link', answer: { status: 400, body: { error: { code: 'invalid_token', message: 'x' } } }, heading: 'This link isn’t working' },
    { name: 'too many wrong passwords', answer: { status: 400, body: { error: { code: 'link_locked', message: 'x' } } }, heading: 'This link isn’t working' },
    { name: 'an email taken meanwhile', answer: { status: 409, body: { error: { code: 'email_taken', message: 'x' } } }, heading: 'Someone else uses that email now' },
  ])('says so for $name', async ({ answer, heading }) => {
    renderAt('/auth/confirm-email#t=abc', answer)
    confirmWith('my password')
    expect(await screen.findByRole('heading', { name: heading })).toHaveFocus()
  })

  it('takes the token off the address bar but still uses it', async () => {
    const { fetch } = renderAt('/auth/confirm-email#t=abc', { status: 200, body: { email: 'new@example.com' } })
    await vi.waitFor(() => expect(router.state.location.hash).toBe(''))

    confirmWith('my password')

    await screen.findByText(/Sign in page/)
    expect(JSON.parse(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toEqual({ token: 'abc', current_password: 'my password' })
  })

  it('asks to open the email again when reloaded, as the token is kept nowhere', () => {
    renderAt('/auth/confirm-email')
    expect(screen.getByRole('heading', { name: 'This link isn’t working' })).toBeInTheDocument()
    expect(screen.getByText('Open it again from your email.')).toBeInTheDocument()
  })
  it('drops the token on Back, so an earlier entry never confirms a later link', async () => {
    renderAt('/auth/confirm-email#t=old')
    await vi.waitFor(() => expect(router.state.location.hash).toBe(''))
    await act(() => router.navigate('/auth/confirm-email#t=new'))
    await vi.waitFor(() => expect(router.state.location.hash).toBe(''))

    await act(() => router.navigate(-1))

    expect(screen.getByText('Open it again from your email.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'This link isn’t working' })).toHaveFocus()
  })

  it('resets, not removes, what was fetched when the link has left the page before the answer', async () => {
    const client = new QueryClient()
    client.setQueryData(['persons'], ['someone'])
    renderAt('/auth/confirm-email#t=old', undefined, client)
    let answer: (r: Response) => void = () => {}
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) =>
        String(input).endsWith('/auth/me') ? Promise.resolve(new Response(null, { status: 401 })) : new Promise<Response>((resolve) => (answer = resolve)),
      ),
    )
    confirmWith('my password')
    await screen.findByRole('button', { name: 'Confirming…' })
    await act(() => router.navigate('/auth/confirm-email#t=new'))

    await act(async () => answer(new Response(JSON.stringify({ email: 'new@example.com' }), { status: 200 })))

    expect(router.state.location.pathname).toBe('/auth/confirm-email')
    const persons = client.getQueryCache().find({ queryKey: ['persons'] })
    expect(persons).toBeDefined()
    expect(persons?.state.data).toBeUndefined()
  })

  it.each([
    { here: 'someone' as const, says: 'Whoever is signed in on this browser stays signed in.', keeps: true },
    { here: 'unknown' as const, says: null, keeps: false },
  ])('stays on the page when someone may be signed in here ($here), and says the change is done', async ({ here, says, keeps }) => {
    const client = new QueryClient()
    client.setQueryData(['persons'], ['someone'])
    renderAt('/auth/confirm-email#t=abc', { status: 200, body: { email: 'new@example.com' } }, client, here)

    confirmWith('my password')

    expect(await screen.findByRole('heading', { name: 'Your email is changed' })).toHaveFocus()
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('From now on, sign in with new@example.com.')
    if (says) {
      expect(status).toHaveTextContent(says)
    } else {
      expect(status).not.toHaveTextContent('stays signed in')
    }
    expect(router.state.location.pathname).toBe('/auth/confirm-email')
    // Unsure: what was fetched here may be the changed login's, so it's read again.
    expect(client.getQueryData(['persons'])).toEqual(keeps ? ['someone'] : undefined)
  })

  it('drops what this tab fetched when someone other than it knew is signed in now', async () => {
    const client = new QueryClient()
    client.setQueryData(['auth', 'me'], { id: 'a', email: 'a@example.com' })
    client.setQueryData(['persons'], ['a’s'])
    renderAt('/auth/confirm-email#t=abc', { status: 200, body: { email: 'new@example.com' } }, client, 'someone')

    confirmWith('my password')

    expect(await screen.findByRole('heading', { name: 'Your email is changed' })).toBeInTheDocument()
    expect(client.getQueryData(['persons'])).toBeUndefined()
    expect(router.state.location.pathname).toBe('/auth/confirm-email')
  })

  it('ignores a stale answer when another tab signed in meanwhile', async () => {
    const client = new QueryClient()
    renderAt('/auth/confirm-email#t=abc', { status: 200, body: { email: 'new@example.com' } }, client)
    const confirmAnswer = Response.json({ email: 'new@example.com' })
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        if (!String(input).endsWith('/auth/me')) {
          return Promise.resolve(confirmAnswer)
        }
        // Another tab signs someone in while this check is on its way; its 401 is about the old session.
        startSession(client, { id: 'b', email: 'b@example.com' } as User)
        client.setQueryData(['persons'], ['theirs'])
        return Promise.resolve(new Response(null, { status: 401 }))
      }),
    )

    confirmWith('my password')

    expect(await screen.findByRole('heading', { name: 'Your email is changed' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/auth/confirm-email')
    expect(client.getQueryData(['persons'])).toEqual(['theirs'])
  })

  it('ignores a delayed answer about the old account when another tab signed in meanwhile', async () => {
    const client = new QueryClient()
    client.setQueryData(['auth', 'me'], { id: 'a', email: 'a@example.com' })
    renderAt('/auth/confirm-email#t=abc', { status: 200, body: { email: 'new@example.com' } }, client)
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        if (!String(input).endsWith('/auth/me')) {
          return Promise.resolve(Response.json({ email: 'new@example.com' }))
        }
        startSession(client, { id: 'b', email: 'b@example.com' } as User)
        client.setQueryData(['persons'], ['theirs'])
        return Promise.resolve(Response.json({ id: 'a', email: 'a@example.com' }))
      }),
    )

    confirmWith('my password')

    expect(await screen.findByRole('heading', { name: 'Your email is changed' })).toBeInTheDocument()
    expect(client.getQueryData(['persons'])).toEqual(['theirs'])
  })

  it('asks for the current password before sending anything', () => {
    const { fetch } = renderAt('/auth/confirm-email#t=abc', { status: 200, body: { email: 'new@example.com' } })

    fireEvent.click(screen.getByRole('button', { name: 'Confirm my new email' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Enter your current password.')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('says a wrong password and keeps the link usable', async () => {
    renderAt('/auth/confirm-email#t=abc', { status: 400, body: { error: { code: 'wrong_password', message: 'x' } } })

    confirmWith('not it')

    expect(await screen.findByRole('alert')).toHaveTextContent('That’s not your current password.')
    expect(screen.getByLabelText('Current password')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('button', { name: 'Confirm my new email' })).toBeInTheDocument()
  })

  it('starts fresh when another link opens in the same tab', async () => {
    renderAt('/auth/confirm-email#t=old', { status: 400, body: { error: { code: 'invalid_token', message: 'x' } } })
    confirmWith('my password')
    await screen.findByRole('heading', { name: 'This link isn’t working' })

    await act(() => router.navigate('/auth/confirm-email#t=new'))

    expect(screen.getByRole('button', { name: 'Confirm my new email' })).toBeInTheDocument()
  })
})
