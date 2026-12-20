import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { FirstSetup } from './FirstSetup'

type Answer = { status: number; body?: unknown }

const darlineLogin = { id: 'u', email: 'darline@example.com', role: 'member', person_id: 'darline' }
const darline = { id: 'darline', first_name: 'Darline', last_name: 'Pluviose', bio: 'Physical therapist in Miami.', birth_date: null, birth_date_precision: null }

const contact = (id: string, kind: string, value: string, platform: string | null = null) => ({
  id,
  kind,
  platform,
  label: null,
  value,
  visibility: 'hidden',
  href: null,
  shared_with_you: false,
})

function renderPage(over: Record<string, Answer> = {}) {
  const answers: Record<string, Answer> = {
    'GET /api/auth/me': { status: 200, body: darlineLogin },
    'GET /api/persons/darline': { status: 200, body: darline },
    'GET /api/me/contacts': {
      status: 200,
      body: { person_id: 'darline', contacts: [contact('ig', 'social', '@darline.m', 'instagram'), contact('mobile', 'phone', '555-010-6624'), contact('mail', 'email', 'darline@example.com')] },
    },
    ...over,
  }
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    const answer = answers[`${init?.method ?? 'GET'} ${url}`]
    return answer
      ? Promise.resolve(new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status }))
      : Promise.reject(new TypeError('Failed to fetch'))
  })
  vi.stubGlobal('fetch', fetch)
  const router = createMemoryRouter(
    [
      { path: '/setup', element: <FirstSetup /> },
      { path: '/', element: <p>Home page</p> },
      { path: '/tree', element: <p>Tree page</p> },
      { path: '/auth/login', element: <p>Sign in page</p> },
    ],
    { initialEntries: ['/setup'] },
  )
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { answers, fetch, client }
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

