import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Member } from '../../api/admin'
import { authKeys } from '../../api/auth'
import { type Contact, contactKeys, type ContactMethod } from '../../api/contacts'
import { type Person, personKeys } from '../../api/persons'
import type { Tree, TreePerson } from '../../api/tree'
import { PersonProfile } from './PersonProfile'

const slim = (id: string, first_name: string, gender: TreePerson['gender'], is_deceased = false): TreePerson => ({
  id,
  nickname: null,
  first_name,
  last_name: id === 'lucien' ? 'Monestime' : 'Pluviose',
  side: 'first',
  gender,
  is_deceased,
  bio_excerpt: null,
})

const tree: Tree = {
  persons: [
    slim('lucien', 'Lucien', 'male', true),
    slim('nadege', 'Nadège', 'female'),
    slim('jeanrobert', 'Jean-Robert', 'male'),
    slim('maya', 'Maya', 'female'),
    slim('sabine', 'Sabine', 'female'),
  ],
  relationships: [
    { id: 'r1', type: 'parent_child', subtype: 'biological', parent_id: 'lucien', child_id: 'nadege' },
    { id: 'r2', type: 'couple', subtype: 'married', ended: false, person_ids: ['jeanrobert', 'nadege'] },
    { id: 'r3', type: 'parent_child', subtype: 'biological', parent_id: 'nadege', child_id: 'maya' },
    { id: 'r4', type: 'parent_child', subtype: 'biological', parent_id: 'jeanrobert', child_id: 'maya' },
    { id: 'r5', type: 'parent_child', subtype: 'biological', parent_id: 'jeanrobert', child_id: 'sabine' },
  ],
}

const full = (id: string, over: Partial<Person> = {}): Person => ({
  ...slim(id, tree.persons.find((p) => p.id === id)!.first_name, null),
  middle_name: null,
  nickname: null,
  maiden_name: null,
  birth_place: null,
  birth_date: null,
  birth_date_precision: null,
  death_date: null,
  death_date_precision: null,
  is_deceased: false,
  bio: null,
  avatar_media_id: null,
  ...over,
})

const nadege = full('nadege', {
  maiden_name: 'Monestime',
  birth_date: '--11-19',
  birth_date_precision: 'day',
  birth_place: 'Brooklyn, New York',
  bio: 'Taught third grade for thirty years.',
})

type Answer = { status: number; body?: unknown }

