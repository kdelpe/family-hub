import type { ReactNode } from 'react'
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { authKeys, startSession, type User } from '../../api/auth'
import { type ContactMethod, contactKeys, contactRequestKeys } from '../../api/contacts'
import { type Person, personKeys } from '../../api/persons'
import { AccountMenu } from '../../app/AccountMenu'
import { resetTheme } from '../../lib/theme'
import { Account } from '../Account/Account'
import { SuggestRelative } from '../Account/SuggestRelative'
import { Requests } from '../Requests/Requests'
import { MyProfile } from './MyProfile'

const maya: Person = {
  id: 'maya',
  first_name: 'Maya',
  middle_name: null,
  last_name: 'Pluviose',
  nickname: null,
  maiden_name: null,
  birth_place: null,
  gender: 'female',
  birth_date: '1978-06-06',
  birth_date_precision: 'day',
  death_date: null,
  death_date_precision: null,
  is_deceased: false,
  bio: 'Keeper of the family recipes.',
  avatar_media_id: null,
}

const method = (over: Partial<ContactMethod> & Pick<ContactMethod, 'id' | 'kind' | 'value'>): ContactMethod => ({
  platform: null,
  label: null,
  visibility: 'hidden',
  href: null,
  shared_with_you: false,
  ...over,
})

const contacts: ContactMethod[] = [
  method({ id: 'c1', kind: 'social', platform: 'instagram', value: '@maya.p' }),
  method({ id: 'c2', kind: 'email', value: 'maya@example.com', visibility: 'family' }),
  method({ id: 'c3', kind: 'phone', label: 'Mobile', value: '(555) 010-7781' }),
]

type Answer = { status: number; body?: unknown }

function renderPage(answers: Record<string, Answer> = {}, user: Partial<User> = {}, person: Person | null = maya, page: ReactNode = <MyProfile />) {
  let rows = contacts
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const key = `${method} ${url}`
    // Read at call time, so a test can change an answer midway.
    // Like the server, the /me lists answer for whoever the login is linked to now.
    const linked = client.getQueryData<User>(authKeys.me)?.person_id
    const defaults: Record<string, Answer> = {
      'GET /api/me/contacts': { status: 200, body: { person_id: linked, contacts: rows } },
      'GET /api/me/contact-requests': { status: 200, body: { person_id: linked, requests: [] } },
      'GET /api/me/emails': { status: 200, body: { email: 'maya@example.com', reminder_emails: true } },
    }
    const answer = answers[key] ?? defaults[key]
    // Like the server, a write that worked changes what the next read of your contacts returns.
    if (answer && answer.status < 300 && url.startsWith('/api/me/contacts') && method !== 'GET') {
      const id = url.split('/').pop()
      const row = answer.body as ContactMethod
      rows =
        method === 'POST'
          ? [...rows, row]
          : method === 'DELETE'
            ? rows.filter((r) => r.id !== id)
            : rows.map((r) => (r.id === id ? row : r))
    }
    return answer
      ? Promise.resolve(new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status }))
      : Promise.reject(new TypeError('Failed to fetch'))
  })
  vi.stubGlobal('fetch', fetch)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(authKeys.me, { id: 'u', email: 'maya@example.com', role: 'member', person_id: 'maya', ...user })
  if (person) {
    client.setQueryData(personKeys.one('maya'), person)
  }
  const router = createMemoryRouter(
    [
      { path: '/profile', element: page },
      { path: '/auth/login', element: <p>Sign in page</p> },
    ],
    { initialEntries: ['/profile'] },
  )
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { fetch, client, router }
}

// Holds the next read of url until the test answers it, the way a slow refresh overtakes a save.
function holdNextRead(fetch: ReturnType<typeof renderPage>['fetch'], url: string) {
  const answer = fetch.getMockImplementation()!
  let release: (body: unknown) => void = () => {}
  let held = false
  fetch.mockImplementation((u, init) => {
    if (u === url && (init?.method ?? 'GET') === 'GET' && !held) {
      held = true
      return new Promise<Response>((resolve) => (release = (body) => resolve(Response.json(body))))
    }
    return answer(u, init)
  })
  return { isHeld: () => held, release: (body: unknown) => release(body) }
}

const contactSwitches = () => within(screen.getByRole('region', { name: 'Contact info' })).getAllByRole('switch')

// Coming back to the window refreshes what the page shows.
const refocus = () =>
  act(() => {
    focusManager.setFocused(false)
    focusManager.setFocused(true)
  })

// Until nothing is being read and the page has caught up.
async function settled(client: QueryClient) {
  await vi.waitFor(() => expect(client.isFetching()).toBe(0))
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
}

const sent = (fetch: ReturnType<typeof vi.fn>, method: string, url: string) =>
  fetch.mock.calls.find(([u, init]) => u === url && (init as RequestInit | undefined)?.method === method)?.[1] as
    | RequestInit
    | undefined

afterEach(() => {
  vi.unstubAllGlobals()
  focusManager.setFocused(undefined)
})