const sent = (fetch: ReturnType<typeof renderPage>['fetch'], method: string, url: string) =>
  fetch.mock.calls.filter(([u, init]) => u === url && init?.method === method).map(([, init]) => JSON.parse(String(init?.body)))

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('FirstSetup', () => {
  it('walks through the two steps and back, saving nothing unchanged', async () => {
    const { fetch } = renderPage()
    expect(await screen.findByLabelText('A line or two about you')).toHaveValue('Physical therapist in Miami.')
    expect(screen.getByLabelText('A line or two about you')).toHaveAttribute('maxlength', '150')
    expect(screen.getByText('1 of 2')).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', 'Step 1 of 2')
    expect(screen.getByText('DP')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument()

    click('Continue')
    expect(screen.getByRole('heading', { name: 'How can family reach you?' })).toHaveFocus()
    expect(screen.getByText('2 of 2')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Skip for now' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()

    click('Back')
    expect(screen.getByRole('heading', { name: 'Let the family see who you are' })).toHaveFocus()
    expect(sent(fetch, 'PATCH', '/api/persons/darline')).toEqual([])
  })

  it('saves a changed story on Continue', async () => {
    const { fetch } = renderPage({ 'PATCH /api/persons/darline': { status: 200, body: { ...darline, bio: 'Always bringing the pikliz.' } } })
    fireEvent.change(await screen.findByLabelText('A line or two about you'), { target: { value: ' Always bringing the pikliz. ' } })

    click('Continue')

    expect(await screen.findByRole('heading', { name: 'How can family reach you?' })).toHaveFocus()
    expect(sent(fetch, 'PATCH', '/api/persons/darline')).toEqual([{ bio: 'Always bringing the pikliz.' }])
  })

  it('follows a story refreshed meanwhile, and doesn’t write the old one back', async () => {
    const { answers, fetch, client } = renderPage()
    await screen.findByLabelText('A line or two about you')
    answers['GET /api/persons/darline'] = { status: 200, body: { ...darline, bio: 'Moved to Orlando.' } }

    await act(() => client.invalidateQueries({ queryKey: ['persons', 'darline'] }))

    await vi.waitFor(() => expect(screen.getByLabelText('A line or two about you')).toHaveValue('Moved to Orlando.'))
    click('Continue')
    expect(screen.getByRole('heading', { name: 'How can family reach you?' })).toBeInTheDocument()
    expect(sent(fetch, 'PATCH', '/api/persons/darline')).toEqual([])
  })

  it('stays on the story, saying why, when it can’t be saved', async () => {
    renderPage({ 'PATCH /api/persons/darline': { status: 400, body: { error: { code: 'validation_error', message: 'invalid person: bio is too long' } } } })
    fireEvent.change(await screen.findByLabelText('A line or two about you'), { target: { value: 'Too long' } })

    click('Continue')

    expect(await screen.findByRole('alert')).toHaveTextContent('Bio is too long.')
    expect(screen.getByText('1 of 2')).toBeInTheDocument()
  })

  it('clears a failed save’s message when you skip the story', async () => {
    renderPage({ 'PATCH /api/persons/darline': { status: 400, body: { error: { code: 'validation_error', message: 'invalid person: bio is too long' } } } })
    fireEvent.change(await screen.findByLabelText('A line or two about you'), { target: { value: 'Too long' } })
    click('Continue')
    await screen.findByRole('alert')

    click('Skip for now')
    click('Back')

    expect(screen.getByText('1 of 2')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('skips the story without saving it', async () => {
    const { fetch } = renderPage()
    fireEvent.change(await screen.findByLabelText('A line or two about you'), { target: { value: 'Not yet' } })

    click('Skip for now')

    expect(screen.getByRole('heading', { name: 'How can family reach you?' })).toBeInTheDocument()
    expect(sent(fetch, 'PATCH', '/api/persons/darline')).toEqual([])
  })

  it.each([
    { name: 'Phone', id: 'mobile', visibility: 'on_request', on: 'Family can ask' },
    { name: 'Email', id: 'mail', visibility: 'family', on: 'Visible to family' },
    { name: 'Instagram', id: 'ig', visibility: 'family', on: 'Visible to family' },
  ])('lists your $name as Only me and turns it on as "$on"', async ({ name, id, visibility, on }) => {
    const rows = { mobile: contact('mobile', 'phone', '555-010-6624'), mail: contact('mail', 'email', 'darline@example.com'), ig: contact('ig', 'social', '@darline.m', 'instagram') }
    const saved = { ...rows[id as keyof typeof rows], visibility }
    const { answers, fetch } = renderPage({ [`PATCH /api/me/contacts/${id}`]: { status: 200, body: saved } })
    await screen.findByLabelText('A line or two about you')
    click('Continue')
    const toggle = await screen.findByRole('switch', { name })
    expect(toggle).not.toBeChecked()
    expect(toggle).toHaveAccessibleDescription('Only me')

    // As the server lists it once saved.
    answers['GET /api/me/contacts'] = { status: 200, body: { person_id: 'darline', contacts: Object.values(rows).map((r) => (r.id === id ? saved : r)) } }
    fireEvent.click(toggle)

    await vi.waitFor(() => expect(screen.getByRole('switch', { name })).toHaveAccessibleDescription(on))
    expect(screen.getByRole('switch', { name })).toBeChecked()
    expect(sent(fetch, 'PATCH', `/api/me/contacts/${id}`)).toEqual([{ visibility }])
  })

  it('stays on the step while a switch saves, so a failure is never missed', async () => {
    let finish: (r: Response) => void = () => {}
    const { fetch } = renderPage()
    const yours = fetch.getMockImplementation()!
    fetch.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === 'PATCH' ? new Promise<Response>((resolve) => (finish = resolve)) : yours(url, init),
    )
    await screen.findByLabelText('A line or two about you')
    click('Continue')
    const toggle = await screen.findByRole('switch', { name: 'Phone' })
    fireEvent.click(toggle)
    await vi.waitFor(() => expect(toggle).toHaveAttribute('aria-disabled', 'true'))

    click('Back')
    fireEvent.click(screen.getByRole('link', { name: 'See my family tree' }))
    expect(screen.getByText('2 of 2')).toBeInTheDocument()
    await act(async () => finish(new Response(JSON.stringify({ error: { code: 'internal', message: 'x' } }), { status: 500 })))

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong')
    fireEvent.click(screen.getByRole('link', { name: 'See my family tree' }))
    expect(screen.getByText('Tree page')).toBeInTheDocument()
  })

  it('lists your rows in the usual order', async () => {
    renderPage()
    await screen.findByLabelText('A line or two about you')
    click('Continue')

    await screen.findByRole('switch', { name: 'Phone' })
    expect(screen.getAllByRole('switch').map((s) => s.getAttribute('aria-labelledby') && document.getElementById(s.getAttribute('aria-labelledby')!)?.textContent)).toEqual([
      'Phone',
      'Email',
      'Instagram',
    ])
  })

  it('says where to add details when there are none', async () => {
    renderPage({ 'GET /api/me/contacts': { status: 200, body: { person_id: 'darline', contacts: [] } } })
    await screen.findByLabelText('A line or two about you')
    click('Continue')

    expect(await screen.findByText('Nothing here yet. You can add a phone, email or address on My profile.')).toBeInTheDocument()
  })

  it('ends on the family tree', async () => {
    renderPage()
    await screen.findByLabelText('A line or two about you')
    click('Continue')

    fireEvent.click(screen.getByRole('link', { name: 'See my family tree' }))

    expect(screen.getByText('Tree page')).toBeInTheDocument()
  })

  it.each([
    { name: 'goes to sign in when signed out', me: { status: 401, body: { error: { code: 'unauthorized', message: 'sign in first' } } }, lands: 'Sign in page' },
    { name: 'goes home for a login linked to nobody', me: { status: 200, body: { ...darlineLogin, person_id: null } }, lands: 'Home page' },
  ])('$name', async ({ me, lands }) => {
    renderPage({ 'GET /api/auth/me': me })

    expect(await screen.findByText(lands)).toBeInTheDocument()
  })
})