function renderPage({
  role = 'member',
  contacts = [{ kind: 'phone', requestable: true, my_request_status: 'none' }],
  answers = {},
  cached = {},
  members = [],
  at = '/people/nadege',
}: {
  role?: 'member' | 'admin'
  contacts?: Contact[]
  // Logins, as an admin's page reads them to know who can be asked.
  members?: Member[]
  answers?: Record<string, Answer | Answer[]>
  cached?: Record<string, { person: Person; contacts: Contact[] }>
  at?: string
} = {}) {
  const all: Record<string, Answer | Answer[]> = {
    'GET /api/persons/nadege': { status: 200, body: nadege },
    'GET /api/tree': { status: 200, body: tree },
    'GET /api/persons/nadege/contacts': { status: 200, body: { contacts } },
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
  client.setQueryData(authKeys.me, { id: 'u', email: 'maya.pluviose@example.com', role, person_id: 'maya' })
  for (const [id, seen] of Object.entries(cached)) {
    client.setQueryData(personKeys.one(id), seen.person)
    client.setQueryData(contactKeys.of(id), seen.contacts)
  }
  const router = createMemoryRouter(
    [
      { path: '/people/:id', element: <PersonProfile /> },
      { path: '/profile', element: <p>My profile page</p> },
    ],
    { initialEntries: [at] },
  )
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { fetch, router }
}

const contactDetails = async () => within(await screen.findByRole('region', { name: 'Contact info' }))

afterEach(() => {
  vi.unstubAllGlobals()
  focusManager.setFocused(undefined)
})

describe('PersonProfile', () => {
  it.each(['member' as const, 'admin' as const])('sends a %s opening their own page to My profile', async (role) => {
    renderPage({ role, at: '/people/maya', answers: { 'GET /api/persons/maya': { status: 200, body: full('maya') } } })

    expect(await screen.findByText('My profile page')).toBeInTheDocument()
  })

  it('shows who they are to you, their facts and their headline as a quote in the header, with no Edit info for a member', async () => {
    renderPage()

    const header = within(await screen.findByRole('region', { name: 'Nadège Monestime Pluviose' }))
    expect(header.getByRole('heading', { level: 1, name: 'Nadège Monestime Pluviose' })).toBeInTheDocument()
    // Who they are to you sits above the name, a label; the line under it is only their facts.
    const relation = await header.findByText('Mother')
    expect(relation.compareDocumentPosition(header.getByRole('heading', { level: 1 })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(header.getByText('Birthday November 19 · Brooklyn, New York')).toBeInTheDocument()
    expect(header.getByText('“Taught third grade for thirty years.”')).toBeInTheDocument()
    expect(header.queryByRole('button', { name: 'Edit info' })).not.toBeInTheDocument()
    expect(header.queryByRole('button', { name: 'Change Nadège’s photo' })).not.toBeInTheDocument()
    expect(header.getByRole('link', { name: 'Suggest a relative' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /in the tree/ })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: '← Back to the family tree' })).toHaveAttribute('href', '/tree?person=nadege')
  })

  it.each([
    { role: 'member' as const, shown: false },
    { role: 'admin' as const, shown: true },
  ])('offers Add a relative to an admin, and Suggest a relative of them to a member: $role', async ({ role, shown }) => {
    renderPage({ role })

    await screen.findByRole('heading', { level: 1 })
    if (shown) {
      fireEvent.click(await screen.findByRole('button', { name: 'Add a relative' }))
      expect(screen.getByRole('list', { name: 'Add to Nadège’s family' })).toBeInTheDocument()
    } else {
      await screen.findByText('Mother')
      expect(screen.queryByRole('button', { name: 'Add a relative' })).not.toBeInTheDocument()
    }
    const suggest = screen.queryByRole('link', { name: 'Suggest a relative' })
    if (shown) {
      expect(suggest).not.toBeInTheDocument()
    } else {
      expect(suggest).toHaveAttribute('href', '/suggest?of=nadege')
    }
  })

  it('asks for a phone number, then says it was asked', async () => {
    const { fetch } = renderPage({
      answers: { 'POST /api/persons/nadege/contact-requests': { status: 200, body: { kind: 'phone', my_request_status: 'requested' } } },
    })

    const card = await contactDetails()
    expect(card.getByText('Phone number')).toBeInTheDocument()
    expect(card.getByText('Ask, and they decide')).toBeInTheDocument()
    fireEvent.click(await card.findByRole('button', { name: 'Request phone number' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Send request' }))

    expect(await screen.findByText('Phone number requested', { selector: '[role=status]' })).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith(
      '/api/persons/nadege/contact-requests',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ kind: 'phone', note: '' }) }),
    )
  })

  it('starts fresh on the next profile after asking on this one', async () => {
    const phone: Contact[] = [{ kind: 'phone', requestable: true, my_request_status: 'none' }]
    const { router } = renderPage({
      // Seen before, so the next profile's buttons render at once instead of after a load.
      cached: { jeanrobert: { person: full('jeanrobert'), contacts: phone } },
      answers: {
        'POST /api/persons/nadege/contact-requests': { status: 200, body: { kind: 'phone', my_request_status: 'requested' } },
        'GET /api/persons/jeanrobert': { status: 200, body: full('jeanrobert') },
        'GET /api/persons/jeanrobert/contacts': { status: 200, body: { contacts: phone } },
      },
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Request phone number' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Send request' }))
    await screen.findByText('Phone number requested', { selector: '[role=status]' })
    await act(() => router.navigate('/people/jeanrobert'))

    expect(await screen.findByRole('heading', { level: 1, name: 'Jean-Robert Pluviose' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Request phone number' })).toBeInTheDocument()
    expect(screen.queryByText('Phone number requested')).not.toBeInTheDocument()
  })

  it('asks for contacts afresh on each visit, never showing what an earlier one saw', async () => {
    const sharedPhone: Contact = {
      id: 'c1',
      kind: 'phone',
      platform: null,
      label: null,
      value: '+1 718 555 0123',
      visibility: 'on_request',
      href: null,
      shared_with_you: true,
    }
    const { router } = renderPage({
      answers: {
        'GET /api/persons/nadege/contacts': [
          { status: 200, body: { contacts: [sharedPhone] } },
          // Nadège took the share back while Maya was on Jean-Robert's profile.
          { status: 200, body: { contacts: [{ kind: 'phone', requestable: true, my_request_status: 'requested' }] } },
        ],
        'GET /api/persons/jeanrobert': { status: 200, body: full('jeanrobert') },
        'GET /api/persons/jeanrobert/contacts': { status: 200, body: { contacts: [] } },
      },
    })
    expect(await screen.findByText('+1 718 555 0123')).toBeInTheDocument()
    await act(() => router.navigate('/people/jeanrobert'))
    await screen.findByRole('heading', { level: 1, name: 'Jean-Robert Pluviose' })

    await act(() => router.navigate('/people/nadege'))

    expect(screen.getByRole('heading', { level: 1, name: 'Nadège Monestime Pluviose' })).toBeInTheDocument()
    expect(screen.queryByText('+1 718 555 0123')).not.toBeInTheDocument()
    expect(await screen.findByText('Phone number requested', { selector: ':not([role=status])' })).toBeInTheDocument()
    expect(screen.queryByText('+1 718 555 0123')).not.toBeInTheDocument()
  })

  it('drops the button when the number was already shared', async () => {
    renderPage({
      answers: { 'POST /api/persons/nadege/contact-requests': { status: 200, body: { kind: 'phone', my_request_status: 'shared' } } },
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Request phone number' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Send request' }))

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Request phone number' })).not.toBeInTheDocument())
    expect(screen.queryByText('Phone number requested')).not.toBeInTheDocument()
  })

  it.each([
    { name: 'the person', key: 'GET /api/persons/nadege' },
    { name: 'the contacts', key: 'GET /api/persons/nadege/contacts' },
  ])('says when $name can’t load', async ({ key }) => {
    renderPage({ answers: { [key]: { status: 500, body: { error: { code: 'internal', message: 'x' } } } } })

    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  it('says why a login linked to nobody can’t ask', async () => {
    renderPage({
      answers: { 'POST /api/persons/nadege/contact-requests': { status: 403, body: { error: { code: 'forbidden', message: 'x' } } } },
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Request phone number' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Send request' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Your login isn’t linked to you in the tree yet')
  })

  const contactsWith = (sharedWithYou: boolean): Contact[] => [
    {
      id: 'c1',
      kind: 'phone',
      platform: null,
      label: 'Mobile',
      value: '(555) 010-4121',
      visibility: 'on_request',
      href: null,
      shared_with_you: sharedWithYou,
    },
    {
      id: 'c2',
      kind: 'email',
      platform: null,
      label: null,
      value: 'nadege.p@example.com',
      visibility: 'family',
      href: null,
      shared_with_you: false,
    },
  ]

  it.each([
    { name: 'shared with you', sharedWithYou: true, shown: true },
    { name: 'not shared with you', sharedWithYou: false, shown: false },
  ])('shows a phone number on request only when $name, and what the family sees always', async ({ sharedWithYou, shown }) => {
    renderPage({ contacts: contactsWith(sharedWithYou) })

    const card = await contactDetails()
    expect(await card.findByRole('link', { name: 'nadege.p@example.com' })).toHaveAttribute('href', 'mailto:nadege.p@example.com')
    expect(card.getByText('Email')).toBeInTheDocument()
    expect(Boolean(card.queryByText('(555) 010-4121'))).toBe(shown)
    expect(Boolean(card.queryByText('Mobile · shared with you'))).toBe(shown)
  })

  it('opens a social account in a new tab', async () => {
    const instagram: Contact = {
      id: 'c3',
      kind: 'social',
      platform: 'instagram',
      label: null,
      value: '@nadege.p',
      visibility: 'family',
      href: 'https://www.instagram.com/nadege.p',
      shared_with_you: false,
    }
    renderPage({ contacts: [instagram] })

    const card = await contactDetails()
    const link = await card.findByRole('link', { name: '@nadege.p' })
    expect(link).toHaveAttribute('href', 'https://www.instagram.com/nadege.p')
    expect(link).toHaveAttribute('target', '_blank')
    expect(card.getByText('Instagram')).toBeInTheDocument()
  })

  it('lists contacts in My profile’s type order', async () => {
    const row = (id: string, kind: ContactMethod['kind'], value: string, platform: string | null = null): Contact => ({
      id,
      kind,
      platform,
      label: null,
      value,
      visibility: 'family',
      href: null,
      shared_with_you: false,
    })
    renderPage({
      contacts: [
        row('c1', 'social', '@nadege.p', 'instagram'),
        row('c2', 'email', 'nadege.p@example.com'),
        row('c3', 'phone', '(555) 010-4121'),
        { kind: 'whatsapp', requestable: true, my_request_status: 'none' },
      ],
    })

    const card = await contactDetails()
    await card.findByText('(555) 010-4121')
    const values = ['(555) 010-4121', 'nadege.p@example.com', '@nadege.p', 'WhatsApp'].map((text) => card.getByText(text))
    values.slice(1).forEach((value, i) => expect(values[i]!.compareDocumentPosition(value) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy())
  })

  it('says when nothing is shared with you', async () => {
    renderPage({ contacts: [] })

    expect(await (await contactDetails()).findByText('Nothing shared with you yet.')).toBeInTheDocument()
  })

  it('hides a shared phone number once a later refresh fails', async () => {
    renderPage({
      answers: {
        'GET /api/persons/nadege/contacts': [
          { status: 200, body: { contacts: contactsWith(true) } },
          { status: 500, body: { error: { code: 'internal', message: 'x' } } },
        ],
      },
    })
    expect(await screen.findByText('(555) 010-4121')).toBeInTheDocument()

    // Coming back to the window refreshes the contacts; this time the server fails.
    act(() => {
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByText('(555) 010-4121')).not.toBeInTheDocument()
  })

  it('hides a shared phone number while a refresh is on its way', async () => {
    const { fetch } = renderPage({ contacts: contactsWith(true) })
    expect(await screen.findByText('(555) 010-4121')).toBeInTheDocument()
    const answer = fetch.getMockImplementation()!
    let respond: (value: Response) => void = () => {}
    fetch.mockImplementation((url, init) =>
      url === '/api/persons/nadege/contacts' ? new Promise((resolve) => (respond = resolve)) : answer(url, init),
    )

    act(() => {
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })

    await waitFor(() => expect(screen.queryByText('(555) 010-4121')).not.toBeInTheDocument())
    act(() => respond(Response.json({ contacts: contactsWith(true) })))
    expect(await screen.findByText('(555) 010-4121')).toBeInTheDocument()
  })

  it('says when there’s no such person', async () => {
    renderPage({ answers: { 'GET /api/persons/nadege': { status: 404, body: { error: { code: 'not_found', message: 'x' } } } } })

    expect(await screen.findByText(/We couldn’t find that person/)).toBeInTheDocument()
    expect(document.title).toBe('Not found — Pluviose Family Hub')
    expect(screen.getByRole('link', { name: 'See everyone in Members' })).toHaveAttribute('href', '/members')
  })
})

describe('Profile header', () => {
  const rose = full('nadege', {
    first_name: 'Nadège',
    middle_name: 'Marie',
    last_name: 'Pluviose',
    nickname: 'Grann',
    birth_date: '1948-02-02',
    birth_date_precision: 'day',
    gender: 'female',
  })

  it('shows the middle name and nickname in the header', async () => {
    renderPage({ answers: { 'GET /api/persons/nadege': { status: 200, body: rose } } })

    expect(await screen.findByRole('heading', { level: 1, name: 'Nadège Marie Pluviose' })).toBeInTheDocument()
    expect(screen.getByText('“Grann”')).toBeInTheDocument()
  })
})

describe('PersonProfile for an admin', () => {
  const managed = full('nadege', {
    middle_name: 'Marie',
    maiden_name: 'Monestime',
    nickname: 'Grann',
    birth_date: '1948-02-02',
    birth_date_precision: 'day',
    gender: 'female',
    bio: 'Taught third grade for thirty years.',
  })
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
  const withLogin = [
    { id: 'u2', email: 'nadege@example.com', role: 'member', person: { id: 'nadege', first_name: 'Nadège', last_name: 'Pluviose' }, status: 'active', invite_expires_at: null },
  ] as Member[]
  const renderAdmin = ({ person = managed, answers = {}, members = withLogin }: { person?: Person; answers?: Record<string, Answer | Answer[]>; members?: Member[] } = {}) =>
    renderPage({ role: 'admin', contacts: [phone], members, answers: { 'GET /api/persons/nadege': { status: 200, body: person }, ...answers } })
  const openEdit = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Edit info' }))
    return within(screen.getByRole('dialog', { name: 'Nadège’s details' }))
  }
  const patches = (fetch: ReturnType<typeof vi.fn>) => fetch.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'PATCH')

  it.each([
    { role: 'member' as const, editable: false },
    { role: 'admin' as const, editable: true },
  ])('edits the profile in place for an admin only: $role', async ({ role, editable }) => {
    renderPage({ role, contacts: [{ ...phone, visibility: 'family' }], members: withLogin, answers: { 'GET /api/persons/nadege': { status: 200, body: managed } } })

    expect(await screen.findByRole('heading', { level: 1, name: 'Nadège Marie Monestime Pluviose' })).toBeInTheDocument()
    expect(await screen.findByText('(555) 010-4402')).toBeInTheDocument()
    expect(await screen.findByText('Mother')).toBeInTheDocument()
    expect(screen.getByText('“Taught third grade for thirty years.”')).toBeInTheDocument()
    expect(Boolean(screen.queryByRole('button', { name: 'Edit info' }))).toBe(editable)
    expect(Boolean(screen.queryByRole('button', { name: 'Change Nadège’s photo' }))).toBe(editable)
    expect(Boolean(screen.queryByRole('switch', { name: 'Mobile' }))).toBe(editable)
    // The Headline is edited in Edit info's dialog, never on the page.
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('shows their details, story and every contact, worded for them', async () => {
    renderAdmin()

    expect(await screen.findByText('“Grann”')).toBeInTheDocument()
    expect(await screen.findByText('Mother')).toBeInTheDocument()
    expect(screen.getByText('Birthday February 2')).toBeInTheDocument()
    expect(screen.getByText('“Taught third grade for thirty years.”')).toBeInTheDocument()
    expect(await screen.findByRole('switch', { name: 'Mobile' })).toHaveAccessibleDescription('Hidden')
    expect(screen.queryByText(/What you add starts hidden/)).not.toBeInTheDocument()
  })

  it('won’t let a phone be asked for without a login to answer', async () => {
    const { fetch } = renderAdmin({ members: [] })

    const mobile = await screen.findByRole('switch', { name: 'Mobile' })
    await waitFor(() => expect(mobile).toHaveAccessibleDescription('Hidden: needs a login to ask'))
    expect(mobile).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(mobile)
    expect(patches(fetch)).toEqual([])
  })

  it('saves their headline and contacts through the admin routes', async () => {
    const { fetch } = renderAdmin({
      answers: {
        'PATCH /api/persons/nadege': { status: 200, body: { ...managed, bio: 'Retired.' } },
        'PATCH /api/persons/nadege/contacts/c1': { status: 200, body: { ...phone, visibility: 'on_request' } },
        'GET /api/persons/nadege/contacts': [
          { status: 200, body: { contacts: [phone] } },
          { status: 200, body: { contacts: [{ ...phone, visibility: 'on_request' }] } },
        ],
      },
    })

    const dialog = await openEdit()
    const headline = dialog.getByLabelText('Headline (optional)')
    expect(headline).toHaveValue('Taught third grade for thirty years.')
    expect(headline).toHaveAttribute('maxlength', '150')
    fireEvent.change(headline, { target: { value: ' Retired. ' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(await screen.findByRole('switch', { name: 'Mobile' }))

    await waitFor(() => expect(screen.getByRole('switch', { name: 'Mobile' })).toHaveAccessibleDescription('Family can ask'))
    expect(patches(fetch).map(([url, init]) => [url, JSON.parse((init as RequestInit).body as string)])).toEqual([
      ['/api/persons/nadege', { bio: 'Retired.' }],
      ['/api/persons/nadege/contacts/c1', { visibility: 'on_request' }],
    ])
  })

  it('edits the details in a dialog without the photo, the headline on the Name tab, and Cancel puts focus back', async () => {
    renderAdmin()
    const dialog = await openEdit()

    expect(dialog.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Name', 'Birthday', 'Life'])
    expect(dialog.getByRole('tab', { name: 'Name' })).toHaveAttribute('aria-selected', 'true')
    expect(dialog.getByRole('tabpanel', { name: 'Name' })).toContainElement(dialog.getByLabelText('First Name'))
    expect(dialog.getByRole('tabpanel', { name: 'Name' })).toContainElement(dialog.getByLabelText('Headline (optional)'))
    fireEvent.click(dialog.getByRole('tab', { name: 'Birthday' }))
    expect(dialog.getByRole('tabpanel', { name: 'Birthday' })).toContainElement(dialog.getByLabelText('Birthday', { selector: 'input' }))
    expect(dialog.queryByRole('tabpanel', { name: 'Name' })).not.toBeInTheDocument()
    expect(dialog.queryByRole('button', { name: /photo/i })).not.toBeInTheDocument()
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit info' })).toHaveFocus())
  })

  it('can’t be closed while it saves', async () => {
    const { fetch } = renderAdmin()
    const answer = fetch.getMockImplementation()!
    fetch.mockImplementation((url, init) => (init?.method === 'PATCH' ? new Promise<Response>(() => {}) : answer(url, init)))
    const dialog = await openEdit()

    fireEvent.change(dialog.getByLabelText('Nickname (optional)'), { target: { value: 'Ti Nad' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))
    expect(await dialog.findByRole('button', { name: 'Saving…' })).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })

    expect(screen.getByRole('dialog', { name: 'Nadège’s details' })).toBeInTheDocument()
  })

  it('moves a maiden name on its own to the middle name when its box is changed', async () => {
    const lone = { ...managed, middle_name: null }
    const { fetch } = renderAdmin({
      person: lone,
      answers: { 'PATCH /api/persons/nadege': { status: 200, body: { ...lone, middle_name: 'Monestime', maiden_name: null } } },
    })
    const dialog = await openEdit()

    expect(dialog.getByLabelText('Maiden or Middle Name (optional)')).toHaveValue('Monestime')
    fireEvent.change(dialog.getByLabelText('Maiden or Middle Name (optional)'), { target: { value: 'Monestimé' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(JSON.parse(patches(fetch)[0]![1].body as string)).toEqual({ middle_name: 'Monestimé', maiden_name: null })
  })

  it('sends only what changed, then shows it and puts focus back', async () => {
    const { fetch } = renderAdmin({
      answers: {
        'GET /api/persons/nadege': [
          { status: 200, body: managed },
          { status: 200, body: { ...managed, nickname: 'Ti Nad', gender: 'unknown' } },
        ],
        'PATCH /api/persons/nadege': { status: 200, body: { ...managed, nickname: 'Ti Nad', gender: 'unknown' } },
      },
    })
    const dialog = await openEdit()

    expect(dialog.getByLabelText('Maiden or Middle Name (optional)')).toHaveValue('Marie')
    fireEvent.change(dialog.getByLabelText('Nickname (optional)'), { target: { value: ' Ti Nad ' } })
    fireEvent.click(dialog.getByRole('tab', { name: 'Birthday' }))
    expect(dialog.getByLabelText('Birthday', { selector: 'input' })).toHaveValue('1948-02-02')
    expect(dialog.getByRole('button', { name: 'Female' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(dialog.getByRole('button', { name: 'Not known' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(JSON.parse(patches(fetch)[0]![1].body as string)).toEqual({ nickname: 'Ti Nad', gender: 'unknown' })
    expect(await screen.findByText('“Ti Nad”')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit info' })).toHaveFocus())
  })

  it('asks for a date of death once passed away, and needs a first name, opening the page to fix', async () => {
    const { fetch } = renderAdmin()
    const dialog = await openEdit()

    fireEvent.change(dialog.getByLabelText('First Name'), { target: { value: '  ' } })
    fireEvent.click(dialog.getByRole('tab', { name: 'Life' }))
    expect(dialog.queryByLabelText('Date of Death (optional)')).not.toBeInTheDocument()
    fireEvent.click(dialog.getByRole('button', { name: 'Passed away' }))
    fireEvent.change(dialog.getAllByLabelText('How Sure')[1]!, { target: { value: 'year' } })
    fireEvent.change(dialog.getByLabelText('Date of Death (optional)'), { target: { value: '201' } })
    expect(dialog.getByText('Write the year with four digits, like 1965.')).toBeInTheDocument()

    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))

    expect(dialog.getByRole('tab', { name: 'Name' })).toHaveAttribute('aria-selected', 'true')
    expect(dialog.getByRole('alert')).toHaveTextContent('Write their first name.')
    expect(dialog.getByLabelText('First Name')).toHaveFocus()

    fireEvent.change(dialog.getByLabelText('First Name'), { target: { value: 'Nadège' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))
    expect(dialog.getByRole('tab', { name: 'Life' })).toHaveAttribute('aria-selected', 'true')
    expect(dialog.getByLabelText('Date of Death (optional)')).toHaveFocus()
    expect(patches(fetch)).toEqual([])
  })

  it('won’t send a birthplace longer than the server takes', async () => {
    const { fetch } = renderAdmin()
    const dialog = await openEdit()

    fireEvent.click(dialog.getByRole('tab', { name: 'Birthday' }))
    // Accented letters count once each, as the server counts them.
    fireEvent.change(dialog.getByLabelText('Birthplace (optional)'), { target: { value: 'é'.repeat(200) } })
    expect(dialog.queryByRole('alert')).not.toBeInTheDocument()
    fireEvent.change(dialog.getByLabelText('Birthplace (optional)'), { target: { value: 'é'.repeat(201) } })
    expect(dialog.getByRole('alert')).toHaveTextContent('Keep the birthplace to 200 characters.')
    expect(dialog.getByLabelText('Birthplace (optional)')).toHaveAttribute('aria-invalid', 'true')

    fireEvent.click(dialog.getByRole('tab', { name: 'Name' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))

    expect(dialog.getByRole('tab', { name: 'Birthday' })).toHaveAttribute('aria-selected', 'true')
    expect(dialog.getByLabelText('Birthplace (optional)')).toHaveFocus()
    expect(patches(fetch)).toEqual([])
  })

  it('won’t send a death before the birthday, and says what the server refused', async () => {
    const { fetch } = renderAdmin({
      answers: {
        'PATCH /api/persons/nadege': {
          status: 400,
          body: { error: { code: 'validation_error', message: 'invalid person: the nickname is longer than 100 characters' } },
        },
      },
    })
    const dialog = await openEdit()

    fireEvent.click(dialog.getByRole('tab', { name: 'Life' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Passed away' }))
    fireEvent.change(dialog.getAllByLabelText('How Sure')[1]!, { target: { value: 'year' } })
    fireEvent.change(dialog.getByLabelText('Date of Death (optional)'), { target: { value: '1940' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))

    expect(dialog.getByText('The date of death can’t be before the birthday.')).toBeInTheDocument()
    expect(dialog.getByLabelText('Date of Death (optional)')).toHaveFocus()
    expect(patches(fetch)).toEqual([])

    fireEvent.change(dialog.getByLabelText('Date of Death (optional)'), { target: { value: '2019' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))

    expect(await dialog.findByRole('alert')).toHaveTextContent('The nickname is longer than 100 characters.')
  })

  it('keeps a year-only birthday through Exact day and back', async () => {
    const { fetch } = renderAdmin({ person: { ...managed, birth_date: '1948', birth_date_precision: 'year' } })
    const dialog = await openEdit()
    const sure = dialog.getAllByLabelText('How Sure')[0]!

    fireEvent.change(sure, { target: { value: 'day' } })
    fireEvent.change(sure, { target: { value: 'year' } })

    expect(dialog.getByLabelText('Birthday', { selector: 'input' })).toHaveValue('1948')
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(patches(fetch)).toEqual([])
  })

  it.each([
    {
      name: 'keeps a cleared birthday cleared when How Sure changes',
      person: managed,
      steps: (dialog: ReturnType<typeof within>) => {
        fireEvent.change(dialog.getByLabelText('Birthday', { selector: 'input' }), { target: { value: '' } })
        fireEvent.change(dialog.getAllByLabelText('How Sure')[0]!, { target: { value: 'year' } })
        expect(dialog.getByLabelText('Birthday', { selector: 'input' })).toHaveValue('')
      },
      body: { birth_date: null, birth_date_precision: null },
    },
    {
      name: 'sends a birthday with its precision even when only the day changed',
      person: managed,
      steps: (dialog: ReturnType<typeof within>) => fireEvent.change(dialog.getByLabelText('Birthday', { selector: 'input' }), { target: { value: '1948-02-03' } }),
      body: { birth_date: '1948-02-03', birth_date_precision: 'day' },
    },
    {
      name: 'clears the date of death along with marking them living',
      person: { ...managed, is_deceased: true },
      steps: (dialog: ReturnType<typeof within>) => {
        fireEvent.click(dialog.getByRole('tab', { name: 'Life' }))
        fireEvent.click(dialog.getByRole('button', { name: 'Living' }))
      },
      body: { is_deceased: false, death_date: null, death_date_precision: null },
    },
  ])('$name', async ({ person, steps, body }) => {
    const { fetch } = renderAdmin({ person, answers: { 'PATCH /api/persons/nadege': { status: 200, body: managed } } })
    const dialog = await openEdit()

    steps(dialog)
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(patches(fetch)[0]?.[1].body).toBe(JSON.stringify(body)))
  })

  it('points at the month when it’s missing', async () => {
    renderAdmin()
    const dialog = await openEdit()

    fireEvent.change(dialog.getAllByLabelText('How Sure')[0]!, { target: { value: 'month' } })
    expect(dialog.getByLabelText('Birthday: month')).toHaveValue('02')
    fireEvent.change(dialog.getByLabelText('Birthday: month'), { target: { value: '' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))

    const month = dialog.getByLabelText('Birthday: month')
    expect(month).toHaveFocus()
    expect(month).toHaveAttribute('aria-invalid', 'true')
    expect(month).toHaveAccessibleDescription('Pick the month too.')
  })
})
