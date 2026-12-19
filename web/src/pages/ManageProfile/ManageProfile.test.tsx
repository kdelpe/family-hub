import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Member } from '../../api/admin'
import { authKeys } from '../../api/auth'
import type { ContactMethod } from '../../api/contacts'
import type { Person } from '../../api/persons'
import { ManageProfile } from './ManageProfile'

const rose: Person = {
  id: 'nadege',
  first_name: 'Nadège',
  middle_name: 'Marie',
  last_name: 'Pluviose',
  nickname: 'Grann',
  maiden_name: 'Monestime',
  birth_place: null,
  gender: 'female',
  birth_date: '1948-02-02',
  birth_date_precision: 'day',
  death_date: null,
  death_date_precision: null,
  is_deceased: false,
  bio: 'Taught third grade for thirty years.',
  avatar_media_id: null,
}

const withLogin = [
  { id: 'u2', email: 'nadege@example.com', role: 'member', person: { id: 'nadege', first_name: 'Nadège', last_name: 'Pluviose' }, status: 'active', invite_expires_at: null },
] as Member[]

const phone: ContactMethod = {
  id: 'c1',
  kind: 'phone',
  platform: null,
  label: 'Mobile',
  value: '(555) 010-4402',
  visibility: 'hidden',
  href: null,
  shared_with_you: false,
}

type Answer = { status: number; body?: unknown }

function renderPage({
  role = 'admin',
  personId = 'maya',
  members = [],
  answers = {},
}: {
  role?: 'member' | 'admin'
  personId?: string
  members?: Member[]
  answers?: Record<string, Answer | Answer[]>
} = {}) {
  const all: Record<string, Answer | Answer[]> = {
    'GET /api/persons/nadege': { status: 200, body: rose },
    'GET /api/persons/nadege/contacts': { status: 200, body: { contacts: [phone] } },
    'GET /api/admin/users?limit=100': { status: 200, body: { users: members, next_cursor: null } },
    ...answers,
  }
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    const queued = all[`${init?.method ?? 'GET'} ${url}`]
    // A list answers in turn, then keeps giving its last answer.
    const answer = Array.isArray(queued) ? (queued.length > 1 ? queued.shift() : queued[0]) : queued
    return answer
      ? Promise.resolve(new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status }))
      : Promise.reject(new TypeError('Failed to fetch'))
  })
  vi.stubGlobal('fetch', fetch)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(authKeys.me, { id: 'u', email: 'maya.pluviose@example.com', role, person_id: personId })
  const router = createMemoryRouter(
    [
      { path: '/people/:id/manage', element: <ManageProfile /> },
      { path: '/people/:id', element: <p>Public profile</p> },
      { path: '/profile', element: <p>My profile</p> },
    ],
    { initialEntries: ['/people/nadege/manage'] },
  )
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return fetch
}

afterEach(() => {
  vi.unstubAllGlobals()
  focusManager.setFocused(undefined)
})

