import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { AccessRequestItem, Member } from '../../api/admin'
import { authKeys } from '../../api/auth'
import { personKeys } from '../../api/persons'
import { memberStatus } from './Everyone'
import { ManageAccess } from './ManageAccess'
import { relatedLine, requestedWhen } from './Requests'

const now = new Date('2026-11-20T12:00:00Z')

const member = (over: Partial<Member>): Member => ({
  id: 'u-fritz',
  email: 'fritz.p@example.com',
  role: 'member',
  person: { id: 'p-fritz', first_name: 'Fritz', last_name: 'Pluviose', nickname: null },
  status: 'active',
  invite_expires_at: null,
  ...over,
})

const members: Member[] = [
  member({ id: 'u-maya', email: 'maya.pluviose@example.com', role: 'admin', person: { id: 'p-maya', first_name: 'Maya', last_name: 'Pluviose', nickname: null } }),
  member({ id: 'u-nadege', email: 'nadege.p@example.com', role: 'admin', person: { id: 'p-nadege', first_name: 'Nadège', last_name: 'Pluviose', nickname: null } }),
  member({}),
  member({
    id: 'u-sabine',
    email: 'sabine.p@example.com',
    person: { id: 'p-sabine', first_name: 'Sabine', last_name: 'Pluviose', nickname: null },
    status: 'invited',
    invite_expires_at: '2026-11-25T12:00:00Z',
  }),
]

const accessRequest = (over: Partial<AccessRequestItem>): AccessRequestItem => ({
  id: 'ar-kervens',
  full_name: 'Kervens Pluviose',
  first_name: null,
  middle_name: null,
  maiden_name: null,
  last_name: null,
  nickname: null,
  birth_date: null,
  email: 'kervens.p@example.com',
  side: 'first',
  relationship: 'son',
  related_names: [
    { name: 'Fritz Pluviose', match: { person_id: 'p-fritz', name: 'Fritz Pluviose', nickname: null } },
    { name: 'Fabiene Pluvios', match: null },
  ],
  note: 'Fritz told me about the site.',
  source: 'self',
  suggested_by: null,
  status: 'pending',
  reviewed_at: null,
  created_at: '2026-11-18T15:00:00Z',
  ...over,
})

const requests: AccessRequestItem[] = [
  accessRequest({}),
  accessRequest({
    id: 'ar-wesner',
    full_name: 'Wesner Jean-Louis',
    nickname: 'Wes',
    birth_date: '1985-07-02',
    email: 'wesner.jl@example.com',
    source: 'member_suggestion',
    suggested_by: { person_id: 'p-fritz', name: 'Fritz Pluviose', nickname: null },
    note: null,
    related_names: [],
  }),
  accessRequest({ id: 'ar-rose', full_name: 'Rose Monestime', email: 'rose.m@example.com', status: 'declined', note: null }),
]

const tree = {
  persons: [
    { id: 'p-fritz', first_name: 'Fritz', last_name: 'Pluviose', side: 'first', gender: 'male', is_deceased: false },
    { id: 'p-fabienne', first_name: 'Fabienne', last_name: 'Pluviose', side: 'first', gender: 'female', is_deceased: false },
    { id: 'p-kervens', first_name: 'Kervens', last_name: 'Pluviose', side: 'first', gender: 'male', is_deceased: false },
    { id: 'p-joseph', first_name: 'Joseph', last_name: 'Pluviose', side: 'first', gender: 'male', is_deceased: true },
    { id: 'p-wesner', first_name: 'Wesner', last_name: 'Jean-Louis', side: 'first', gender: 'male', is_deceased: false },
  ],
  relationships: [
    { id: 'r1', type: 'parent_child', subtype: 'biological', parent_id: 'p-fritz', child_id: 'p-kervens' },
    { id: 'r2', type: 'parent_child', subtype: 'biological', parent_id: 'p-fabienne', child_id: 'p-kervens' },
  ],
}

type Answer = { status: number; body?: unknown }

function stubApi(answers: Record<string, Answer>) {
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    const answer = answers[`${init?.method ?? 'GET'} ${url}`]
    if (!answer) {
      return Promise.reject(new TypeError('Failed to fetch'))
    }
    return Promise.resolve(new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status }))
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const listAnswers = {
  'GET /api/admin/users?limit=100': { status: 200, body: { users: members, next_cursor: null } },
  'GET /api/tree': { status: 200, body: tree },
  'GET /api/admin/access-requests': { status: 200, body: { requests } },
}

