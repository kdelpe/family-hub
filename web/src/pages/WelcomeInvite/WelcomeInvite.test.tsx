import { QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { authKeys, followSessionChanges, type LinkPreview } from '../../api/auth'
import { createQueryClient } from '../../api/queryClient'
import { Login } from '../Login/Login'
import { WelcomeInvite } from './WelcomeInvite'

const invite: LinkPreview = {
  purpose: 'invite',
  invitee_email: 'darline.monestime@example.com',
  invitee_first_name: 'Darline',
  from_name: 'Nadège Pluviose',
}
const reset: LinkPreview = { ...invite, purpose: 'password_reset', invitee_first_name: null, from_name: null }
const invalidToken = () => Response.json({ error: { code: 'invalid_token', message: 'x' } }, { status: 400 })
const user = { id: '01890000-0000-7000-8000-000000000001', email: invite.invitee_email, role: 'member' }

type Answers = { preview?: Response; reset?: Response; login?: Response }

function renderPage(answers: Answers, url = '/auth/set-password#t=link-token') {
  const fetch = vi.fn((path: string) => {
    switch (path) {
      case '/api/auth/invite/preview':
        return Promise.resolve(answers.preview ?? Response.json(invite))
      case '/api/auth/password/reset':
        return Promise.resolve(answers.reset ?? new Response(null, { status: 204 }))
      default:
        return Promise.resolve(answers.login ?? Response.json(user))
    }
  })
  vi.stubGlobal('fetch', fetch)
  const client = createQueryClient()
  const router = createMemoryRouter(
    [
      { path: '/auth/set-password', element: <WelcomeInvite /> },
      { path: '/auth/login', element: <Login /> },
      { path: '/setup', element: <p>Setup page</p> },
      { path: '/', element: <p>Home page</p> },
    ],
    { initialEntries: [url] },
  )
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { fetch, router, client }
}

function choose(password: string, confirm = password) {
  fireEvent.change(screen.getByLabelText('New Password'), { target: { value: password } })
  fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: confirm } })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('WelcomeInvite', () => {
  it.each([
    { name: 'no token in the link', url: '/auth/set-password', answers: {}, why: 'Open it again from your email.' },
    { name: 'a used or expired link', url: undefined, answers: { preview: invalidToken() }, why: 'It may have expired or already been used.' },
  ])('explains $name', async ({ url, answers, why }) => {
    renderPage(answers, url)

    expect(await screen.findByRole('heading', { name: 'This link doesn’t work anymore' })).toBeInTheDocument()
    expect(screen.getByText(why)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to sign in' })).toHaveAttribute('href', '/auth/login')
  })

  it('welcomes an invitee by name', async () => {
    renderPage({})

    expect(await screen.findByRole('heading', { name: 'Welcome to the family, Darline' })).toBeInTheDocument()
    expect(screen.getByText(/Choose a password to finish setting up your account for/)).toHaveTextContent(invite.invitee_email)
    expect(screen.getByLabelText('New Password')).toHaveAttribute('type', 'text')
  })

  it('takes the token off the address bar once read', async () => {
    const { router } = renderPage({})

    expect(await screen.findByLabelText('New Password')).toBeInTheDocument()
    expect(router.state.location.hash).toBe('')
  })

  it('drops the token on Back, so an earlier entry never uses a later link', async () => {
    const { router } = renderPage({})
    await screen.findByLabelText('New Password')
    await act(() => router.navigate('/auth/set-password#t=new-token'))
    await vi.waitFor(() => expect(router.state.location.hash).toBe(''))

    await act(() => router.navigate(-1))

    expect(await screen.findByRole('heading', { name: 'This link doesn’t work anymore' })).toBeInTheDocument()
  })

  it('reads a new link pasted into the same tab', async () => {
    const { router } = renderPage({}, '/auth/set-password')
    await screen.findByRole('heading', { name: 'This link doesn’t work anymore' })

    await act(() => router.navigate('/auth/set-password#t=new-token'))

    expect(await screen.findByLabelText('New Password')).toBeInTheDocument()
    expect(router.state.location.hash).toBe('')
  })

  it('gives a failed link check a heading and a way to try again', async () => {
    renderPage({ preview: Response.json({ error: { code: 'rate_limited', message: 'x' } }, { status: 429 }) })

    expect(await screen.findByRole('heading', { name: 'Welcome' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('drops the token when the address changes to one without a link', async () => {
    const { router } = renderPage({})
    await screen.findByLabelText('New Password')

    await act(() => router.navigate('/auth/set-password'))

    expect(await screen.findByText('Open it again from your email.')).toBeInTheDocument()
  })

  it('announces a refusal again when the same short password is resubmitted', async () => {
    renderPage({})
    await screen.findByLabelText('New Password')
    choose('kafe')
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }))
    const first = screen.getByRole('alert')

    fireEvent.click(screen.getByRole('button', { name: 'Save password' }))

    expect(screen.getByRole('alert')).not.toBe(first)
  })

  it('welcomes an invitee without names yet', async () => {
    renderPage({ preview: Response.json({ ...invite, invitee_first_name: null, from_name: null }) })

    expect(await screen.findByRole('heading', { name: 'Welcome to the family' })).toBeInTheDocument()
  })

  it('asks for a new password on a reset link', async () => {
    renderPage({ preview: Response.json(reset) })

    expect(await screen.findByRole('heading', { name: 'Choose a new password' })).toBeInTheDocument()
    expect(screen.getByText(/Choose a new password for/)).toHaveTextContent(reset.invitee_email)
  })

  it.each([
    { name: 'a short password', password: 'kafe', rule: 'Use at least 8 characters.' },
    { name: 'an empty field', password: '', rule: 'Use at least 8 characters.' },
    { name: 'a password over the limit', password: 'k'.repeat(129), rule: 'Use at most 128 characters.' },
  ])('refuses $name before asking the server', async ({ password, rule }) => {
    const { fetch } = renderPage({})
    await screen.findByLabelText('New Password')

    choose(password)
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }))

    expect(screen.getByRole('alert')).toHaveTextContent(rule)
    expect(screen.getByText(rule)).toHaveAttribute('id', 'wi-pw-error')
    expect(screen.getByLabelText('New Password')).toHaveAttribute('aria-describedby', 'wi-pw-error')
    expect(fetch).not.toHaveBeenCalledWith('/api/auth/password/reset', expect.anything())
  })

  it('shows a password the server refuses under the field', async () => {
    renderPage({ reset: Response.json({ error: { code: 'password_too_common', message: 'x' } }, { status: 400 }) })
    await screen.findByLabelText('New Password')

    choose('password123')
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }))

    expect(await screen.findByText('That password is too common — try a short phrase.')).toBeInTheDocument()
    expect(screen.getByLabelText('New Password')).toHaveAttribute('aria-invalid', 'true')
  })

  it.each([
    {
      name: 'an invitee signs in for the first time, then goes on to setup',
      preview: invite,
      firstSignIn: true,
      says: 'Your password is set. Sign in to finish setting up your account.',
      next: 'Setup page',
    },
    {
      name: 'a reset signs in, then goes home',
      preview: reset,
      firstSignIn: false,
      says: 'Your new password is saved. Sign in with it.',
      next: 'Home page',
    },
  ])('$name', async ({ preview, firstSignIn, says, next }) => {
    const { fetch, client } = renderPage({
      preview: Response.json(preview),
      login: Response.json({ ...user, first_sign_in: firstSignIn || undefined }),
    })
    await screen.findByLabelText('New Password')
    // Left by whoever used this browser before.
    client.setQueryData(['persons', 'nadege'], { cached: true })
    client.setQueryData(authKeys.me, { ...user, id: 'someone-before' })

    choose('mango tree on rue sainte-anne')
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }))

    expect(await screen.findByText(says)).toBeInTheDocument()
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(says)
    expect(fetch).toHaveBeenCalledWith('/api/auth/password/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'link-token', password: 'mango tree on rue sainte-anne' }),
    })
    expect(client.getQueryData(['persons', 'nadege'])).toBeUndefined()
    expect(client.getQueryData(authKeys.me)).toBeUndefined()
    expect(screen.getByLabelText('Email')).toHaveValue(invite.invitee_email)
    expect(screen.getByLabelText('Password')).toHaveFocus()

    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'mango tree on rue sainte-anne' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByText(next)).toBeInTheDocument()
  })

  it('asks for the same password twice before saving', async () => {
    const { fetch } = renderPage({})
    await screen.findByLabelText('New Password')

    choose('mango tree on rue sainte-anne', 'mango tree on rue sainte-ann')
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }))

    expect(screen.getByRole('alert')).toHaveTextContent('The passwords don’t match.')
    expect(screen.getByLabelText('Confirm Password')).toHaveFocus()
    expect(screen.getByLabelText('Confirm Password')).toHaveAttribute('aria-invalid', 'true')
    expect(fetch).not.toHaveBeenCalledWith('/api/auth/password/reset', expect.anything())
  })

  it('explains a link that stopped working while the page was open', async () => {
    renderPage({ reset: invalidToken() })
    await screen.findByLabelText('New Password')

    choose('mango tree on rue sainte-anne')
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }))

    expect(await screen.findByRole('heading', { name: 'This link doesn’t work anymore' })).toHaveFocus()
    expect(document.title).toBe('This link doesn’t work anymore — Pluviose Family Hub')
  })

  it('keeps a half-typed password when someone signs in from another tab', async () => {
    const { fetch, client } = renderPage({})
    const stop = followSessionChanges(client)
    await screen.findByLabelText('New Password')
    choose('mango tree on rue sainte-anne')

    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'fh-session-changed', newValue: '1' }))
    })

    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(screen.getByLabelText('New Password')).toHaveValue('mango tree on rue sainte-anne')
    // The preview endpoint is rate-limited, so the link isn't checked a second time either.
    expect(fetch.mock.calls.filter(([path]) => path === '/api/auth/invite/preview')).toHaveLength(1)
    stop()
  })
})
