import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { SuggestCard } from './SuggestCard'

type Answer = { status: number; body?: unknown }

function renderCard(answers: Record<string, Answer> = {}) {
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    const answer = answers[`${init?.method ?? 'GET'} ${url}`]
    return answer
      ? Promise.resolve(new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status }))
      : Promise.reject(new TypeError('Failed to fetch'))
  })
  vi.stubGlobal('fetch', fetch)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SuggestCard personId="maya" yourName="Maya Pluviose" />
    </QueryClientProvider>,
  )
  return { fetch }
}

const form = () => within(screen.getByRole('form', { name: 'Suggest a relative' }))

const fill = (fields: Record<string, string>) => {
  for (const [label, value] of Object.entries(fields)) {
    fireEvent.change(form().getByLabelText(label), { target: { value } })
  }
}

const suggested = (fetch: ReturnType<typeof renderCard>['fetch']) =>
  fetch.mock.calls.find(([url, init]) => url === '/api/me/suggestions' && init?.method === 'POST')?.[1]?.body

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('SuggestCard', () => {
  it.each<{ name: string; fields: Record<string, string>; body: object; thanks: string }>([
    {
      name: 'everything filled in, related to you by default',
      fields: {
        'First name': ' Darline ',
        'Middle name (optional)': 'Rose',
        'Last name': 'Monestime',
        'Nickname (optional)': ' Dada ',
        'Their birthday (optional)': '1990-03-14',
        'Their email': 'darline@example.com',
        Relationship: 'cousin',
        'Anything else? (optional)': 'Lives in Montréal.',
      },
      body: {
        first_name: 'Darline',
        middle_name: 'Rose',
        last_name: 'Monestime',
        nickname: 'Dada',
        birth_date: '1990-03-14',
        email: 'darline@example.com',
        relationship: 'cousin',
        related_names: ['Maya Pluviose'],
        note: 'Lives in Montréal.',
        person_id: 'maya',
      },
      thanks: 'Dada',
    },
    {
      name: 'only a name and an email',
      fields: { 'First name': 'Darline', 'Last name': 'Monestime', 'Their email': 'darline@example.com', 'Related to': ' ' },
      body: {
        first_name: 'Darline',
        middle_name: '',
        last_name: 'Monestime',
        nickname: '',
        birth_date: '',
        email: 'darline@example.com',
        relationship: null,
        related_names: [],
        note: '',
        person_id: 'maya',
      },
      thanks: 'Darline',
    },
  ])('sends a suggestion with $name, then thanks you', async ({ fields, body, thanks }) => {
    const { fetch } = renderCard({ 'POST /api/me/suggestions': { status: 202, body: {} } })
    expect(
      screen.getByText('Suggest a relative and an admin will take a look. If they approve, your relative gets an invitation by email.'),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Suggest a relative' }))
    expect(form().getByLabelText('Related to')).toHaveValue('Maya Pluviose')
    fill(fields)
    fireEvent.click(form().getByRole('button', { name: 'Send suggestion' }))

    expect(
      await screen.findByText(`Thanks. An admin will take a look, and if they approve, ${thanks} gets an invitation by email.`),
    ).toBeInTheDocument()
    expect(suggested(fetch)).toBe(JSON.stringify(body))
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
  })

  it('opens a fresh form for someone else', async () => {
    renderCard({ 'POST /api/me/suggestions': { status: 202, body: {} } })
    fireEvent.click(screen.getByRole('button', { name: 'Suggest a relative' }))
    fill({ 'First name': 'Darline', 'Last name': 'Monestime', 'Their email': 'darline@example.com' })
    fireEvent.click(form().getByRole('button', { name: 'Send suggestion' }))

    fireEvent.click(await screen.findByRole('button', { name: 'Suggest someone else' }))

    expect(form().getByLabelText('First name')).toHaveValue('')
    expect(screen.queryByText(/Thanks/)).not.toBeInTheDocument()
  })

  it.each([
    {
      name: 'a blank first name is caught before sending',
      fields: { 'First name': '  ', 'Last name': 'Monestime', 'Their email': 'darline@example.com' },
      answer: undefined,
      says: 'Enter their first name.',
    },
    {
      name: 'a missing last name is caught before sending',
      fields: { 'First name': 'Darline', 'Last name': ' ', 'Their email': 'darline@example.com' },
      answer: undefined,
      says: 'Enter their last name.',
    },
    {
      name: 'the server’s refusal is shown in its own words',
      fields: { 'First name': 'Darline', 'Last name': 'Monestime', 'Their email': 'darline@' },
      answer: {
        status: 400,
        body: { error: { code: 'validation_error', message: 'invalid access request: the email must be an address like name@example.com' } },
      },
      says: 'The email must be an address like name@example.com.',
    },
    {
      name: 'a login relinked meanwhile is told to refresh',
      fields: { 'First name': 'Darline', 'Last name': 'Monestime', 'Their email': 'darline@example.com' },
      answer: { status: 409, body: { error: { code: 'conflict', message: 'your login is linked to someone else now' } } },
      says: 'Your login is now linked to someone else in the tree.',
    },
  ])('$name', async ({ fields, answer, says }) => {
    const { fetch } = renderCard(answer ? { 'POST /api/me/suggestions': answer } : {})
    fireEvent.click(screen.getByRole('button', { name: 'Suggest a relative' }))
    fill(fields)

    fireEvent.click(form().getByRole('button', { name: 'Send suggestion' }))

    expect(await form().findByRole('alert')).toHaveTextContent(says)
    expect(suggested(fetch) !== undefined).toBe(answer !== undefined)
  })

  it('catches a half-typed birthday instead of dropping it', () => {
    const { fetch } = renderCard({ 'POST /api/me/suggestions': { status: 202, body: {} } })
    fireEvent.click(screen.getByRole('button', { name: 'Suggest a relative' }))
    fill({ 'First name': 'Darline', 'Last name': 'Monestime', 'Their email': 'darline@example.com' })
    const born = form().getByLabelText('Their birthday (optional)')
    Object.defineProperty(born, 'validity', { value: { badInput: true } })
    fireEvent.input(born)

    fireEvent.click(form().getByRole('button', { name: 'Send suggestion' }))

    expect(form().getByRole('alert')).toHaveTextContent('Finish their birthday, or clear it.')
    expect(born).toHaveFocus()
    expect(suggested(fetch)).toBeUndefined()
  })

  it('cancels without sending', () => {
    const { fetch } = renderCard()
    fireEvent.click(screen.getByRole('button', { name: 'Suggest a relative' }))
    fill({ 'First name': 'Darline' })

    fireEvent.click(form().getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Suggest a relative' })).toHaveFocus()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('moves keyboard focus into the form, then to the thank-you line once sent', async () => {
    renderCard({ 'POST /api/me/suggestions': { status: 202, body: {} } })
    fireEvent.click(screen.getByRole('button', { name: 'Suggest a relative' }))
    expect(form().getByLabelText('First name')).toHaveFocus()
    fill({ 'First name': 'Darline', 'Last name': 'Monestime', 'Their email': 'darline@example.com' })

    fireEvent.click(form().getByRole('button', { name: 'Send suggestion' }))

    // Focus moves after the line renders; a slow runner can look in between.
    await waitFor(() => expect(screen.getByText(/Thanks\. An admin will take a look/)).toHaveFocus())
  })
})