function renderPage(role: 'admin' | 'member' = 'admin', { personLoaded = true, now }: { personLoaded?: boolean; now?: Date } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(authKeys.me, { id: 'u-maya', email: 'maya.pluviose@example.com', role, person_id: 'p-maya' })
  if (personLoaded) {
    client.setQueryData(personKeys.one('p-maya'), { id: 'p-maya', first_name: 'Maya', last_name: 'Pluviose' })
  }
  const router = createMemoryRouter(
    [
      { path: '/admin/members', element: <ManageAccess now={now} /> },
      { path: '/', element: <p>Home page</p> },
    ],
    { initialEntries: ['/admin/members'] },
  )
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

async function openInvite() {
  await screen.findByRole('tab', { name: '3 on the hub' })
  fireEvent.click(screen.getByRole('tab', { name: /invite/i }))
}

// One person in the tree by that name: the card asks to confirm, and the letter is one step on.
async function approveInLetter(card: HTMLElement) {
  fireEvent.click(within(card).getByRole('button', { name: 'Approve & invite' }))
  fireEvent.click(await within(card).findByRole('button', { name: 'Change something first' }))
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('memberStatus', () => {
  it.each([
    { name: 'active', over: {}, want: 'Active' },
    { name: 'disabled', over: { status: 'disabled' as const }, want: 'Disabled' },
    { name: 'invited, days left', over: { status: 'invited' as const, invite_expires_at: '2026-11-25T11:00:00Z' }, want: 'Invited · expires in 5 days' },
    { name: 'invited, hours left', over: { status: 'invited' as const, invite_expires_at: '2026-11-20T13:00:00Z' }, want: 'Invited · expires in 1 day' },
    { name: 'invited, past', over: { status: 'invited' as const, invite_expires_at: '2026-11-19T12:00:00Z' }, want: 'Invited · expired' },
    { name: 'invited, no link left', over: { status: 'invited' as const }, want: 'Invited · expired' },
  ])('$name: $want', ({ over, want }) => {
    expect(memberStatus(member(over), now)).toBe(want)
  })
})

describe('requestedWhen', () => {
  it.each([
    { name: 'same day', created_at: '2026-11-20T08:00:00', source: 'self' as const, want: 'Requested today' },
    { name: 'the day before', created_at: '2026-11-19T23:00:00', source: 'member_suggestion' as const, want: 'Suggested yesterday' },
    { name: 'days before', created_at: '2026-11-18T01:00:00', source: 'self' as const, want: 'Requested 2 days ago' },
  ])('$name: $want', ({ created_at, source, want }) => {
    expect(requestedWhen(accessRequest({ created_at, source }), new Date('2026-11-20T12:00:00'))).toBe(want)
  })
})

describe('relatedLine', () => {
  it.each([
    { relationship: 'daughter', want: 'Daughter of Frantz Monestime' },
    { relationship: 'niece or nephew', want: 'Niece or nephew of Frantz Monestime' },
    { relationship: null, want: 'Frantz Monestime' },
  ])('$relationship: $want', ({ relationship, want }) => {
    expect(relatedLine(relationship, 'Frantz Monestime')).toBe(want)
  })
})

describe('ManageAccess', () => {
  it('sends a member home', async () => {
    stubApi(listAnswers)
    renderPage('member')

    expect(await screen.findByText('Home page')).toBeInTheDocument()
  })

  it('shows a resend in both places it can be made', async () => {
    stubApi({ ...listAnswers, 'POST /api/admin/users/u-sabine/send-reset': { status: 204 } })
    renderPage()
    await openInvite()

    const unused = screen.getByRole('complementary', { name: 'Invitations not yet used' })
    fireEvent.click(within(unused).getByRole('button', { name: 'Resend invitation to Sabine Pluviose' }))

    expect(await within(unused).findByText('Email sent')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: '3 on the hub' }))
    const everyone = screen.getByRole('region', { name: 'Everyone with access' })
    expect(within(everyone).getByText('Email sent')).toBeInTheDocument()
    expect(within(everyone).queryByRole('button', { name: 'Resend invitation to Sabine Pluviose' })).not.toBeInTheDocument()
  })

  it('asks who the letter is from when nobody is picked', async () => {
    stubApi({
      ...listAnswers,
      'GET /api/admin/users?limit=100': {
        status: 200,
        body: {
          users: [
            member({ id: 'u-maya', role: 'admin', person: null }),
            member({ id: 'u-nadege', role: 'admin', person: { id: 'p-nadege', first_name: 'Nadège', last_name: 'Pluviose', nickname: null } }),
          ],
          next_cursor: null,
        },
      },
    })
    renderPage('admin', { personLoaded: false })
    await screen.findByRole('tab', { name: '2 on the hub' })
    fireEvent.click(screen.getByRole('tab', { name: /invite/i }))

    expect(screen.getByText(/Not signed yet/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'pick who it’s from' }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Invitation from' })).getByRole('button', { name: /Nadège Pluviose/ }))
    expect(screen.getByText(/With love, Nadège Pluviose/)).toBeInTheDocument()
    // Nadège is the only sender, so the toggle goes too and focus lands on the signature.
    await waitFor(() => expect(screen.getByText(/With love, Nadège Pluviose/)).toHaveFocus())
  })

  it('says on each card what is waiting there', async () => {
    stubApi(listAnswers)
    // Sabine's invite ran out on 2026-11-25.
    renderPage('admin', { now: new Date('2026-12-01T12:00:00Z') })

    const requests = await screen.findByRole('tab', { name: '2 waiting for you' })
    expect(requests).toHaveAccessibleDescription(/^Oldest: (requested|suggested) /)
    expect(screen.getByRole('tab', { name: '3 on the hub' })).toHaveAccessibleDescription('2 admins · 1 member')
    expect(screen.getByRole('tab', { name: '1 invite to resend' })).toHaveAccessibleDescription('Or invite someone new')
  })

  it('moves between tabs with the arrow keys', async () => {
    stubApi(listAnswers)
    renderPage()
    const first = await screen.findByRole('tab', { name: '2 waiting for you' })

    fireEvent.keyDown(first, { key: 'ArrowLeft' })

    const everyone = screen.getByRole('tab', { name: '3 on the hub' })
    expect(everyone).toHaveAttribute('aria-selected', 'true')
    expect(everyone).toHaveFocus()
    expect(first).toHaveAttribute('tabindex', '-1')
    expect(screen.getByRole('region', { name: 'Everyone with access' })).toBeVisible()
  })

  it('shows each request, with what the tree knows of the names', async () => {
    stubApi(listAnswers)
    renderPage()

    const first = await screen.findByRole('article', { name: 'Kervens Pluviose' })
    expect(screen.getByRole('tab', { name: '2 waiting for you' })).toHaveAttribute('aria-selected', 'true')
    expect(first).toHaveTextContent('Pluviose family')
    expect(first).toHaveTextContent('Asked on the sign-in page')
    expect(first).toHaveTextContent('Son of Fritz Pluviose✓ In the tree')
    expect(first).toHaveTextContent('Son of Fabiene PluviosNot found — check spelling')
    expect(first).toHaveTextContent('“Fritz told me about the site.”')
    const [, suggested, declined] = screen.getAllByRole('article')
    expect(suggested).toHaveTextContent('Wesner Jean-Louis “Wes”')
    expect(suggested).toHaveTextContent('Born July 2, 1985 · wesner.jl@example.com')
    expect(first).not.toHaveTextContent('Born')
    expect(suggested).toHaveTextContent('Suggested by Fritz Pluviose')
    expect(suggested).toHaveTextContent(/Suggested (today|yesterday|\d+ days ago)/)
    expect(within(declined!).getByRole('button', { name: 'Undo' })).toBeInTheDocument()
    expect(declined).toHaveTextContent('Set aside')
  })

  it.each([
    { name: 'sets a request aside', article: 'Kervens Pluviose', button: 'Not now', path: '/api/admin/access-requests/ar-kervens/decline' },
    { name: 'undoes a set-aside', article: 'Rose Monestime', button: 'Undo', path: '/api/admin/access-requests/ar-rose/reopen' },
  ])('$name, then rereads the queue', async ({ article, button, path }) => {
    const fetch = stubApi({ ...listAnswers, [`POST ${path}`]: { status: 204 } })
    renderPage()

    fireEvent.click(within(await screen.findByRole('article', { name: article })).getByRole('button', { name: button }))

    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith(path, expect.objectContaining({ method: 'POST' })))
    await vi.waitFor(() =>
      expect(fetch.mock.calls.filter(([url]) => url === '/api/admin/access-requests')).toHaveLength(2),
    )
  })

  it('says when another request from that email is already waiting', async () => {
    stubApi({
      ...listAnswers,
      'POST /api/admin/access-requests/ar-rose/reopen': { status: 409, body: { error: { code: 'conflict', message: 'x' } } },
    })
    renderPage()

    fireEvent.click(within(await screen.findByRole('article', { name: 'Rose Monestime' })).getByRole('button', { name: 'Undo' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('This request changed meanwhile, or a newer one from this email is waiting. Reload the page.')
  })

  it('picks the person in the tree for a request that gave a middle name', async () => {
    stubApi({
      ...listAnswers,
      'GET /api/admin/access-requests': {
        status: 200,
        body: { requests: [accessRequest({ full_name: 'Kervens Jude Pluviose', first_name: 'Kervens', last_name: 'Pluviose' })] },
      },
    })
    renderPage()
    await screen.findByRole('tab', { name: '3 on the hub' })

    await approveInLetter(screen.getByRole('article', { name: 'Kervens Jude Pluviose' }))

    expect(screen.getByText('Selected')).toBeInTheDocument()
  })

  it('approves a request through the invite form, filled in for them', async () => {
    const fetch = stubApi({ ...listAnswers, 'POST /api/admin/users': { status: 201, body: { id: 'u-kervens' } } })
    renderPage()
    await screen.findByRole('tab', { name: '3 on the hub' })

    await approveInLetter(screen.getByRole('article', { name: 'Kervens Pluviose' }))

    expect(screen.getByRole('tab', { name: /invite/i })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: /invite/i })).toHaveFocus()
    expect(screen.getByText('Selected')).toBeInTheDocument()
    expect(screen.getByLabelText(/their email/)).toHaveValue('kervens.p@example.com')
    expect(screen.getByText(/With love, Maya Pluviose/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Invitation sent to Kervens, from Maya Pluviose')
    expect(fetch).toHaveBeenCalledWith(
      '/api/admin/users',
      expect.objectContaining({
        body: JSON.stringify({
          email: 'kervens.p@example.com',
          role: 'member',
          person_id: 'p-kervens',
          from_person_id: 'p-maya',
          access_request_id: 'ar-kervens',
        }),
      }),
    )
    await vi.waitFor(() =>
      expect(fetch.mock.calls.filter(([url]) => url === '/api/admin/access-requests')).toHaveLength(2),
    )
  })

  it('offers the member who suggested them as the sender, first and picked', async () => {
    stubApi(listAnswers)
    renderPage()
    await screen.findByRole('tab', { name: '3 on the hub' })

    await approveInLetter(screen.getAllByRole('article')[1]!)

    fireEvent.click(screen.getByRole('button', { name: 'sign as someone else' }))
    const senders = within(screen.getByRole('group', { name: 'Invitation from' })).getAllByRole('button')
    expect(senders.map((b) => b.textContent)).toEqual([
      'FPFritz PluvioseSuggested Wesner',
      'MPMaya PluvioseYou',
      'NPNadège PluvioseAdmin',
    ])
    expect(senders[0]).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(senders[1]!)
    const toggle = screen.getByRole('button', { name: 'sign as someone else' })
    await waitFor(() => expect(toggle).toHaveFocus())
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
  })

  it('keeps your own label when you suggested them yourself', async () => {
    stubApi({
      ...listAnswers,
      'GET /api/admin/access-requests': {
        status: 200,
        body: { requests: [accessRequest({ source: 'member_suggestion', suggested_by: { person_id: 'p-maya', name: 'Maya Pluviose', nickname: null } })] },
      },
    })
    renderPage()
    await screen.findByRole('tab', { name: '3 on the hub' })

    await approveInLetter(await screen.findByRole('article'))

    fireEvent.click(screen.getByRole('button', { name: 'sign as someone else' }))
    const senders = within(screen.getByRole('group', { name: 'Invitation from' })).getAllByRole('button')
    expect(senders.map((b) => b.textContent)).toEqual(['MPMaya PluvioseYou', 'NPNadège PluvioseAdmin'])
  })

  it('keeps an approval filled in when an earlier invite finishes sending', async () => {
    let answer!: (r: Response) => void
    const fetch = stubApi(listAnswers)
    const listed = fetch.getMockImplementation()!
    fetch.mockImplementation((url: string, init?: RequestInit) =>
      url === '/api/admin/users' && init?.method === 'POST' ? new Promise<Response>((r) => (answer = r)) : listed(url, init),
    )
    renderPage()
    await openInvite()
    type('To (find them in the tree)', 'fabi')
    fireEvent.click(await screen.findByRole('button', { name: /Fabienne Pluviose/ }))
    type('At (their email)', 'fabienne.p@example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }))
    await vi.waitFor(() => expect(answer).toBeDefined())

    fireEvent.click(screen.getByRole('tab', { name: '2 waiting for you' }))
    await approveInLetter(screen.getByRole('article', { name: 'Kervens Pluviose' }))
    answer(new Response(JSON.stringify({ id: 'u-fabienne' }), { status: 201 }))

    await vi.waitFor(() =>
      expect(fetch.mock.calls.filter(([url]) => url === '/api/admin/access-requests')).toHaveLength(2),
    )
    expect(screen.getByLabelText(/their email/)).toHaveValue('kervens.p@example.com')
    expect(screen.getByText('Selected')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('doesn’t pick the requester over a search edited while the tree loads', async () => {
    let answerTree!: (r: Response) => void
    const fetch = stubApi(listAnswers)
    const listed = fetch.getMockImplementation()!
    fetch.mockImplementation((url: string, init?: RequestInit) =>
      url === '/api/tree' ? new Promise<Response>((r) => (answerTree = r)) : listed(url, init),
    )
    renderPage()
    await screen.findByRole('tab', { name: '3 on the hub' })
    // With the tree still loading, there's no telling who they are, so it goes straight to the letter.
    fireEvent.click(within(screen.getByRole('article', { name: 'Kervens Pluviose' })).getByRole('button', { name: 'Approve & invite' }))

    type('To (find them in the tree)', 'fabi')
    answerTree(new Response(JSON.stringify(tree), { status: 200 }))

    expect(await screen.findByRole('button', { name: /Fabienne Pluviose/ })).toBeInTheDocument()
    expect(screen.queryByText('Selected')).not.toBeInTheDocument()
  })

  it('stops approving the request once the email is changed', async () => {
    const fetch = stubApi({ ...listAnswers, 'POST /api/admin/users': { status: 201, body: { id: 'u-kervens' } } })
    renderPage()
    await screen.findByRole('tab', { name: '3 on the hub' })
    await approveInLetter(screen.getByRole('article', { name: 'Kervens Pluviose' }))

    type('At (their email)', 'someone.else@example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }))

    await screen.findByRole('status')
    expect(fetch).toHaveBeenCalledWith(
      '/api/admin/users',
      expect.objectContaining({ body: expect.not.stringContaining('access_request_id') }),
    )
  })

  it('lists everyone with one action each', async () => {
    stubApi(listAnswers)
    renderPage()

    fireEvent.click(await screen.findByRole('tab', { name: '3 on the hub' }))

    const rows = within(screen.getByRole('region', { name: 'Everyone with access' })).getAllByRole('listitem')
    expect(rows).toHaveLength(4)
    ;['Maya Pluviose', 'Nadège Pluviose', 'Fritz Pluviose', 'Sabine Pluviose'].forEach((name, i) =>
      expect(within(rows[i]!).getByText(name)).toBeInTheDocument(),
    )
    expect(within(rows[2]!).getByRole('button', { name: 'Send password reset to Fritz Pluviose' })).toBeInTheDocument()
    expect(within(rows[3]!).getByRole('button', { name: 'Resend invitation to Sabine Pluviose' })).toBeInTheDocument()
  })

  it.each([
    { name: 'sends the link', answer: { status: 204 }, want: 'Email sent' },
    {
      name: 'says when the mail failed',
      answer: { status: 502, body: { error: { code: 'mail_failed', message: 'x' } } },
      want: 'The email couldn’t be sent. Try again.',
    },
  ])('$name', async ({ answer, want }) => {
    stubApi({ ...listAnswers, 'POST /api/admin/users/u-sabine/send-reset': answer })
    renderPage()
    fireEvent.click(await screen.findByRole('tab', { name: '3 on the hub' }))

    fireEvent.click(screen.getByRole('button', { name: 'Resend invitation to Sabine Pluviose' }))

    expect(await within(screen.getByRole('region', { name: 'Everyone with access' })).findByText(want)).toBeInTheDocument()
  })

  it.each([
    { name: 'sent', answer: { status: 204 } },
    { name: 'mail failed', answer: { status: 502, body: { error: { code: 'mail_failed', message: 'x' } } } },
  ])('rereads the list after a resend ($name), so the new expiry shows', async ({ answer }) => {
    const fetch = stubApi({ ...listAnswers, 'POST /api/admin/users/u-sabine/send-reset': answer })
    renderPage()
    fireEvent.click(await screen.findByRole('tab', { name: '3 on the hub' }))

    fireEvent.click(screen.getByRole('button', { name: 'Resend invitation to Sabine Pluviose' }))

    await vi.waitFor(() =>
      expect(fetch.mock.calls.filter(([url]) => url === '/api/admin/users?limit=100')).toHaveLength(2),
    )
  })

  it('finds a living person in the tree and marks who already has a login', async () => {
    stubApi(listAnswers)
    renderPage()
    await openInvite()

    type('To (find them in the tree)', 'plu')

    const matches = within(await screen.findByRole('list', { name: 'People in the tree' })).getAllByRole('button')
    expect(matches.map((m) => m.textContent)).toEqual([
      'FPFabienne PluvioseIn the tree',
      'FPFritz PluvioseAlready has a login',
      'KPKervens PluvioseIn the tree as Fritz and Fabienne’s son',
    ])
    expect(matches[1]).toHaveAttribute('aria-disabled', 'true')
  })

  it('invites them from whoever is picked, then says so', async () => {
    const fetch = stubApi({ ...listAnswers, 'POST /api/admin/users': { status: 201, body: member({ id: 'u-kervens' }) } })
    renderPage()
    await openInvite()

    type('To (find them in the tree)', 'kerv')
    fireEvent.click(await screen.findByRole('button', { name: /Kervens Pluviose/ }))
    type('At (their email)', 'kervens.p@example.com')
    fireEvent.click(screen.getByRole('button', { name: 'make them an admin' }))
    fireEvent.click(screen.getByRole('button', { name: 'sign as someone else' }))
    fireEvent.click(screen.getByRole('button', { name: /Nadège Pluviose/ }))
    fireEvent.click(screen.getByRole('button', { name: 'preview the email' }))

    const preview = screen.getByRole('complementary', { name: 'Invitation preview' })
    expect(preview).toHaveTextContent('Subject: Nadège invited you to the family hub')
    expect(preview).toHaveTextContent('Bonjou Kervens,')
    expect(preview).toHaveTextContent('Approved by Maya Pluviose, admin.')

    fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Invitation sent to Kervens, from Nadège Pluviose')
    expect(fetch).toHaveBeenCalledWith('/api/admin/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'kervens.p@example.com', role: 'admin', person_id: 'p-kervens', from_person_id: 'p-nadege' }),
      signal: undefined,
    })
  })

  it('still sends in your name when your own person couldn’t be read', async () => {
    stubApi(listAnswers)
    renderPage('admin', { personLoaded: false })
    await openInvite()

    expect(screen.getByText(/With love, Maya Pluviose/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'preview the email' }))
    expect(screen.getByRole('complementary', { name: 'Invitation preview' })).toHaveTextContent(
      'Subject: Maya invited you to the family hub',
    )
  })

  it('keeps an invite that’s still sending across a tab switch', async () => {
    let answer!: (r: Response) => void
    const fetch = stubApi(listAnswers)
    const listed = fetch.getMockImplementation()!
    fetch.mockImplementation((url: string, init?: RequestInit) =>
      url === '/api/admin/users' && init?.method === 'POST' ? new Promise<Response>((r) => (answer = r)) : listed(url, init),
    )
    renderPage()
    await openInvite()
    type('To (find them in the tree)', 'kerv')
    fireEvent.click(await screen.findByRole('button', { name: /Kervens Pluviose/ }))
    type('At (their email)', 'kervens.p@example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }))

    fireEvent.click(screen.getByRole('tab', { name: '3 on the hub' }))
    await vi.waitFor(() => expect(answer).toBeDefined())
    answer(new Response(JSON.stringify({ id: 'u-kervens' }), { status: 201 }))
    fireEvent.click(screen.getByRole('tab', { name: /invite/i }))

    expect(await screen.findByRole('status')).toHaveTextContent('Invitation sent to Kervens, from Maya Pluviose')
  })

  it('asks for the person before sending', async () => {
    const fetch = stubApi(listAnswers)
    renderPage()
    await openInvite()
    type('At (their email)', 'kervens.p@example.com')

    fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Pick who you’re inviting first.')
    expect(fetch).not.toHaveBeenCalledWith('/api/admin/users', expect.anything())
  })

  it.each([
    { code: 'email_taken', status: 409, want: 'That email already has a login.' },
    { code: 'person_taken', status: 409, want: 'Kervens already has a login.' },
    { code: 'mail_failed', status: 502, want: 'The email couldn’t be sent, so nothing was saved. Try again.' },
    { code: 'conflict', status: 409, want: 'Another admin already handled this request. Reload the page.' },
  ])('explains $code', async ({ code, status, want }) => {
    stubApi({ ...listAnswers, 'POST /api/admin/users': { status, body: { error: { code, message: 'x' } } } })
    renderPage()
    await openInvite()
    type('To (find them in the tree)', 'kerv')
    fireEvent.click(await screen.findByRole('button', { name: /Kervens Pluviose/ }))
    type('At (their email)', 'kervens.p@example.com')

    fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(want)
  })
  it('sends from the card after a confirm when one person in the tree has their name', async () => {
    const fetch = stubApi({ ...listAnswers, 'POST /api/admin/users': { status: 201, body: { id: 'u-kervens' } } })
    renderPage()
    await screen.findByRole('tab', { name: '3 on the hub' })
    const card = screen.getByRole('article', { name: 'Kervens Pluviose' })

    fireEvent.click(within(card).getByRole('button', { name: 'Approve & invite' }))

    const confirm = within(card).getByRole('group', { name: 'Send Kervens’s invite from you?' })
    expect(confirm).toHaveTextContent('To kervens.p@example.com · as a Member')
    const send = within(confirm).getByRole('button', { name: 'Send invitation' })
    await waitFor(() => expect(send).toHaveFocus())
    expect(screen.getByRole('tab', { name: '2 waiting for you' })).toHaveAttribute('aria-selected', 'true')

    fireEvent.click(send)

    const note = await screen.findByRole('status')
    expect(note).toHaveTextContent('Invitation sent to Kervens.')
    await waitFor(() => expect(note).toHaveFocus())
    expect(fetch).toHaveBeenCalledWith(
      '/api/admin/users',
      expect.objectContaining({
        body: JSON.stringify({
          email: 'kervens.p@example.com',
          role: 'member',
          person_id: 'p-kervens',
          from_person_id: 'p-maya',
          access_request_id: 'ar-kervens',
        }),
      }),
    )
  })

  it('puts the card back as it was when the confirm is cancelled', async () => {
    const fetch = stubApi(listAnswers)
    renderPage()
    await screen.findByRole('tab', { name: '3 on the hub' })
    const card = screen.getByRole('article', { name: 'Kervens Pluviose' })

    fireEvent.click(within(card).getByRole('button', { name: 'Approve & invite' }))
    fireEvent.click(within(card).getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(within(card).getByRole('button', { name: 'Approve & invite' })).toHaveFocus())
    expect(fetch).not.toHaveBeenCalledWith('/api/admin/users', expect.anything())
  })

  it('adds someone not in the tree first, filled in from the request, then confirms the invite', async () => {
    const darline = { id: 'p-darline', first_name: 'Darline', last_name: 'Pluviose' }
    const fetch = stubApi({
      ...listAnswers,
      'GET /api/admin/access-requests': {
        status: 200,
        body: {
          requests: [
            accessRequest({
              id: 'ar-darline',
              full_name: 'Darline Pluviose',
              first_name: 'Darline',
              middle_name: 'Rose',
              last_name: 'Pluviose',
              email: 'darline.p@example.com',
              relationship: 'daughter',
              related_names: [{ name: 'Fritz Pluviose', match: { person_id: 'p-fritz', name: 'Fritz Pluviose', nickname: null } }],
            }),
          ],
        },
      },
      'POST /api/persons/p-fritz/relatives': { status: 201, body: { person: darline, relationships: [{ id: 'r9' }] } },
      'POST /api/admin/users': { status: 201, body: { id: 'u-darline' } },
    })
    renderPage()
    await screen.findByRole('tab', { name: '3 on the hub' })
    const card = screen.getByRole('article', { name: 'Darline Pluviose' })
    expect(card).toHaveTextContent('Not in the tree yet. Approving adds them first.')

    fireEvent.click(within(card).getByRole('button', { name: 'Add to tree & invite' }))

    const place = within(card).getByRole('group', { name: 'Add Darline to the tree' })
    expect(place).toHaveTextContent('They said: I’m the daughter of Fritz Pluviose')
    expect(place).toHaveTextContent('Darline is Fritz’s…')
    const child = within(place).getByRole('button', { name: /child.*From the request/ })
    expect(within(place).getAllByRole('button').map((b) => b.textContent)[0]).toMatch(/^child/)

    fireEvent.click(child)

    const sheet = within(await screen.findByRole('dialog'))
    expect(sheet.getByRole('textbox', { name: /^First Name/ })).toHaveValue('Darline')
    expect(sheet.getByRole('textbox', { name: /^Last Name/ })).toHaveValue('Pluviose')
    expect(sheet.getByRole('textbox', { name: /^Maiden or Middle Name/ })).toHaveValue('Rose')
    fireEvent.click(sheet.getByRole('button', { name: 'Next' }))
    expect(sheet.getByRole('button', { name: /Female/ })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(sheet.getByRole('button', { name: 'Next' }))
    fireEvent.click(sheet.getByRole('button', { name: /Born to Fritz/ }))
    fireEvent.click(sheet.getByRole('button', { name: 'Add Darline' }))

    const confirm = await within(card).findByRole('group', { name: 'Send Darline’s invite from you?' })
    expect(confirm).toHaveTextContent('added as Fritz’s daughter')

    // Cancelled, they're not offered as new again: Approve goes back to the same confirm.
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    expect(card).not.toHaveTextContent('Not in the tree yet')
    fireEvent.click(within(card).getByRole('button', { name: 'Approve & invite' }))
    expect(within(card).getByRole('group', { name: 'Send Darline’s invite from you?' })).toHaveTextContent('added as Fritz’s daughter')
    fireEvent.click(within(card).getByRole('button', { name: 'Send invitation' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Invitation sent to Darline.')
    expect(fetch).toHaveBeenCalledWith(
      '/api/admin/users',
      expect.objectContaining({ body: expect.stringContaining('"person_id":"p-darline"') }),
    )
  })

  it('asks whose child a cousin is', async () => {
    stubApi({
      ...listAnswers,
      'GET /api/tree': {
        status: 200,
        body: {
          ...tree,
          persons: [
            ...tree.persons,
            { id: 'p-gina', first_name: 'Gina', last_name: 'Pluviose', side: 'first', gender: 'female', is_deceased: false },
          ],
          relationships: [
            ...tree.relationships,
            { id: 'r3', type: 'parent_child', subtype: 'biological', parent_id: 'p-joseph', child_id: 'p-fritz' },
            { id: 'r4', type: 'parent_child', subtype: 'biological', parent_id: 'p-joseph', child_id: 'p-gina' },
          ],
        },
      },
      'GET /api/admin/access-requests': {
        status: 200,
        body: {
          requests: [
            accessRequest({
              id: 'ar-lou',
              full_name: 'Lou Pluviose',
              email: 'lou.p@example.com',
              relationship: 'cousin',
              related_names: [{ name: 'Kervens Pluviose', match: { person_id: 'p-kervens', name: 'Kervens Pluviose', nickname: null } }],
            }),
          ],
        },
      },
    })
    renderPage()
    await screen.findByRole('tab', { name: '3 on the hub' })
    const card = screen.getByRole('article', { name: 'Lou Pluviose' })

    fireEvent.click(within(card).getByRole('button', { name: 'Add to tree & invite' }))

    const place = within(card).getByRole('group', { name: 'Add Lou to the tree' })
    expect(place).toHaveTextContent('Whose child is Lou?')
    fireEvent.click(within(place).getByRole('button', { name: /Gina Pluviose/ }))
    const sheet = within(await screen.findByRole('dialog'))
    expect(sheet.getByRole('textbox', { name: /^First Name/ })).toHaveValue('Lou')
  })

  it('never offers someone already in the tree as new, even when they have a login', async () => {
    stubApi({
      ...listAnswers,
      'GET /api/admin/access-requests': {
        status: 200,
        body: { requests: [accessRequest({ full_name: 'Joseph Pluviose', email: 'joseph.p@example.com' })] },
      },
    })
    renderPage()
    await screen.findByRole('tab', { name: '3 on the hub' })
    const card = screen.getByRole('article', { name: 'Joseph Pluviose' })

    expect(card).not.toHaveTextContent('Not in the tree yet')
    fireEvent.click(within(card).getByRole('button', { name: 'Approve & invite' }))
    expect(screen.getByRole('tab', { name: /invite/i })).toHaveAttribute('aria-selected', 'true')
  })

  it('finds them by first and last name when an older request gave a middle name too', async () => {
    stubApi({
      ...listAnswers,
      'GET /api/admin/access-requests': { status: 200, body: { requests: [accessRequest({ full_name: 'Kervens Jude Pluviose' })] } },
    })
    renderPage()
    await screen.findByRole('tab', { name: '3 on the hub' })
    const card = screen.getByRole('article', { name: 'Kervens Jude Pluviose' })

    fireEvent.click(within(card).getByRole('button', { name: 'Approve & invite' }))

    expect(within(card).getByRole('group', { name: 'Send Kervens’s invite from you?' })).toBeInTheDocument()
  })

  it('holds back brother or sister beside someone with no parents, and adds beside whoever is searched for', async () => {
    stubApi({
      ...listAnswers,
      'GET /api/admin/access-requests': {
        status: 200,
        body: {
          requests: [
            accessRequest({
              full_name: 'Lou Pluviose',
              relationship: 'brother',
              related_names: [{ name: 'Fritz Pluviose', match: { person_id: 'p-fritz', name: 'Fritz Pluviose', nickname: null } }],
            }),
          ],
        },
      },
    })
    renderPage()
    await screen.findByRole('tab', { name: '3 on the hub' })
    const card = screen.getByRole('article', { name: 'Lou Pluviose' })
    fireEvent.click(within(card).getByRole('button', { name: 'Add to tree & invite' }))

    expect(within(card).getByRole('button', { name: /brother or sister.*Add a parent for Fritz first/ })).toBeDisabled()

    fireEvent.change(within(card).getByRole('searchbox', { name: 'Or someone else in the tree' }), { target: { value: 'kervens' } })
    fireEvent.click(within(card).getByRole('button', { name: /Kervens Pluviose/ }))
    expect(card).toHaveTextContent('Lou is Kervens’s…')
    await waitFor(() => expect(within(card).getByRole('heading', { name: 'Add Lou to the tree' })).toHaveFocus())
    expect(within(card).getByRole('button', { name: /brother or sister/ })).toBeEnabled()
  })

  it('opens the letter when someone else in the tree shares the name, so the right one is picked', async () => {
    stubApi({
      ...listAnswers,
      'GET /api/tree': {
        status: 200,
        body: {
          ...tree,
          persons: [
            ...tree.persons,
            { id: 'p-kervens-2', first_name: 'Kervens', last_name: 'Pluviose', side: 'first', gender: 'male', is_deceased: true },
          ],
        },
      },
    })
    renderPage()
    await screen.findByRole('tab', { name: '3 on the hub' })

    fireEvent.click(within(screen.getByRole('article', { name: 'Kervens Pluviose' })).getByRole('button', { name: 'Approve & invite' }))

    expect(screen.getByRole('tab', { name: /invite/i })).toHaveAttribute('aria-selected', 'true')
  })

  it('doesn’t pick someone the sheet linked who can’t be invited', async () => {
    const joseph = { id: 'p-joseph', first_name: 'Joseph', last_name: 'Pluviose', is_deceased: true }
    stubApi({
      ...listAnswers,
      'GET /api/admin/access-requests': {
        status: 200,
        body: {
          requests: [
            accessRequest({
              full_name: 'Lou Pluviose',
              relationship: 'son',
              related_names: [{ name: 'Fritz Pluviose', match: { person_id: 'p-fritz', name: 'Fritz Pluviose', nickname: null } }],
            }),
          ],
        },
      },
      'POST /api/persons/p-fritz/relatives': { status: 201, body: { person: joseph, relationships: [{ id: 'r9' }] } },
    })
    renderPage()
    await screen.findByRole('tab', { name: '3 on the hub' })
    const card = screen.getByRole('article', { name: 'Lou Pluviose' })
    fireEvent.click(within(card).getByRole('button', { name: 'Add to tree & invite' }))
    fireEvent.click(within(card).getByRole('button', { name: /child.*From the request/ }))

    const sheet = within(await screen.findByRole('dialog'))
    fireEvent.click(sheet.getByRole('button', { name: '← Back' }))
    fireEvent.change(sheet.getByRole('searchbox', { name: 'Name' }), { target: { value: 'joseph' } })
    fireEvent.click(sheet.getByRole('button', { name: /Joseph Pluviose/ }))
    fireEvent.click(sheet.getByRole('button', { name: /Born to Fritz/ }))
    fireEvent.click(sheet.getByRole('button', { name: 'Add Joseph' }))

    await waitFor(() => expect(screen.getByRole('tab', { name: /invite/i })).toHaveAttribute('aria-selected', 'true'))
    expect(screen.queryByText('Selected')).not.toBeInTheDocument()
  })

})