describe('MyProfile', () => {
  it('shows who you are and your headline as a quote in the header, then your contacts in the mockup’s order', async () => {
    renderPage()

    const header = within(screen.getByRole('region', { name: 'Maya Pluviose' }))
    expect(header.getByRole('heading', { level: 1, name: 'Maya Pluviose' })).toBeInTheDocument()
    expect(header.getByText('Born June 6, 1978')).toBeInTheDocument()
    expect(header.getByText('“Keeper of the family recipes.”')).toBeInTheDocument()
    expect(header.getByRole('button', { name: 'Change your photo' })).toBeInTheDocument()
    // The Headline is edited in Edit info's dialog, never on the page.
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    const contacts = within(await screen.findByRole('region', { name: 'Contact info' }))
    expect(await contacts.findByRole('button', { name: 'Add a contact' })).toHaveTextContent('+ Add')
    expect(contacts.getByText('Nothing is shared until you turn it on, and your address never is.')).toBeInTheDocument()
    const switches = contacts.getAllByRole('switch')
    expect(switches.map((s) => s.textContent)).toEqual([
      'Only me',
      'Visible to family',
      'Only me',
    ])
    expect(screen.getByRole('switch', { name: 'Mobile' })).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Instagram' })).toBeInTheDocument()
  })

  it.each([
    { name: 'with the birthplace when set', place: 'Port-au-Prince, Haiti', line: 'Born June 6, 1978 · Port-au-Prince, Haiti' },
    { name: 'alone without one', place: null, line: 'Born June 6, 1978' },
  ])('shows your birthday in the header, $name', ({ place, line }) => {
    renderPage({}, {}, { ...maya, birth_place: place })

    expect(within(screen.getByRole('region', { name: 'Maya Pluviose' })).getByText(line)).toBeInTheDocument()
  })

  it.each([
    { role: 'member' as const, addRelative: false },
    { role: 'admin' as const, addRelative: true },
  ])('puts Edit info and Add a relative for an admin, or Suggest a relative, in the header, and emails beside the contacts: $role', async ({ role, addRelative }) => {
    const tree = { persons: [{ ...maya, side: 'first', bio_excerpt: null }], relationships: [] }
    renderPage({ 'GET /api/tree': { status: 200, body: tree } }, { role })

    // Requests and sign-in live in the account menu; the Family tree tab opens on you.
    const header = within(screen.getByRole('region', { name: 'Maya Pluviose' }))
    expect(header.getByRole('button', { name: 'Edit info' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'See me in the tree' })).not.toBeInTheDocument()
    expect(await within(await screen.findByRole('region', { name: 'Contact info' })).findAllByRole('switch')).not.toEqual([])
    expect(screen.getByRole('region', { name: 'Emails' })).toBeInTheDocument()
    if (addRelative) {
      expect(await header.findByRole('button', { name: 'Add a relative' })).toBeInTheDocument()
      expect(header.queryByRole('link', { name: 'Suggest a relative' })).not.toBeInTheDocument()
    } else {
      expect(header.queryByRole('button', { name: 'Add a relative' })).not.toBeInTheDocument()
      expect(header.getByRole('link', { name: 'Suggest a relative' })).toHaveAttribute('href', '/suggest')
    }
  })

  it.each([
    { name: 'a new one, trimmed', typed: '  Nurse in Boston. ', bio: 'Nurse in Boston.', shown: '“Nurse in Boston.”' },
    { name: 'an emptied one, as none', typed: '  ', bio: null, shown: null },
  ])('saves your headline through Edit info: $name', async ({ typed, bio, shown }) => {
    const { fetch } = renderPage({ 'PATCH /api/persons/maya': { status: 200, body: { ...maya, bio } } })

    fireEvent.click(screen.getByRole('button', { name: 'Edit info' }))
    const form = within(screen.getByRole('form', { name: 'Your details' }))
    const headline = form.getByLabelText(/^Headline/)
    expect(headline).toHaveValue('Keeper of the family recipes.')
    expect(headline).toHaveAttribute('maxlength', '150')
    fireEvent.change(headline, { target: { value: typed } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('form', { name: 'Your details' })).not.toBeInTheDocument())
    expect(sent(fetch, 'PATCH', '/api/persons/maya')?.body).toBe(JSON.stringify({ bio }))
    expect(screen.queryByText('“Keeper of the family recipes.”')).not.toBeInTheDocument()
    if (shown) {
      expect(screen.getByText(shown)).toBeInTheDocument()
    }
  })

  it.each([
    { name: 'a phone can be asked for', row: 'Mobile', id: 'c3', want: 'on_request', status: 'Family can ask' },
    { name: 'a social account is shown', row: 'Instagram', id: 'c1', want: 'family', status: 'Visible to family' },
    { name: 'turning off hides it', row: 'Email', id: 'c2', want: 'hidden', status: 'Only me' },
  ])('switches: $name', async ({ row, id, want, status }) => {
    const before = contacts.find((c) => c.id === id)!
    const { fetch } = renderPage({
      [`PATCH /api/me/contacts/${id}`]: { status: 200, body: { ...before, visibility: want } },
    })

    fireEvent.click(await screen.findByRole('switch', { name: row }))

    await vi.waitFor(() => expect(screen.getByRole('switch', { name: row })).toHaveTextContent(status))
    expect(screen.getByRole('switch', { name: row })).toHaveAttribute('aria-checked', String(want !== 'hidden'))
    expect(sent(fetch, 'PATCH', `/api/me/contacts/${id}`)?.body).toBe(JSON.stringify({ visibility: want }))
  })

  it('keeps an address “Only me”: its switch can’t be turned on', async () => {
    const home = method({ id: 'c4', kind: 'address', label: 'Home', value: '88 Linden St' })
    const { fetch } = renderPage({ 'GET /api/me/contacts': { status: 200, body: { person_id: 'maya', contacts: [...contacts, home] } } })

    const toggle = await screen.findByRole('switch', { name: 'Home' })
    fireEvent.click(toggle)

    expect(toggle).toHaveAttribute('aria-disabled', 'true')
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    expect(toggle).toHaveTextContent('Only me')
    expect(sent(fetch, 'PATCH', '/api/me/contacts/c4')).toBeUndefined()
  })

  it('adds a contact as “Only me”, without a label typed for another type, and says what the server refused', async () => {
    const { fetch } = renderPage({
      'POST /api/me/contacts': {
        status: 400,
        body: { error: { code: 'validation_error', message: 'invalid contact method: the value must be an email address like name@example.com' } },
      },
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Add a contact' }))
    const form = within(screen.getByRole('form', { name: 'Add a contact' }))
    fireEvent.change(form.getByLabelText(/Label/), { target: { value: 'Work' } })
    fireEvent.click(form.getByRole('button', { name: 'Email' }))
    expect(form.queryByLabelText(/Label/)).not.toBeInTheDocument()
    fireEvent.change(form.getByLabelText('Email'), { target: { value: 'maya@' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))

    expect(await form.findByRole('alert')).toHaveTextContent('The value must be an email address like name@example.com.')
    expect(sent(fetch, 'POST', '/api/me/contacts')?.body).toBe(
      JSON.stringify({ kind: 'email', platform: null, visibility: 'hidden', label: null, value: 'maya@' }),
    )
  })

  it('puts dashes in a phone number as it’s typed', async () => {
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Add a contact' }))
    const value = within(screen.getByRole('form', { name: 'Add a contact' })).getByLabelText('Phone')
    fireEvent.change(value, { target: { value: '1111111111' } })

    expect(value).toHaveValue('111-111-1111')
  })

  it('asks for an address in parts and saves it as lines', async () => {
    const { fetch } = renderPage({ 'POST /api/me/contacts': { status: 201, body: method({ id: 'c4', kind: 'address', value: '' }) } })

    fireEvent.click(await screen.findByRole('button', { name: 'Add a contact' }))
    const form = within(screen.getByRole('form', { name: 'Add a contact' }))
    fireEvent.click(form.getByRole('button', { name: 'Address' }))
    expect(form.getByRole('group', { name: 'Address (optional)' })).toBeInTheDocument()
    fireEvent.change(form.getByLabelText('Street Address'), { target: { value: '88 Linden St' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))
    expect(form.getByRole('alert')).toHaveTextContent('Enter the street and the city.')

    fireEvent.change(form.getByLabelText('City'), { target: { value: 'Montreal' } })
    fireEvent.change(form.getByLabelText(/State, Province or Region/), { target: { value: 'Quebec' } })
    fireEvent.change(form.getByLabelText(/ZIP or Postal Code/), { target: { value: 'H2X 1Y4' } })
    fireEvent.change(form.getByLabelText('Country'), { target: { value: 'Canada' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))

    await vi.waitFor(() =>
      expect(sent(fetch, 'POST', '/api/me/contacts')?.body).toBe(
        JSON.stringify({ kind: 'address', platform: null, visibility: 'hidden', label: null, value: '88 Linden St\nMontreal, Quebec H2X 1Y4\nCanada' }),
      ),
    )
  })

  it.each([
    { opener: 'Add a contact', form: 'Add a contact' },
    { opener: 'Edit info', form: 'Your details' },
  ])('hands focus back to $opener when its dialog closes', async ({ opener, form }) => {
    renderPage()

    const button = await screen.findByRole('button', { name: opener })
    button.focus()
    fireEvent.click(button)
    fireEvent.click(within(screen.getByRole('form', { name: form })).getByRole('button', { name: 'Cancel' }))

    await vi.waitFor(() => expect(button).toHaveFocus())
  })

  it.each([
    { role: 'member' as const, tabs: [] as string[], form: 'Your details' },
    { role: 'admin' as const, tabs: ['Name', 'Birthday', 'Life'], form: null },
  ])('opens the full details dialog from Edit info for an admin, the short one for a member: $role', async ({ role, tabs, form }) => {
    renderPage({}, { role })

    fireEvent.click(await screen.findByRole('button', { name: 'Edit info' }))

    const dialog = within(await screen.findByRole('dialog', { name: 'Your details' }))
    expect(dialog.queryAllByRole('tab').map((t) => t.textContent)).toEqual(tabs)
    if (form) {
      expect(dialog.getByRole('form', { name: form })).toBeInTheDocument()
    }
  })

  it('keeps the dialog open, emptied, after “Save and add another”', async () => {
    const added = method({ id: 'c4', kind: 'social', platform: 'facebook', value: 'maya.p' })
    renderPage({ 'POST /api/me/contacts': { status: 201, body: added } })

    fireEvent.click(await screen.findByRole('button', { name: 'Add a contact' }))
    const form = within(screen.getByRole('form', { name: 'Add a contact' }))
    fireEvent.click(form.getByRole('button', { name: 'Facebook' }))
    fireEvent.change(form.getByLabelText('Facebook Handle or Link'), { target: { value: 'maya.p' } })
    fireEvent.click(form.getByRole('button', { name: 'Save and add another' }))

    expect(await form.findByRole('status')).toHaveTextContent('Added Facebook.')
    expect(form.getByLabelText('Facebook Handle or Link')).toHaveValue('')
    expect(form.getByRole('button', { name: 'Facebook' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(form.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('form', { name: 'Add a contact' })).not.toBeInTheDocument()
    expect(await screen.findByRole('switch', { name: 'Facebook' })).toBeInTheDocument()
  })

  it('edits and removes a contact', async () => {
    const { fetch } = renderPage({
      'PATCH /api/me/contacts/c3': { status: 200, body: { ...contacts[2], label: 'Cell' } },
      'DELETE /api/me/contacts/c3': { status: 204 },
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Edit Mobile' }))
    let form = within(screen.getByRole('form', { name: 'Edit Phone' }))
    fireEvent.change(form.getByLabelText(/Label/), { target: { value: 'Cell' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('switch', { name: 'Cell' })).toBeInTheDocument()
    expect(sent(fetch, 'PATCH', '/api/me/contacts/c3')?.body).toBe(JSON.stringify({ label: 'Cell' }))

    fireEvent.click(screen.getByRole('button', { name: 'Edit Cell' }))
    form = within(screen.getByRole('form', { name: 'Edit Phone' }))
    fireEvent.click(form.getByRole('button', { name: 'Remove' }))
    expect(fetch).not.toHaveBeenCalledWith('/api/me/contacts/c3', expect.objectContaining({ method: 'DELETE' }))
    fireEvent.click(form.getByRole('button', { name: 'Yes, remove' }))
    await vi.waitFor(() => expect(screen.queryByRole('switch', { name: 'Cell' })).not.toBeInTheDocument())
    expect(contactSwitches()).toHaveLength(2)
  })

  it.each([
    { name: 'one typed before the parts is edited as its text', value: '88 Linden St, Boston, MA', textBox: true },
    { name: 'one in parts opens in its boxes', value: '88 Linden St\nBoston, MA 02118\nUnited States', textBox: false },
  ])('edits an address: $name', async ({ value, textBox }) => {
    const home = method({ id: 'c4', kind: 'address', label: 'Home', value })
    renderPage({ 'GET /api/me/contacts': { status: 200, body: { person_id: 'maya', contacts: [...contacts, home] } } })

    fireEvent.click(await screen.findByRole('button', { name: 'Edit Home' }))
    const form = within(screen.getByRole('form', { name: 'Edit Address' }))

    if (textBox) {
      expect(form.getByLabelText('Address')).toHaveValue(value)
      expect(form.queryByLabelText('City')).not.toBeInTheDocument()
    } else {
      expect(form.getByLabelText('City')).toHaveValue('Boston')
      expect(form.getByLabelText(/ZIP or Postal Code/)).toHaveValue('02118')
      expect(form.getByLabelText('Country')).toHaveValue('United States')
    }
  })

  it('changes the password, checks the confirmation, then sends you to sign in again', async () => {
    const answers: Record<string, Answer> = {
      'POST /api/auth/password/change': {
        status: 400,
        body: { error: { code: 'wrong_password', message: 'current password is incorrect' } },
      },
    }
    const { fetch, client } = renderPage(answers, {}, maya, <Account />)

    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))
    const savePassword = () => within(screen.getByRole('form', { name: 'Change password' })).getByRole('button', { name: 'Save' })
    fireEvent.change(screen.getByLabelText('Current Password'), { target: { value: 'old one here' } })
    fireEvent.change(screen.getByLabelText('New Password'), { target: { value: 'short' } })
    fireEvent.click(savePassword())
    expect(screen.getByText('Use at least 8 characters.')).toBeInTheDocument()
    expect(sent(fetch, 'POST', '/api/auth/password/change')).toBeUndefined()

    fireEvent.change(screen.getByLabelText('New Password'), { target: { value: 'a long new phrase' } })
    fireEvent.change(screen.getByLabelText('Confirm New Password'), { target: { value: 'a long new phrse' } })
    fireEvent.click(savePassword())
    expect(screen.getByText(/The passwords don’t match/)).toBeInTheDocument()
    expect(sent(fetch, 'POST', '/api/auth/password/change')).toBeUndefined()

    fireEvent.change(screen.getByLabelText('Confirm New Password'), { target: { value: 'a long new phrase' } })
    fireEvent.click(savePassword())
    expect(await screen.findByText('That’s not your current password.')).toBeInTheDocument()

    answers['POST /api/auth/password/change'] = { status: 204 }
    fireEvent.click(savePassword())
    expect(await screen.findByText('Sign in page')).toBeInTheDocument()
    expect(client.getQueryData(personKeys.one('maya'))).toBeUndefined()
  })

  it('closes the account after the password and a confirmation, then sends you to sign in', async () => {
    const answers: Record<string, Answer> = {
      'POST /api/auth/account/close': { status: 400, body: { error: { code: 'wrong_password', message: 'current password is incorrect' } } },
    }
    const { fetch, client, router } = renderPage(answers, {}, maya, <Account />)
    const form = () => within(screen.getByRole('form', { name: 'Close my account' }))

    fireEvent.click(screen.getByRole('button', { name: 'Close my account' }))
    expect(screen.getByLabelText('Current Password')).toHaveFocus()
    fireEvent.click(form().getByRole('button', { name: 'Close my account' }))
    expect(screen.getByText('Enter your current password.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Current Password'), { target: { value: 'not it' } })
    fireEvent.click(form().getByRole('button', { name: 'Close my account' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Keep my account' }))
    expect(sent(fetch, 'POST', '/api/auth/account/close')).toBeUndefined()

    fireEvent.click(form().getByRole('button', { name: 'Close my account' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Yes, close it' }))
    expect(await screen.findByText('That’s not your current password.')).toBeInTheDocument()

    answers['POST /api/auth/account/close'] = { status: 204 }
    fireEvent.click(screen.getByRole('checkbox', { name: /Also remove my contact details/ }))
    fireEvent.click(form().getByRole('button', { name: 'Close my account' }))
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByText('Your login and contact details are removed. Your place in the family tree stays.')).toBeInTheDocument()
    fireEvent.click(dialog.getByRole('button', { name: 'Yes, close it' }))

    expect(await screen.findByText('Sign in page')).toBeInTheDocument()
    expect(JSON.parse(sent(fetch, 'POST', '/api/auth/account/close')!.body as string)).toEqual({ current_password: 'not it', remove_contacts: false })
    expect(JSON.parse(fetch.mock.calls.at(-1)![1]!.body as string)).toEqual({ current_password: 'not it', remove_contacts: true })
    expect(router.state.location.state).toEqual({ notice: 'closed', email: '' })
    expect(client.getQueryData(personKeys.one('maya'))).toBeUndefined()
  })

  it('leaves alone whoever signed in from another tab while the account was closing', async () => {
    const { fetch, client, router } = renderPage({}, {}, maya, <Account />)
    const answer = fetch.getMockImplementation()!
    let finish: () => void = () => {}
    fetch.mockImplementation((url, init) =>
      url === '/api/auth/account/close'
        ? new Promise<Response>((resolve) => (finish = () => resolve(new Response(null, { status: 204 }))))
        : answer(url, init),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Close my account' }))
    fireEvent.change(screen.getByLabelText('Current Password'), { target: { value: 'mine' } })
    fireEvent.click(within(screen.getByRole('form', { name: 'Close my account' })).getByRole('button', { name: 'Close my account' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Yes, close it' }))
    await vi.waitFor(() => expect(sent(fetch, 'POST', '/api/auth/account/close')).toBeDefined())
    const rosa: User = { id: 'r', email: 'rosa@example.com', role: 'member', person_id: null }
    act(() => startSession(client, rosa))
    await act(async () => finish())
    await settled(client)

    expect(router.state.location.pathname).toBe('/profile')
    expect(client.getQueryData(authKeys.me)).toEqual(rosa)
  })

  it('says why the last admin can’t close, and offers no contact choice to a login linked to no one', async () => {
    renderPage(
      { 'POST /api/auth/account/close': { status: 409, body: { error: { code: 'last_admin', message: 'make someone else an admin' } } } },
      { role: 'admin', person_id: null },
      null,
      <Account />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Close my account' }))
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Current Password'), { target: { value: 'mine' } })
    fireEvent.click(within(screen.getByRole('form', { name: 'Close my account' })).getByRole('button', { name: 'Close my account' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Yes, close it' }))

    expect(await screen.findByText(/You’re the only admin who can sign in/)).toBeInTheDocument()
    expect(screen.queryByText('Sign in page')).not.toBeInTheDocument()
  })

  it('signs out from the account menu and forgets everything fetched', async () => {
    const { client } = renderPage({ 'POST /api/auth/logout': { status: 204 } }, {}, maya, <AccountMenu pictureID={null} initials="MP" name="Maya Pluviose" waiting={0} linked email="maya@example.com" admin={false} />)

    fireEvent.click(screen.getByRole('button', { name: 'Your account' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(await screen.findByText('Sign in page')).toBeInTheDocument()
    expect(client.getQueryData(personKeys.one('maya'))).toBeUndefined()
  })

  it('says so when the login isn’t linked to anyone yet', () => {
    const { fetch } = renderPage({}, { person_id: null })

    expect(screen.getByText(/Your login isn’t linked to you in the tree yet/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'See me in the tree' })).not.toBeInTheDocument()
    // Both answer a login linked to nobody with a 403.
    expect(screen.queryByRole('heading', { name: 'Requests for your details' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Suggest a relative' })).not.toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalledWith('/api/me/contacts', expect.anything())
    expect(fetch).not.toHaveBeenCalledWith('/api/me/contact-requests', expect.anything())
  })

  it('says the profile didn’t load, not that the login isn’t linked', async () => {
    renderPage({ 'GET /api/persons/maya': { status: 503, body: { error: { code: 'busy', message: 'x' } } } }, {}, null)

    expect(await screen.findByText('Your profile didn’t load. Refresh the page to try again.')).toBeInTheDocument()
    expect(screen.queryByText(/isn’t linked/)).not.toBeInTheDocument()
  })

  it('rechecks the session when a save finds it ended', async () => {
    const { fetch } = renderPage({
      'PATCH /api/me/contacts/c3': { status: 401, body: { error: { code: 'unauthorized', message: 'x' } } },
      'GET /api/auth/me': { status: 401, body: { error: { code: 'unauthorized', message: 'x' } } },
    })

    const checks = () => fetch.mock.calls.filter(([url]) => url === '/api/auth/me').length
    const toggle = await screen.findByRole('switch', { name: 'Mobile' })
    await vi.waitFor(() => expect(checks()).toBe(1))

    fireEvent.click(toggle)

    await vi.waitFor(() => expect(checks()).toBe(2))
  })

  it('counts a failed sign-out answer as signed out, since the cookie is already gone', async () => {
    renderPage({ 'POST /api/auth/logout': { status: 500, body: { error: { code: 'internal', message: 'x' } } } }, {}, maya, <AccountMenu pictureID={null} initials="MP" name="Maya Pluviose" waiting={0} linked email="maya@example.com" admin={false} />)

    fireEvent.click(screen.getByRole('button', { name: 'Your account' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(await screen.findByText('Sign in page')).toBeInTheDocument()
  })

  it('starts the value afresh when the type changes', async () => {
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Add a contact' }))
    const form = within(screen.getByRole('form', { name: 'Add a contact' }))
    fireEvent.change(form.getByLabelText('Phone'), { target: { value: '1115550000' } })
    fireEvent.click(form.getByRole('button', { name: 'Email' }))

    expect(form.getByLabelText('Email')).toHaveValue('')
  })

  it('lets you fix your name and birthday, sending only what changed', async () => {
    const { fetch } = renderPage({
      'PATCH /api/persons/maya': { status: 200, body: { ...maya, last_name: 'Pluviose-Jean', birth_date: '1978-07-06' } },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Edit info' }))
    const form = within(screen.getByRole('form', { name: 'Your details' }))
    expect(form.queryByRole('button', { name: 'Add a photo' })).not.toBeInTheDocument()
    expect(form.getByLabelText('First Name')).toHaveValue('Maya')
    expect(form.getByLabelText('Birthday')).toHaveValue('1978-06-06')
    fireEvent.change(form.getByLabelText('Last Name'), { target: { value: 'Pluviose-Jean ' } })
    fireEvent.change(form.getByLabelText('Birthday'), { target: { value: '1978-07-06' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Born July 6, 1978')).toBeInTheDocument()
    expect(screen.getByText('Maya Pluviose-Jean')).toBeInTheDocument()
    expect(sent(fetch, 'PATCH', '/api/persons/maya')?.body).toBe(
      JSON.stringify({ last_name: 'Pluviose-Jean', birth_date: '1978-07-06', birth_date_precision: 'day' }),
    )
  })

  it('adds a middle name and a nickname, and shows the nickname under your name', async () => {
    const { fetch } = renderPage({
      'PATCH /api/persons/maya': { status: 200, body: { ...maya, middle_name: 'Rose', nickname: 'Mimi' } },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Edit info' }))
    const form = within(screen.getByRole('form', { name: 'Your details' }))
    fireEvent.change(form.getByLabelText(/Maiden or Middle Name/), { target: { value: ' Rose' } })
    fireEvent.change(form.getByLabelText(/Nickname/), { target: { value: 'Mimi' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('“Mimi”')).toBeInTheDocument()
    expect(screen.getByText('Maya Rose Pluviose')).toBeInTheDocument()
    expect(sent(fetch, 'PATCH', '/api/persons/maya')?.body).toBe(JSON.stringify({ middle_name: 'Rose', nickname: 'Mimi' }))
  })

  it('moves a maiden name on its own into the one Maiden or Middle Name box', async () => {
    const typo = { ...maya, maiden_name: 'Monestim' }
    const { fetch } = renderPage({ 'PATCH /api/persons/maya': { status: 200, body: { ...maya, middle_name: 'Monestime' } } }, {}, typo)

    fireEvent.click(screen.getByRole('button', { name: 'Edit info' }))
    const form = within(screen.getByRole('form', { name: 'Your details' }))
    expect(form.getAllByRole('textbox').map((box) => box.id)).toEqual(['mp-first', 'mp-middle', 'mp-last', 'mp-nickname', 'mp-headline'])
    expect(form.getByLabelText(/Maiden or Middle Name/)).toHaveValue('Monestim')
    fireEvent.change(form.getByLabelText(/Maiden or Middle Name/), { target: { value: 'Monestime ' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('form', { name: 'Your details' })).not.toBeInTheDocument())
    expect(sent(fetch, 'PATCH', '/api/persons/maya')?.body).toBe(JSON.stringify({ middle_name: 'Monestime', maiden_name: null }))
  })

  it('leaves a maiden name on its own alone when only other details are saved', async () => {
    const { fetch } = renderPage({ 'PATCH /api/persons/maya': { status: 200, body: maya } }, {}, { ...maya, maiden_name: 'Monestime' })

    fireEvent.click(screen.getByRole('button', { name: 'Edit info' }))
    const form = within(screen.getByRole('form', { name: 'Your details' }))
    fireEvent.change(form.getByLabelText(/Nickname/), { target: { value: 'Mimi' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('form', { name: 'Your details' })).not.toBeInTheDocument())
    expect(sent(fetch, 'PATCH', '/api/persons/maya')?.body).toBe(JSON.stringify({ nickname: 'Mimi' }))
  })

  it('keeps a lone maiden name as it is when the last name changes to it', async () => {
    const { fetch } = renderPage({ 'PATCH /api/persons/maya': { status: 200, body: maya } }, {}, { ...maya, maiden_name: 'Monestime' })

    fireEvent.click(screen.getByRole('button', { name: 'Edit info' }))
    const form = within(screen.getByRole('form', { name: 'Your details' }))
    fireEvent.change(form.getByLabelText(/Last Name/), { target: { value: 'Monestime' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('form', { name: 'Your details' })).not.toBeInTheDocument())
    expect(sent(fetch, 'PATCH', '/api/persons/maya')?.body).toBe(JSON.stringify({ last_name: 'Monestime' }))
  })

  it('clears a maiden name on its own when its box is emptied', async () => {
    const { fetch } = renderPage({ 'PATCH /api/persons/maya': { status: 200, body: maya } }, {}, { ...maya, maiden_name: 'Monestime' })

    fireEvent.click(screen.getByRole('button', { name: 'Edit info' }))
    const form = within(screen.getByRole('form', { name: 'Your details' }))
    fireEvent.change(form.getByLabelText(/Maiden or Middle Name/), { target: { value: ' ' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('form', { name: 'Your details' })).not.toBeInTheDocument())
    expect(sent(fetch, 'PATCH', '/api/persons/maya')?.body).toBe(JSON.stringify({ middle_name: null, maiden_name: null }))
  })

  it('leaves out a maiden name that’s also the last name, so a save doesn’t say it twice', async () => {
    const { fetch } = renderPage({ 'PATCH /api/persons/maya': { status: 200, body: { ...maya, nickname: 'Mimi' } } }, {}, { ...maya, maiden_name: 'Pluviose' })

    fireEvent.click(screen.getByRole('button', { name: 'Edit info' }))
    const form = within(screen.getByRole('form', { name: 'Your details' }))
    expect(form.getByLabelText(/Maiden or Middle Name/)).toHaveValue('')
    fireEvent.change(form.getByLabelText(/Nickname/), { target: { value: 'Mimi' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('form', { name: 'Your details' })).not.toBeInTheDocument())
    expect(sent(fetch, 'PATCH', '/api/persons/maya')?.body).toBe(JSON.stringify({ nickname: 'Mimi' }))
  })

  it('clears a nickname left blank', async () => {
    const mimi = { ...maya, nickname: 'Mimi' }
    const { fetch } = renderPage({ 'PATCH /api/persons/maya': { status: 200, body: maya } }, {}, mimi)

    fireEvent.click(screen.getByRole('button', { name: 'Edit info' }))
    const form = within(screen.getByRole('form', { name: 'Your details' }))
    expect(form.getByLabelText(/Nickname/)).toHaveValue('Mimi')
    fireEvent.change(form.getByLabelText(/Nickname/), { target: { value: '  ' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('form', { name: 'Your details' })).not.toBeInTheDocument())
    expect(screen.getByText('Maya Pluviose')).toBeInTheDocument()
    expect(screen.queryByText('“Mimi”')).not.toBeInTheDocument()
    expect(sent(fetch, 'PATCH', '/api/persons/maya')?.body).toBe(JSON.stringify({ nickname: null }))
  })

  it('keeps a change made elsewhere while the form was open', async () => {
    const { fetch, client } = renderPage({ 'PATCH /api/persons/maya': { status: 200, body: { ...maya, last_name: 'Jean', nickname: 'Mimi' } } })

    fireEvent.click(screen.getByRole('button', { name: 'Edit info' }))
    const form = within(screen.getByRole('form', { name: 'Your details' }))
    act(() => client.setQueryData(personKeys.one('maya'), { ...maya, nickname: 'Mimi' }))
    fireEvent.change(form.getByLabelText('Last Name'), { target: { value: 'Jean' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(sent(fetch, 'PATCH', '/api/persons/maya')?.body).toBe(JSON.stringify({ last_name: 'Jean' })))
  })

  it('opens the photo dialog from the camera, and the file chooser only from Choose a photo', () => {
    const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    renderPage()

    fireEvent.click(screen.getByRole('button', { name: 'Change your photo' }))

    expect(screen.getByRole('dialog', { name: 'Your photo' })).toBeInTheDocument()
    expect(pick).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Choose a photo' }))
    expect(pick).toHaveBeenCalledOnce()
    expect(screen.queryByRole('form', { name: 'Your details' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    pick.mockRestore()
  })

  it('needs a first name, and keeps a partial birthday unless a full one is picked', async () => {
    const yearOnly = { ...maya, birth_date: '1978', birth_date_precision: 'year' as const }
    const { fetch } = renderPage({ 'PATCH /api/persons/maya': { status: 200, body: { ...yearOnly, first_name: 'May' } } }, {}, yearOnly)

    fireEvent.click(screen.getByRole('button', { name: 'Edit info' }))
    const form = within(screen.getByRole('form', { name: 'Your details' }))
    expect(form.getByText('On file: 1978. Pick the full date to change it.')).toBeInTheDocument()
    fireEvent.change(form.getByLabelText('First Name'), { target: { value: '  ' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))
    expect(form.getByText('Enter your first name.')).toBeInTheDocument()

    fireEvent.change(form.getByLabelText('First Name'), { target: { value: 'May' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('May Pluviose')).toBeInTheDocument()
    expect(sent(fetch, 'PATCH', '/api/persons/maya')?.body).toBe(JSON.stringify({ first_name: 'May' }))
  })

  it.each([
    { name: 'emptying the date clears it', date: '', want: { birth_date: null, birth_date_precision: null } },
    { name: 'a future date is caught first', date: '2999-01-01', want: null },
  ])('birthday: $name', async ({ date, want }) => {
    const { fetch } = renderPage({
      'PATCH /api/persons/maya': { status: 200, body: { ...maya, birth_date: null, birth_date_precision: null } },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Edit info' }))
    const form = within(screen.getByRole('form', { name: 'Your details' }))
    fireEvent.change(form.getByLabelText('Birthday'), { target: { value: date } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))

    if (want) {
      expect(await screen.findByText('No birthday yet')).toBeInTheDocument()
      expect(sent(fetch, 'PATCH', '/api/persons/maya')?.body).toBe(JSON.stringify(want))
    } else {
      expect(form.getByText('Pick a date that isn’t in the future.')).toBeInTheDocument()
      expect(sent(fetch, 'PATCH', '/api/persons/maya')).toBeUndefined()
    }
  })

  it('never fills the field with a masked date, so saving can’t clear it', async () => {
    const masked = { ...maya, birth_date: '--06-06' }
    const { fetch } = renderPage({ 'PATCH /api/persons/maya': { status: 200, body: { ...masked, first_name: 'May' } } }, {}, masked)

    fireEvent.click(screen.getByRole('button', { name: 'Edit info' }))
    const form = within(screen.getByRole('form', { name: 'Your details' }))
    fireEvent.change(form.getByLabelText('First Name'), { target: { value: 'May' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))

    await screen.findByText('May Pluviose')
    expect(sent(fetch, 'PATCH', '/api/persons/maya')?.body).toBe(JSON.stringify({ first_name: 'May' }))
  })

  it('says when there’s no birthday yet', () => {
    renderPage({}, {}, { ...maya, birth_date: null, birth_date_precision: null })

    expect(screen.getByText('No birthday yet')).toBeInTheDocument()
  })

  it('asks for the current password before using up a try', () => {
    const { fetch } = renderPage({}, {}, maya, <Account />)

    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))
    fireEvent.change(screen.getByLabelText('New Password'), { target: { value: 'a long new phrase' } })
    fireEvent.click(within(screen.getByRole('form', { name: 'Change password' })).getByRole('button', { name: 'Save' }))

    expect(screen.getByText('Enter your current password.')).toBeInTheDocument()
    expect(sent(fetch, 'POST', '/api/auth/password/change')).toBeUndefined()
  })

  it.each<{ name: string; answer: Answer; alert: string }>([
    { name: 'a wrong password', answer: { status: 400, body: { error: { code: 'wrong_password', message: 'x' } } }, alert: 'That’s not your current password.' },
    { name: 'the same email', answer: { status: 400, body: { error: { code: 'same_email', message: 'x' } } }, alert: 'That’s already your email.' },
    { name: 'a taken email', answer: { status: 409, body: { error: { code: 'email_taken', message: 'x' } } }, alert: 'Another login already uses that email.' },
    { name: 'an email the server refuses', answer: { status: 400, body: { error: { code: 'invalid_email', message: 'x' } } }, alert: 'Enter an email like you@example.com.' },
  ])('says so when changing the email meets $name', async ({ answer, alert }) => {
    renderPage({ 'POST /api/auth/email/change': answer }, {}, maya, <Account />)
    fireEvent.click(screen.getByRole('button', { name: 'Change email' }))
    fireEvent.change(screen.getByLabelText('Current Password'), { target: { value: 'my password' } })
    fireEvent.change(screen.getByLabelText('New Email'), { target: { value: 'new@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send link' }))

    expect(await screen.findByText(alert)).toBeInTheDocument()
  })

  it('drops the earlier sent line when a newer link can’t be sent, as the server voided the earlier one', async () => {
    renderPage({}, {}, maya, <Account />)
    const send = async (to: string) => {
      fireEvent.click(screen.getByRole('button', { name: 'Change email' }))
      fireEvent.change(screen.getByLabelText('Current Password'), { target: { value: 'my password' } })
      fireEvent.change(screen.getByLabelText('New Email'), { target: { value: to } })
      fireEvent.click(screen.getByRole('button', { name: 'Send link' }))
    }
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(null, { status: 202 }))))
    await send('a@example.com')
    await vi.waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('We sent a link to a@example.com.'))
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ error: { code: 'mail_failed', message: 'x' } }), { status: 502 }))))

    await send('b@example.com')

    await screen.findByText(/We couldn’t send the link\. Your sign-in email is still .*\. If you asked for a link before, it no longer works\./)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('says the sign-in email is unchanged when the link can’t be sent', async () => {
    renderPage({}, {}, maya, <Account />)
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ error: { code: 'mail_failed', message: 'x' } }), { status: 502 }))))
    fireEvent.click(screen.getByRole('button', { name: 'Change email' }))
    fireEvent.change(screen.getByLabelText('Current Password'), { target: { value: 'my password' } })
    fireEvent.change(screen.getByLabelText('New Email'), { target: { value: 'new@example.com' } })

    fireEvent.click(screen.getByRole('button', { name: 'Send link' }))

    expect(await screen.findByText(/We couldn’t send the link\. Your sign-in email is still .*\. If you asked for a link before, it no longer works\. Try again/)).toBeInTheDocument()
  })

  it('moves keyboard focus into a form when it opens, and back to its Change when it closes', () => {
    renderPage({}, {}, maya, <Account />)
    fireEvent.click(screen.getByRole('button', { name: 'Change email' }))
    expect(screen.getByLabelText('Current Password')).toHaveFocus()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.getByRole('button', { name: 'Change email' })).toHaveFocus()
  })

  it('keeps the email form while its link is sending, so its answer isn’t lost', async () => {
    renderPage({}, {}, maya, <Account />)
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    fireEvent.click(screen.getByRole('button', { name: 'Change email' }))
    fireEvent.change(screen.getByLabelText('Current Password'), { target: { value: 'my password' } })
    fireEvent.change(screen.getByLabelText('New Email'), { target: { value: 'new@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send link' }))
    await screen.findByRole('button', { name: 'Sending…' })

    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))

    expect(screen.getByRole('form', { name: 'Change email' })).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Change password' })).not.toBeInTheDocument()
  })

  it('asks for the current password before sending an email change', () => {
    const { fetch } = renderPage({}, {}, maya, <Account />)
    fireEvent.click(screen.getByRole('button', { name: 'Change email' }))
    fireEvent.change(screen.getByLabelText('New Email'), { target: { value: 'new@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send link' }))

    expect(screen.getByText('Enter your current password.')).toBeInTheDocument()
    expect(sent(fetch, 'POST', '/api/auth/email/change')).toBeUndefined()
  })

  it('shows the email and password as set, and changes the email only by a link sent to it', async () => {
    const { fetch } = renderPage({ 'POST /api/auth/email/change': { status: 202 } }, {}, maya, <Account />)
    expect(screen.getByText('maya@example.com')).toBeInTheDocument()
    expect(screen.queryByRole('form')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Change email' }))
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))
    expect(screen.queryByRole('form', { name: 'Change email' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Change email' }))
    expect(screen.queryByRole('form', { name: 'Change password' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Current Password'), { target: { value: 'my password' } })
    fireEvent.change(screen.getByLabelText('New Email'), { target: { value: ' New@Example.com ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send link' }))

    await vi.waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('We sent a link to New@Example.com.'))
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))
    expect(screen.getByRole('status')).toHaveTextContent('We sent a link to New@Example.com.')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Change email' }))
    expect(screen.getByRole('status')).toHaveTextContent('We sent a link to New@Example.com.')
    expect(JSON.parse(String(sent(fetch, 'POST', '/api/auth/email/change')?.body))).toEqual({ current_password: 'my password', new_email: 'New@Example.com' })
    expect(screen.getByText('maya@example.com')).toBeInTheDocument()
  })

  it('keeps one contact’s editor open when another is opened', async () => {
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Edit Mobile' }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit Email' }))

    expect(screen.getByRole('form', { name: 'Edit Phone' })).toBeInTheDocument()
    expect(screen.getByRole('form', { name: 'Edit Email' })).toBeInTheDocument()
  })

  it('forgets your contact rows once you leave', async () => {
    const { client, router } = renderPage()
    await screen.findByRole('switch', { name: 'Mobile' })

    await act(() => router.navigate('/auth/login'))

    await vi.waitFor(() => expect(client.getQueryData(contactKeys.mine('maya'))).toBeUndefined())
  })

  it('keeps a saved switch when an older refresh answers after the save', async () => {
    const { fetch, client } = renderPage({
      'PATCH /api/me/contacts/c3': { status: 200, body: { ...contacts[2], visibility: 'on_request' } },
    })
    await screen.findByRole('switch', { name: 'Mobile' })
    const read = holdNextRead(fetch, '/api/me/contacts')
    refocus()
    await vi.waitFor(() => expect(read.isHeld()).toBe(true))

    fireEvent.click(screen.getByRole('switch', { name: 'Mobile' }))
    await vi.waitFor(() => expect(screen.getByRole('switch', { name: 'Mobile' })).toHaveTextContent('Family can ask'))
    // The refresh read the rows before the save, and only answers now.
    act(() => read.release({ person_id: 'maya', contacts }))

    await settled(client)
    expect(screen.getByRole('switch', { name: 'Mobile' })).toHaveTextContent('Family can ask')
  })

  it('shows the rows of whoever you are now when an admin relinks your login', async () => {
    const answers: Record<string, Answer> = {}
    const { client } = renderPage(answers)
    await screen.findByRole('switch', { name: 'Mobile' })
    const fritzRows = [method({ id: 'f1', kind: 'email', value: 'fritz@example.com' })]
    answers['GET /api/me/contacts'] = { status: 200, body: { person_id: 'fritz', contacts: fritzRows } }
    client.setQueryData(personKeys.one('fritz'), { ...maya, id: 'fritz', first_name: 'Fritz', bio: null })

    act(() => client.setQueryData(authKeys.me, { id: 'u', email: 'maya@example.com', role: 'member', person_id: 'fritz' }))

    await vi.waitFor(() => expect(screen.queryByRole('switch', { name: 'Mobile' })).not.toBeInTheDocument())
    expect(await screen.findByRole('switch', { name: 'Email' })).toBeInTheDocument()
    expect(contactSwitches()).toHaveLength(1)
  })

  // Each dialog in turn: both are modal, so only one is ever open.
  it.each(['Edit info', 'Add a contact'])(
    'drops what was typed for you when an admin relinks your login to someone else (%s open)',
    async (opener) => {
      const { client } = renderPage()
      fireEvent.click(await screen.findByRole('button', { name: opener }))
      if (opener === 'Edit info') {
        fireEvent.change(screen.getByLabelText(/^Headline/), { target: { value: 'Nurse in Boston.' } })
      }
      client.setQueryData(personKeys.one('fritz'), { ...maya, id: 'fritz', first_name: 'Fritz', bio: 'Built the house in Jacmel.' })

      act(() => client.setQueryData(authKeys.me, { id: 'u', email: 'maya@example.com', role: 'member', person_id: 'fritz' }))

      expect(await screen.findByText('“Built the house in Jacmel.”')).toBeInTheDocument()
      // It was filled in with Maya's name, birthday and headline.
      expect(screen.queryByRole('form', { name: 'Your details' })).not.toBeInTheDocument()
      expect(screen.queryByRole('form', { name: 'Add a contact' })).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Edit info' }))
      expect(screen.getByLabelText(/^Headline/)).toHaveValue('Built the house in Jacmel.')
    },
  )

  it('drops answers given and a suggestion begun for you when an admin relinks your login', async () => {
    const asked = { id: 'r1', kind: 'phone', status: 'pending', created_at: '2026-11-01T10:00:00Z', decided_at: null, from: { person_id: 'darline', name: 'Darline Monestime' } }
    const answers: Record<string, Answer> = {
      'GET /api/me/contact-requests': { status: 200, body: { person_id: 'maya', requests: [asked] } },
      'POST /api/me/contact-requests/r1/decline': { status: 204 },
    }
    const { client } = renderPage(answers, {}, maya, <><Requests /><SuggestRelative /></>)
    fireEvent.click(await screen.findByRole('button', { name: 'Don’t share' }))
    // From now on, no requests for whoever the login is linked to.
    delete answers['GET /api/me/contact-requests']
    fireEvent.click(screen.getByRole('button', { name: 'Yes, don’t share' }))
    await screen.findByText('Not shared. Darline won’t be told.')
    fireEvent.change(screen.getByLabelText('First Name'), { target: { value: 'Darline' } })
    client.setQueryData(personKeys.one('fritz'), { ...maya, id: 'fritz', first_name: 'Fritz' })

    act(() => client.setQueryData(authKeys.me, { id: 'u', email: 'maya@example.com', role: 'member', person_id: 'fritz' }))

    expect(await screen.findByText('No requests right now.')).toBeInTheDocument()
    expect(screen.queryByText('Not shared. Darline won’t be told.')).not.toBeInTheDocument()
    expect(screen.getByLabelText('First Name')).toHaveValue('')
    fireEvent.change(screen.getByLabelText('First Name'), { target: { value: 'Darline' } })
    fireEvent.change(screen.getByLabelText('Last Name'), { target: { value: 'Monestime' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByLabelText('of (their relative’s name)')).toHaveValue('Fritz Pluviose')
  })

  it.each([
    { list: 'contacts', queryKey: contactKeys.mine('maya') },
    { list: 'requests', queryKey: contactRequestKeys.mine('maya') },
  ])('takes no $list read for someone else as yours, and finds out who you are now', async ({ queryKey }) => {
    const signedIn = { id: 'u', email: 'maya@example.com', role: 'member', person_id: 'maya' }
    const asked = { id: 'r1', kind: 'phone', status: 'pending', created_at: '2026-11-01T10:00:00Z', decided_at: null, from: { person_id: 'darline', name: 'Darline Monestime' } }
    const answers: Record<string, Answer> = { 'GET /api/auth/me': { status: 200, body: signedIn } }
    const { client } = renderPage(answers, {}, maya, <><MyProfile /><Requests /></>)
    await screen.findByRole('switch', { name: 'Mobile' })
    await settled(client)
    // An admin relinks the login to Fritz; the server knows at once, this page not yet.
    Object.assign(answers, {
      'GET /api/me/contacts': { status: 200, body: { person_id: 'fritz', contacts: [method({ id: 'f1', kind: 'email', value: 'fritz@example.com' })] } },
      'GET /api/me/contact-requests': { status: 200, body: { person_id: 'fritz', requests: [asked] } },
      'GET /api/auth/me': { status: 200, body: { ...signedIn, person_id: 'fritz' } },
      'GET /api/persons/fritz': { status: 200, body: { ...maya, id: 'fritz', first_name: 'Fritz', bio: null } },
    })

    // No "Something went wrong" on the way: the page just reloads as him.
    const alerts: string[] = []
    const watch = new MutationObserver(() =>
      document.querySelectorAll('[role="alert"]').forEach((e) => e.textContent && alerts.push(e.textContent)),
    )
    watch.observe(document.body, { subtree: true, childList: true, characterData: true })
    act(() => void client.invalidateQueries({ queryKey }))

    // Shown as Fritz's own, once the page knows it's him.
    expect(await screen.findByText('Fritz Pluviose')).toBeInTheDocument()
    expect(await screen.findByRole('switch', { name: 'Email' })).toBeInTheDocument()
    expect(contactSwitches()).toHaveLength(1)
    expect(await screen.findByText(/asked for your phone number/)).toBeInTheDocument()
    watch.disconnect()
    expect(alerts).toEqual([])
  })

  it('moves to the unlinked note, hiding your rows, when an admin unlinks your login', async () => {
    const signedIn = { id: 'u', email: 'maya@example.com', role: 'member', person_id: 'maya' }
    const answers: Record<string, Answer> = { 'GET /api/auth/me': { status: 200, body: signedIn } }
    const { client } = renderPage(answers)
    await screen.findByRole('switch', { name: 'Mobile' })
    await settled(client)
    const forbidden = { status: 403, body: { error: { code: 'forbidden', message: 'your login isn’t linked to anyone in the tree yet' } } }
    Object.assign(answers, {
      'GET /api/me/contacts': forbidden,
      'GET /api/me/contact-requests': forbidden,
      'GET /api/auth/me': { status: 200, body: { ...signedIn, person_id: null } },
    })

    act(() => void client.invalidateQueries({ queryKey: contactKeys.mine('maya') }))

    expect(await screen.findByText(/Your login isn’t linked to you in the tree yet/)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Contact info' })).not.toBeInTheDocument()
  })

  it.each([
    {
      name: 'headline',
      saved: { ...maya, bio: 'Nurse in Boston.' },
      save: async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Edit info' }))
        const form = within(screen.getByRole('form', { name: 'Your details' }))
        fireEvent.change(form.getByLabelText(/^Headline/), { target: { value: 'Nurse in Boston.' } })
        fireEvent.click(form.getByRole('button', { name: 'Save' }))
        await screen.findByText('“Nurse in Boston.”')
      },
      shown: () => expect(screen.getByText('“Nurse in Boston.”')).toBeInTheDocument(),
    },
    {
      name: 'name',
      saved: { ...maya, last_name: 'Pluviose-Jean' },
      save: async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Edit info' }))
        const form = within(screen.getByRole('form', { name: 'Your details' }))
        fireEvent.change(form.getByLabelText('Last Name'), { target: { value: 'Pluviose-Jean' } })
        fireEvent.click(form.getByRole('button', { name: 'Save' }))
        await screen.findByText('Maya Pluviose-Jean')
      },
      shown: () => expect(screen.getByText('Maya Pluviose-Jean')).toBeInTheDocument(),
    },
  ])('keeps the saved $name when an older read of your profile answers after the save', async ({ saved, save, shown }) => {
    const answers: Record<string, Answer> = { 'PATCH /api/persons/maya': { status: 200, body: saved } }
    const { fetch, client } = renderPage(answers)
    await screen.findByRole('switch', { name: 'Mobile' })
    const read = holdNextRead(fetch, '/api/persons/maya')
    refocus()
    await vi.waitFor(() => expect(read.isHeld()).toBe(true))
    answers['GET /api/persons/maya'] = { status: 200, body: saved }

    await save()
    // The refresh read the profile before the save, and only answers now.
    act(() => read.release(maya))

    await settled(client)
    shown()
  })
})

describe('MyProfile emails', () => {
  it('shows the reminder switch on, beside its label, with no address', async () => {
    renderPage()

    const card = await screen.findByRole('region', { name: 'Emails' })
    expect(await within(card).findByRole('switch', { name: 'Reminder emails' })).toBeChecked()
    expect(within(card).getByText('On')).toBeInTheDocument()
    expect(within(card).getByText('Birthdays and upcoming events')).toBeInTheDocument()
    expect(within(card).queryByText('To maya@example.com')).not.toBeInTheDocument()
  })

  it('turns them off, and says what went wrong when it can’t', async () => {
    const answers: Record<string, Answer> = {
      'PATCH /api/me/emails': { status: 200, body: { email: 'maya@example.com', reminder_emails: false } },
    }
    const { fetch } = renderPage(answers)
    const toggle = await screen.findByRole('switch', { name: 'Reminder emails' })

    fireEvent.click(toggle)

    await waitFor(() => expect(toggle).not.toBeChecked())
    expect(sent(fetch, 'PATCH', '/api/me/emails')?.body).toBe(JSON.stringify({ reminder_emails: false }))

    answers['PATCH /api/me/emails'] = { status: 500, body: { error: { code: 'internal', message: 'internal error' } } }
    fireEvent.click(toggle)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(toggle).not.toBeChecked()
  })

  it('shows the card to a login linked to nobody', async () => {
    renderPage({}, { person_id: null }, null)

    expect(await screen.findByRole('switch', { name: 'Reminder emails' })).toBeChecked()
  })
})

describe('Dark mode in the account panel', () => {
  afterEach(() => {
    localStorage.clear()
    resetTheme()
    delete document.documentElement.dataset.theme
  })

  const openPanel = () => {
    renderPage({}, {}, maya, <AccountMenu pictureID={null} initials="MP" name="Maya Pluviose" waiting={0} linked email="maya@example.com" admin={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Your account' }))
    return screen.getByRole('switch', { name: 'Dark mode' })
  }

  it('is off until turned on, then sets the whole site dark and remembers it here', () => {
    const toggle = openPanel()
    expect(toggle).not.toBeChecked()

    fireEvent.click(toggle)

    expect(toggle).toBeChecked()
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    expect(localStorage.getItem('fh-theme')).toBe('dark')

    fireEvent.click(toggle)

    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
  })

  it('follows a change made in another tab', () => {
    const toggle = openPanel()

    localStorage.setItem('fh-theme', 'dark')
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'fh-theme', newValue: 'dark' })))

    expect(toggle).toBeChecked()
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
  })
})
