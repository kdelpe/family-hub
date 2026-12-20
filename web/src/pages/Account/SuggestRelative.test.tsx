import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { Link, MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { authKeys } from '../../api/auth'
import { personKeys } from '../../api/persons'
import { SuggestRelative } from './SuggestRelative'

type Answer = { status: number; body?: unknown }

const maya = { id: 'maya', first_name: 'Maya', middle_name: null, maiden_name: null, last_name: 'Pluviose', nickname: null }

function renderPage(answers: Record<string, Answer> = {}, profile: typeof maya | null = maya, at = '/suggest') {
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    const answer = answers[`${init?.method ?? 'GET'} ${url}`]
    return answer
      ? Promise.resolve(new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status }))
      : Promise.reject(new TypeError('Failed to fetch'))
  })
  vi.stubGlobal('fetch', fetch)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(authKeys.me, { id: 'u', email: 'maya@example.com', role: 'member', person_id: 'maya' })
  if (profile) {
    client.setQueryData(personKeys.one('maya'), profile)
  }
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}>
        <Link to="/suggest">Plain suggest</Link>
        <SuggestRelative />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { fetch }
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
const body = (fetch: ReturnType<typeof renderPage>['fetch']) =>
  JSON.parse(String(fetch.mock.calls.find(([url]) => url === '/api/me/suggestions')?.[1]?.body))

afterEach(() => vi.unstubAllGlobals())

describe('SuggestRelative', () => {
  it('starts afresh, “of” you, when opened again without a profile', async () => {
    renderPage({ 'GET /api/persons/fritz': { status: 200, body: { ...maya, id: 'fritz', first_name: 'Fritz' } } }, maya, '/suggest?of=fritz')
    await screen.findByLabelText('First Name')
    type('First Name', 'Darline')

    fireEvent.click(screen.getByRole('link', { name: 'Plain suggest' }))

    expect(await screen.findByLabelText('First Name')).toHaveValue('')
    type('First Name', 'Darline')
    type('Last Name', 'Monestime')
    next()
    next()
    expect(screen.getByLabelText('of (their relative’s name)')).toHaveValue('Maya Pluviose')
  })

  it.each([
    { name: 'their name, from their profile', answer: { status: 200, body: { ...maya, id: 'fritz', first_name: 'Fritz' } }, want: 'Fritz Pluviose' },
    { name: 'yours, when they didn’t load', answer: { status: 503 }, want: 'Maya Pluviose' },
  ])('starts “of” with $name', async ({ answer, want }) => {
    renderPage({ 'GET /api/persons/fritz': answer }, maya, '/suggest?of=fritz')

    await screen.findByLabelText('First Name')
    type('First Name', 'Darline')
    type('Last Name', 'Monestime')
    next()
    next()

    expect(screen.getByLabelText('of (their relative’s name)')).toHaveValue(want)
  })

  it('opens straight on the form, one question per screen, and sends what was given', async () => {
    const { fetch } = renderPage({ 'POST /api/me/suggestions': { status: 202 } })
    expect(screen.getByLabelText('First Name')).toHaveFocus()

    type('First Name', ' Darline ')
    type('Last Name', 'Monestime')
    type('Nickname (optional)', 'Dada')
    next()
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '3' } })
    type('Day', '14')
    type('Year', '1990')
    next()
    fireEvent.change(screen.getByLabelText('They’re the'), { target: { value: 'cousin' } })
    expect(screen.getByLabelText('of (their relative’s name)')).toHaveValue('Maya Pluviose')
    next()
    type('Their Email', 'darline@example.com')
    next()
    next()
    const review = within(screen.getByRole('region', { name: 'Check your suggestion' }))
    expect(review.getByText('Darline Monestime, “Dada”')).toBeInTheDocument()
    expect(review.getByText('Cousin of Maya Pluviose')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Send suggestion' }))

    expect(await screen.findByText(/if they approve, Dada gets an invitation by email/)).toBeInTheDocument()
    expect(body(fetch)).toEqual({
      first_name: 'Darline',
      middle_name: '',
      last_name: 'Monestime',
      nickname: 'Dada',
      birth_date: '1990-03-14',
      email: 'darline@example.com',
      relationship: 'cousin',
      related_names: ['Maya Pluviose'],
      note: '',
      person_id: 'maya',
    })

    fireEvent.click(screen.getByRole('button', { name: 'Suggest someone else' }))
    expect(screen.getByLabelText('First Name')).toHaveValue('')
  })

  it.each([
    { name: 'a missing last name', step: () => type('First Name', 'Darline'), alert: 'Add their last name.' },
    {
      name: 'a half-typed birthday',
      step: () => {
        type('First Name', 'Darline')
        type('Last Name', 'Monestime')
        next()
        type('Day', '14')
      },
      alert: 'Add the month, day and year, or leave all three empty.',
    },
  ])('stops on $name', ({ step, alert }) => {
    renderPage()
    step()
    next()
    expect(screen.getByRole('alert')).toHaveTextContent(alert)
  })

  it('skips the optional steps when left empty', async () => {
    const { fetch } = renderPage()
    type('First Name', 'Darline')
    type('Last Name', 'Monestime')
    next()
    next()
    next()
    type('Their Email', 'darline@example.com')
    next()
    next()
    fireEvent.click(screen.getByRole('button', { name: 'Send suggestion' }))
    await vi.waitFor(() => expect(body(fetch)).toMatchObject({ birth_date: '', relationship: null }))
  })

  it('says so when your profile didn’t load, instead of sending you home', async () => {
    renderPage({ 'GET /api/persons/maya': { status: 503 } }, null)

    expect(await screen.findByRole('alert')).toHaveTextContent('Your profile didn’t load. Refresh the page to try again.')
  })
})
