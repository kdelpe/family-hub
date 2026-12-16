import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ConfirmEmail } from './ConfirmEmail'

function SignIn() {
  const { state } = useLocation()
  return <p>Sign in page: {JSON.stringify(state)}</p>
}

let router: ReturnType<typeof createMemoryRouter>

function renderAt(url: string, answer?: { status: number; body?: unknown }, client = new QueryClient()) {
  const fetch = vi.fn(() =>
    answer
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

afterEach(() => vi.unstubAllGlobals())

describe('ConfirmEmail', () => {
  it('waits for a click, then sends them to sign in with the new email', async () => {
    const { fetch } = renderAt('/auth/confirm-email#t=abc', { status: 200, body: { email: 'new@example.com', other_login_here: false } })
    expect(fetch).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Confirm my new email' }))

    expect(await screen.findByText(/Sign in page/)).toHaveTextContent('{"notice":"email","email":"new@example.com"}')
    expect(JSON.parse(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toEqual({ token: 'abc' })
  })

  it.each([
    { name: 'an old or used link', answer: { status: 400, body: { error: { code: 'invalid_token', message: 'x' } } }, heading: 'This link isn’t working' },
    { name: 'an email taken meanwhile', answer: { status: 409, body: { error: { code: 'email_taken', message: 'x' } } }, heading: 'Someone else uses that email now' },
  ])('says so for $name', async ({ answer, heading }) => {
    renderAt('/auth/confirm-email#t=abc', answer)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm my new email' }))
    expect(await screen.findByRole('heading', { name: heading })).toHaveFocus()
  })

  it('takes the token off the address bar but still uses it', async () => {
    const { fetch } = renderAt('/auth/confirm-email#t=abc', { status: 200, body: { email: 'new@example.com', other_login_here: false } })
    await vi.waitFor(() => expect(router.state.location.hash).toBe(''))

    fireEvent.click(screen.getByRole('button', { name: 'Confirm my new email' }))

    await screen.findByText(/Sign in page/)
    expect(JSON.parse(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toEqual({ token: 'abc' })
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
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm my new email' }))
    await screen.findByRole('button', { name: 'Confirming…' })
    await act(() => router.navigate('/auth/confirm-email#t=new'))

    await act(async () => answer(new Response(JSON.stringify({ email: 'new@example.com', other_login_here: false }), { status: 200 })))

    expect(router.state.location.pathname).toBe('/auth/confirm-email')
    const persons = client.getQueryCache().find({ queryKey: ['persons'] })
    expect(persons).toBeDefined()
    expect(persons?.state.data).toBeUndefined()
  })

  it('leaves someone else signed in on this browser, and says the change is done', async () => {
    const client = new QueryClient()
    client.setQueryData(['persons'], ['someone'])
    renderAt('/auth/confirm-email#t=abc', { status: 200, body: { email: 'new@example.com', other_login_here: true } }, client)

    fireEvent.click(screen.getByRole('button', { name: 'Confirm my new email' }))

    expect(await screen.findByRole('heading', { name: 'Your email is changed' })).toHaveFocus()
    expect(screen.getByRole('status')).toHaveTextContent('From now on, sign in with new@example.com.')
    expect(router.state.location.pathname).toBe('/auth/confirm-email')
    expect(client.getQueryData(['persons'])).toEqual(['someone'])
  })

  it('starts fresh when another link opens in the same tab', async () => {
    renderAt('/auth/confirm-email#t=old', { status: 400, body: { error: { code: 'invalid_token', message: 'x' } } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm my new email' }))
    await screen.findByRole('heading', { name: 'This link isn’t working' })

    await act(() => router.navigate('/auth/confirm-email#t=new'))

    expect(screen.getByRole('button', { name: 'Confirm my new email' })).toBeInTheDocument()
  })
})
