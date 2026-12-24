import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, expect, it, vi } from 'vitest'

import { routes } from './routes'
import { adminPages, menuPages } from './signedInPages'

const maya = { id: 'u1', email: 'maya.pluviose@example.com', role: 'admin', person_id: 'p1' }

// The API as a signed-out visitor meets it, until they sign in.
function stubApi({ personFails = false } = {}) {
  let signedIn = false
  const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }))
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      switch (url) {
        case '/api/auth/login':
          signedIn = true
          return json(200, maya)
        case '/api/auth/me':
          return signedIn ? json(200, maya) : json(401, { error: { code: 'unauthorized', message: 'sign in first' } })
        case '/api/persons/p1':
          return personFails
            ? json(500, { error: { code: 'internal', message: 'x' } })
            : json(200, { id: 'p1', first_name: 'Maya', last_name: 'Pluviose' })
        case '/api/persons/p2':
          return json(200, { id: 'p2', first_name: 'Nadège', last_name: 'Pluviose' })
        default:
          return json(404, { error: { code: 'not_found', message: 'not found' } })
      }
    }),
  )
  return {
    signIn: () => {
      signedIn = true
    },
  }
}

function renderAt(path: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </QueryClientProvider>,
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

it.each([
  { path: '/auth/login', heading: 'Lakay Se Lakay' },
  { path: '/auth/request-access', heading: 'Tell us about yourself' },
  { path: '/auth/forgot', heading: 'Forgot your password?' },
  { path: '/auth/set-password', heading: 'This link doesn’t work anymore' },
  { path: '/no-such-page', heading: 'Pluviose Family Hub' },
])('$path shows the page with heading "$heading"', async ({ path, heading }) => {
  renderAt(path)

  expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument()
})

it('/setup walks the signed-in person through getting started', async () => {
  stubApi().signIn()
  renderAt('/setup')

  expect(await screen.findByRole('heading', { name: 'Let the family see who you are' })).toBeInTheDocument()
})

it('/setup sends someone signed out to sign in', async () => {
  stubApi()
  renderAt('/setup')

  expect(await screen.findByRole('heading', { name: 'Lakay Se Lakay' })).toBeInTheDocument()
})

it.each(menuPages)('$path ($label) opens inside the menu', async ({ path, label }) => {
  stubApi().signIn()
  renderAt(path)

  const menu = await screen.findByRole('navigation', { name: 'Main' })
  expect(within(menu).getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page')
})

it.each(adminPages)('$path ($label) opens inside the shell', async ({ path }) => {
  stubApi().signIn()
  renderAt(path)

  expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument()
})

it('Home stays up, greeting without a name, when the person can’t be read', async () => {
  stubApi({ personFails: true }).signIn()
  renderAt('/')

  expect(await screen.findByRole('button', { name: 'Your account' })).toHaveTextContent('M')
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(screen.getByRole('heading', { level: 1, name: /^Good (morning|afternoon|evening)\.$/ })).toBeInTheDocument()
  expect(vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/persons/p1')).toHaveLength(1)
})

it('opens Request access from the welcome screen without replacing the carousel', async () => {
  renderAt('/auth/login')
  const preview = await screen.findByRole('region', { name: 'A glimpse inside' })
  fireEvent.click(screen.getByRole('link', { name: 'Request access' }))
  expect(await screen.findByRole('heading', { name: 'Tell us about yourself' })).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'A glimpse inside' })).toBe(preview)
  fireEvent.click(screen.getByRole('link', { name: 'Back to sign in' }))
  expect(await screen.findByRole('heading', { name: 'Lakay Se Lakay' })).toBeInTheDocument()
})

it('signing in from a page you were sent away from brings you back to it', async () => {
  stubApi()
  renderAt('/members')

  fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
  fireEvent.change(await screen.findByLabelText('Email'), { target: { value: maya.email } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'sample-family-dev' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

  const menu = await screen.findByRole('navigation', { name: 'Main' })
  expect(within(menu).getByRole('link', { name: 'Members' })).toHaveAttribute('aria-current', 'page')
})

it.each(['/people', '/directory'])('%s, which Members replaced, lands on Members', async (path) => {
  const { signIn } = stubApi()
  signIn()
  renderAt(path)

  const menu = await screen.findByRole('navigation', { name: 'Main' })
  // The menu shows before the redirect lands, so wait for it rather than checking once.
  await waitFor(() => expect(within(menu).getByRole('link', { name: 'Members' })).toHaveAttribute('aria-current', 'page'))
  expect(await screen.findByRole('heading', { level: 1, name: 'Members' })).toBeInTheDocument()
})

it('/people/:id/manage, which the profile itself replaced, lands on the profile', async () => {
  const { signIn } = stubApi()
  signIn()
  renderAt('/people/p2/manage')

  expect(await screen.findByRole('heading', { level: 1, name: 'Nadège Pluviose' })).toBeInTheDocument()
})