describe('ManageProfile', () => {
  it('shows their details, story and every contact, worded for them', async () => {
    renderPage({ members: withLogin })

    expect(await screen.findByRole('heading', { level: 1, name: 'Nadège’s profile' })).toBeInTheDocument()
    expect(screen.getByText('Nadège Marie Monestime Pluviose')).toBeInTheDocument()
    expect(screen.getByText('“Grann”')).toBeInTheDocument()
    expect(screen.getByText('Born February 2, 1948')).toBeInTheDocument()
    expect(screen.getByLabelText('Nadège’s story')).toHaveValue('Taught third grade for thirty years.')
    expect(await screen.findByText('(555) 010-4402')).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Mobile' })).toHaveAccessibleDescription('Hidden')
    expect(screen.getByText('What you add starts hidden. Turn it on only once Nadège says it’s OK.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '← Back to Nadège’s profile' })).toHaveAttribute('href', '/people/nadege')
  })

  it.each([
    { name: 'no login', members: [] as Member[], want: 'Nadège has no login yet, so admins keep it up to date. If she joins, she’ll see what you filled in here on her own My profile.' },
    {
      name: 'a login she uses',
      members: [{ id: 'u2', email: 'nadege@example.com', role: 'member', person: { id: 'nadege', first_name: 'Nadège', last_name: 'Pluviose' }, status: 'active', invite_expires_at: null }] as Member[],
      want: 'She can change this too, on her own My profile.',
    },
    {
      name: 'a login turned off',
      members: [{ id: 'u2', email: 'nadege@example.com', role: 'member', person: { id: 'nadege', first_name: 'Nadège', last_name: 'Pluviose' }, status: 'disabled', invite_expires_at: null }] as Member[],
      want: 'Nadège’s login is turned off, so admins keep it up to date.',
    },
    { name: 'a failed check', members: [] as Member[], usersFail: true, want: 'We couldn’t check whether Nadège has a login.' },
    { name: 'someone who has passed away', members: [] as Member[], deceased: true, want: 'Admins keep Nadège’s profile up to date.' },
  ])('says who keeps it up to date: $name', async ({ members, deceased = false, usersFail = false, want }) => {
    renderPage({
      members,
      answers: {
        'GET /api/persons/nadege': { status: 200, body: { ...rose, is_deceased: deceased } },
        ...(usersFail && { 'GET /api/admin/users?limit=100': { status: 500 } }),
      },
    })

    const note = await screen.findByRole('note')
    await waitFor(() => expect(note).toHaveTextContent(want))
  })

  it('won’t let a phone be asked for without a login to answer', async () => {
    const fetch = renderPage({ members: [] })

    const mobile = await screen.findByRole('switch', { name: 'Mobile' })
    await waitFor(() => expect(mobile).toHaveAccessibleDescription('Hidden: needs a login to ask'))
    expect(mobile).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(mobile)
    expect(fetch.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false)
  })

  it('asks no consent for the contacts of someone who has passed away', async () => {
    renderPage({ answers: { 'GET /api/persons/nadege': { status: 200, body: { ...rose, is_deceased: true } } } })

    expect(await screen.findByText('What you add starts hidden.')).toBeInTheDocument()
  })

  it('saves their story and contacts through the admin routes', async () => {
    const fetch = renderPage({
      members: withLogin,
      answers: {
        'PATCH /api/persons/nadege': { status: 200, body: { ...rose, bio: 'Retired.' } },
        'PATCH /api/persons/nadege/contacts/c1': { status: 200, body: { ...phone, visibility: 'on_request' } },
        'GET /api/persons/nadege/contacts': [
          { status: 200, body: { contacts: [phone] } },
          { status: 200, body: { contacts: [{ ...phone, visibility: 'on_request' }] } },
        ],
      },
    })

    fireEvent.change(await screen.findByLabelText('Nadège’s story'), { target: { value: 'Retired.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    fireEvent.click(await screen.findByRole('switch', { name: 'Mobile' }))

    await waitFor(() => expect(screen.getByRole('switch', { name: 'Mobile' })).toHaveAccessibleDescription('Family can ask'))
    const sent = fetch.mock.calls.filter(([, init]) => init?.method === 'PATCH').map(([url, init]) => [url, JSON.parse(init!.body as string)])
    expect(sent).toEqual([
      ['/api/persons/nadege', { bio: 'Retired.' }],
      ['/api/persons/nadege/contacts/c1', { visibility: 'on_request' }],
    ])
  })

  it.each([
    { name: 'a member back to the public profile', role: 'member' as const, personId: 'maya', want: 'Public profile' },
    { name: 'an admin to My profile for themselves', role: 'admin' as const, personId: 'nadege', want: 'My profile' },
  ])('sends $name', async ({ role, personId, want }) => {
    renderPage({ role, personId })

    expect(await screen.findByText(want)).toBeInTheDocument()
  })
})

describe('Edit details', () => {
  it('moves a maiden name on its own to the middle name when its box is changed', async () => {
    const lone = { ...rose, middle_name: null }
    const fetch = renderPage({
      answers: {
        'GET /api/persons/nadege': { status: 200, body: lone },
        'PATCH /api/persons/nadege': { status: 200, body: { ...lone, middle_name: 'Monestime', maiden_name: null } },
      },
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }))
    const sheet = screen.getByRole('dialog', { name: 'Edit Nadège’s details' })

    expect(within(sheet).getByLabelText('Maiden or middle name (optional)')).toHaveValue('Monestime')
    fireEvent.change(within(sheet).getByLabelText('Maiden or middle name (optional)'), { target: { value: 'Monestimé' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const patch = fetch.mock.calls.find(([, init]) => init?.method === 'PATCH')!
    expect(JSON.parse(patch[1]!.body as string)).toEqual({ middle_name: 'Monestimé', maiden_name: null })
  })

  it('sends only what changed, then shows it and puts focus back', async () => {
    const fetch = renderPage({
      answers: {
        'GET /api/persons/nadege': [
          { status: 200, body: rose },
          { status: 200, body: { ...rose, nickname: 'Ti Nad', gender: 'unknown' } },
        ],
        'PATCH /api/persons/nadege': { status: 200, body: { ...rose, nickname: 'Ti Nad', gender: 'unknown' } },
      },
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }))
    const sheet = screen.getByRole('dialog', { name: 'Edit Nadège’s details' })

    expect(within(sheet).getByLabelText('Maiden or middle name (optional)')).toHaveValue('Marie')
    expect(within(sheet).getByLabelText('Birthday')).toHaveValue('1948-02-02')
    expect(within(sheet).getByRole('button', { name: 'Female' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.change(within(sheet).getByLabelText('Nickname (optional)'), { target: { value: ' Ti Nad ' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Not known' }))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const patch = fetch.mock.calls.find(([, init]) => init?.method === 'PATCH')!
    expect(JSON.parse(patch[1]!.body as string)).toEqual({ nickname: 'Ti Nad', gender: 'unknown' })
    expect(await screen.findByText('“Ti Nad”')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit details' })).toHaveFocus())
  })

  it('asks for a date of death once passed away, and needs a first name', async () => {
    const fetch = renderPage({ answers: { 'GET /api/persons/nadege': { status: 200, body: rose } } })
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }))
    const sheet = screen.getByRole('dialog')

    expect(within(sheet).queryByLabelText('Date of death (optional)')).not.toBeInTheDocument()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Passed away' }))
    fireEvent.change(within(sheet).getAllByLabelText('How sure')[1]!, { target: { value: 'year' } })
    fireEvent.change(within(sheet).getByLabelText('Date of death (optional)'), { target: { value: '201' } })
    expect(within(sheet).getByText('Write the year with four digits, like 1965.')).toBeInTheDocument()

    fireEvent.change(within(sheet).getByLabelText('First name'), { target: { value: '  ' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))

    expect(within(sheet).getByRole('alert')).toHaveTextContent('Write their first name.')
    expect(within(sheet).getByLabelText('First name')).toHaveFocus()

    fireEvent.change(within(sheet).getByLabelText('First name'), { target: { value: 'Nadège' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))
    expect(within(sheet).getByLabelText('Date of death (optional)')).toHaveFocus()
    expect(fetch.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false)
  })

  it('won’t send a death before the birthday, and says what the server refused', async () => {
    const fetch = renderPage({
      answers: {
        'GET /api/persons/nadege': { status: 200, body: rose },
        'PATCH /api/persons/nadege': {
          status: 400,
          body: { error: { code: 'validation_error', message: 'invalid person: the nickname is longer than 100 characters' } },
        },
      },
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }))
    const sheet = screen.getByRole('dialog')

    fireEvent.click(within(sheet).getByRole('button', { name: 'Passed away' }))
    fireEvent.change(within(sheet).getAllByLabelText('How sure')[1]!, { target: { value: 'year' } })
    fireEvent.change(within(sheet).getByLabelText('Date of death (optional)'), { target: { value: '1940' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))

    expect(within(sheet).getByText('The date of death can’t be before the birthday.')).toBeInTheDocument()
    expect(within(sheet).getByLabelText('Date of death (optional)')).toHaveFocus()
    expect(fetch.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false)

    fireEvent.change(within(sheet).getByLabelText('Date of death (optional)'), { target: { value: '2019' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))

    expect(await within(sheet).findByRole('alert')).toHaveTextContent('The nickname is longer than 100 characters.')
  })

  it('keeps a year-only birthday through Exact day and back', async () => {
    const fetch = renderPage({
      answers: { 'GET /api/persons/nadege': { status: 200, body: { ...rose, birth_date: '1948', birth_date_precision: 'year' } } },
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }))
    const sheet = screen.getByRole('dialog')
    const sure = within(sheet).getAllByLabelText('How sure')[0]!

    fireEvent.change(sure, { target: { value: 'day' } })
    fireEvent.change(sure, { target: { value: 'year' } })

    expect(within(sheet).getByLabelText('Birthday')).toHaveValue('1948')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(fetch.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false)
  })

  it('keeps a cleared birthday cleared when How sure changes', async () => {
    const fetch = renderPage({ answers: { 'GET /api/persons/nadege': { status: 200, body: rose } } })
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }))
    const sheet = screen.getByRole('dialog')

    fireEvent.change(within(sheet).getByLabelText('Birthday'), { target: { value: '' } })
    fireEvent.change(within(sheet).getAllByLabelText('How sure')[0]!, { target: { value: 'year' } })

    expect(within(sheet).getByLabelText('Birthday')).toHaveValue('')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(fetch.mock.calls.find(([, init]) => init?.method === 'PATCH')?.[1]?.body).toBe(
        JSON.stringify({ birth_date: null, birth_date_precision: null }),
      ),
    )
  })

  it('sends a birthday with its precision even when only the day changed', async () => {
    const fetch = renderPage({
      answers: {
        'GET /api/persons/nadege': { status: 200, body: rose },
        'PATCH /api/persons/nadege': { status: 200, body: { ...rose, birth_date: '1948-02-03' } },
      },
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }))
    const sheet = screen.getByRole('dialog')

    fireEvent.change(within(sheet).getByLabelText('Birthday'), { target: { value: '1948-02-03' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))

    await waitFor(() =>
      expect(fetch.mock.calls.find(([, init]) => init?.method === 'PATCH')?.[1]?.body).toBe(
        JSON.stringify({ birth_date: '1948-02-03', birth_date_precision: 'day' }),
      ),
    )
  })

  it('clears the date of death along with marking them living', async () => {
    const fetch = renderPage({
      answers: {
        'GET /api/persons/nadege': { status: 200, body: { ...rose, is_deceased: true } },
        'PATCH /api/persons/nadege': { status: 200, body: rose },
      },
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }))
    const sheet = screen.getByRole('dialog')

    fireEvent.click(within(sheet).getByRole('button', { name: 'Living' }))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))

    await waitFor(() =>
      expect(fetch.mock.calls.find(([, init]) => init?.method === 'PATCH')?.[1]?.body).toBe(
        JSON.stringify({ is_deceased: false, death_date: null, death_date_precision: null }),
      ),
    )
  })

  it('points at the month when it’s missing', async () => {
    renderPage({ answers: { 'GET /api/persons/nadege': { status: 200, body: rose } } })
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }))
    const sheet = screen.getByRole('dialog')

    fireEvent.change(within(sheet).getAllByLabelText('How sure')[0]!, { target: { value: 'month' } })
    expect(within(sheet).getByLabelText('Birthday: month')).toHaveValue('02')
    fireEvent.change(within(sheet).getByLabelText('Birthday: month'), { target: { value: '' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))

    const month = within(sheet).getByLabelText('Birthday: month')
    expect(month).toHaveFocus()
    expect(month).toHaveAttribute('aria-invalid', 'true')
    expect(month).toHaveAccessibleDescription('Pick the month too.')
  })
})
