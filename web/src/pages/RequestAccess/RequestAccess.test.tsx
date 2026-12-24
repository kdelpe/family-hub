import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '../../api/queryClient'
import { RequestAccess } from './RequestAccess'

function renderPage(answer: () => Promise<Response> = () => Promise.resolve(new Response(null, { status: 202 }))) {
  const fetch = vi.fn(answer)
  vi.stubGlobal('fetch', fetch)
  const router = createMemoryRouter([{ path: '/auth/request-access', element: <RequestAccess /> }], {
    initialEntries: ['/auth/request-access'],
  })
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return fetch
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const proceed = () => click('Continue')

function aboutYou() {
  type('First Name', ' Nadège ')
  type('Last Name', 'Pluviose')
  proceed()
  type('Month', '3')
  type('Day', '14')
  type('Year', '1990')
  proceed()
}

function throughToReview() {
  aboutYou()
  type('I’m the', 'daughter')
  proceed()
  type('Email', 'nadege@example.com')
  proceed()
  proceed()
}

const toBirthday = () => {
  type('First Name', 'Nadège')
  type('Last Name', 'Pluviose')
  proceed()
}

const sentBody = (fetch: ReturnType<typeof vi.fn>) => JSON.parse((fetch.mock.calls[0]![1] as RequestInit).body as string) as Record<string, unknown>

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('RequestAccess', () => {
  it('asks one screen at a time and sends everything, thanking them by nickname', async () => {
    const fetch = renderPage()
    expect(screen.getByText('Step 1 of 6')).toBeInTheDocument()
    expect(screen.getByLabelText('First Name')).toHaveAttribute('placeholder', 'Maya')
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument()
    type('First Name', ' Nadège ')
    type('Maiden or Middle Name (optional)', 'Monestime')
    type('Last Name', 'Pluviose')
    type('Nickname (optional)', 'Dede')
    proceed()

    expect(screen.getByRole('heading', { name: 'When’s your birthday?' })).toBeInTheDocument()
    expect(screen.getByLabelText('Month')).toHaveFocus()
    expect(screen.getByText('Only the day and month will be visible to others.')).toBeInTheDocument()
    type('Month', '3')
    type('Day', '14')
    type('Year', '1990')
    proceed()

    expect(screen.getByRole('heading', { name: 'Who are you related to?' })).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', 'Step 3 of 6')
    type('I’m the', 'son')
    type('of (their name or nickname)', ' Jean-Robert Pluviose ')
    proceed()

    type('Email', 'nadege@example.com')
    proceed()

    expect(screen.getByRole('heading', { name: 'Anything else? (optional)' })).toBeInTheDocument()
    type('Note for the Admins', 'Cousin Maya told me.')
    proceed()

    expect(screen.getByRole('heading', { name: 'Check your request' })).toBeInTheDocument()
    expect(screen.getByText('Step 6 of 6')).toBeInTheDocument()
    expect(document.activeElement).toHaveAccessibleName('Check your request')
    expect(screen.getByText('Nadège Monestime Pluviose, “Dede”')).toBeInTheDocument()
    expect(screen.getByText('March 14, 1990')).toBeInTheDocument()
    expect(screen.getByText('Son of Jean-Robert Pluviose')).toBeInTheDocument()
    expect(screen.queryByText('Cousin Maya told me.')).not.toBeInTheDocument()
    click('Send my request')

    expect(await screen.findByRole('heading', { name: 'Thank you, Dede' })).toHaveFocus()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Once your request is approved, you’ll get an invitation at nadege@example.com. Open it to choose a password, and you’re in.',
    )
    expect(screen.getByRole('status')).not.toHaveTextContent('admins')
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/auth/login')
    expect(fetch).toHaveBeenCalledWith('/api/access-requests', expect.objectContaining({ method: 'POST' }))
    expect(sentBody(fetch)).toEqual({
      first_name: 'Nadège',
      maiden_name: 'Monestime',
      last_name: 'Pluviose',
      nickname: 'Dede',
      birth_date: '1990-03-14',
      email: 'nadege@example.com',
      side: 'first',
      relationship: 'son',
      related_names: ['Jean-Robert Pluviose'],
      note: 'Cousin Maya told me.',
      website: '',
    })
  })

  it('counts a wife, husband or partner as married in, and sends no name when none is given', async () => {
    const fetch = renderPage()
    aboutYou()
    type('I’m the', 'wife, husband or partner')
    proceed()
    type('Email', 'nadege@example.com')
    proceed()
    proceed()
    expect(screen.getByText('Wife, husband or partner')).toBeInTheDocument()

    click('Send my request')

    await screen.findByRole('heading', { name: 'Thank you, Nadège' })
    expect(sentBody(fetch)).toMatchObject({ side: 'married_in', relationship: 'wife, husband or partner', related_names: [] })
  })

  it.each([
    { name: 'no first name', first: '  ', last: 'Pluviose', alert: 'Add your first name.', focus: 'First Name' },
    { name: 'no last name', first: 'Nadège', last: ' ', alert: 'Add your last name.', focus: 'Last Name' },
  ])('stays on Tell us about yourself with $name', ({ first, last, alert, focus }) => {
    renderPage()
    type('First Name', first)
    type('Last Name', last)

    proceed()

    expect(screen.getByRole('alert')).toHaveTextContent(alert)
    expect(screen.getByLabelText(focus)).toHaveFocus()
    expect(screen.getByLabelText(focus)).toHaveAccessibleDescription(alert)
    expect(screen.getByRole('heading', { name: 'Tell us about yourself' })).toBeInTheDocument()
  })

  it.each([
    { name: 'no birthday', month: '', day: '', year: '', alert: 'Add the month, day and year of your birthday.', focus: 'Month' },
    { name: 'a day that month never has', month: '2', day: '31', year: '1990', alert: 'That date doesn’t exist.', focus: 'Day' },
    { name: 'no year', month: '2', day: '14', year: '', alert: 'Add the month, day and year of your birthday.', focus: 'Year' },
    { name: 'a year that isn’t a number', month: '2', day: '14', year: 'abcd', alert: 'Enter the year with four digits, 1900 or later.', focus: 'Year' },
    { name: 'a year before 1900', month: '2', day: '14', year: '1899', alert: 'Enter the year with four digits, 1900 or later.', focus: 'Year' },
    { name: 'a birthday years ahead', month: '2', day: '14', year: '2999', alert: 'Pick a date that isn’t in the future.', focus: 'Year' },
  ])('stays on the birthday with $name', ({ month, day, year, alert, focus }) => {
    renderPage()
    toBirthday()
    type('Month', month)
    type('Day', day)
    type('Year', year)

    proceed()

    expect(screen.getByRole('alert')).toHaveTextContent(alert)
    expect(screen.getByLabelText(focus)).toHaveFocus()
    expect(screen.getByLabelText(focus)).toBeInvalid()
    expect(screen.getByLabelText(focus)).toHaveAccessibleDescription(expect.stringContaining(`Only the day and month will be visible to others. ${alert}`))
    expect(screen.getByRole('heading', { name: 'When’s your birthday?' })).toBeInTheDocument()
  })

  it('says a maiden name once when it’s also the last name, as the server does', () => {
    renderPage()
    type('Maiden or Middle Name (optional)', 'pluviosé-')
    throughToReview()

    expect(screen.getByText('Nadège Pluviose')).toBeInTheDocument()
  })

  it('checks every step again before sending, after an Edit and Back', () => {
    const fetch = renderPage()
    throughToReview()
    fireEvent.click(screen.getByRole('button', { name: 'Edit birthday' }))
    type('Year', '')
    click('Back')
    proceed()
    expect(screen.getByRole('heading', { name: 'Check your request' })).toBeInTheDocument()

    click('Send my request')

    expect(screen.getByRole('alert')).toHaveTextContent('Add the month, day and year of your birthday.')
    expect(screen.getByLabelText('Year')).toHaveFocus()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('asks how they’re related before going on', () => {
    renderPage()
    aboutYou()
    expect(screen.getByLabelText('I’m the')).toHaveValue('')

    proceed()

    expect(screen.getByRole('alert')).toHaveTextContent('Choose how you’re related.')
    expect(screen.getByLabelText('I’m the')).toHaveFocus()
    expect(screen.getByLabelText('I’m the')).toBeInvalid()
  })

  it('wants an email that looks like one', () => {
    renderPage()
    aboutYou()
    type('I’m the', 'cousin')
    proceed()
    type('Email', 'nadege')

    proceed()

    expect(screen.getByRole('alert')).toHaveTextContent('Enter an email like you@example.com.')
  })

  it('keeps answers going back, and returns to the review after an edit', () => {
    renderPage()
    throughToReview()

    fireEvent.click(screen.getByRole('button', { name: 'Edit name' }))
    expect(screen.getByLabelText('First Name')).toHaveValue(' Nadège ')
    type('First Name', 'Nadia')
    proceed()

    expect(screen.getByRole('heading', { name: 'Check your request' })).toBeInTheDocument()
    expect(screen.getByText('Nadia Pluviose')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Edit birthday' }))
    expect(screen.getByLabelText('Year')).toHaveValue('1990')
    click('Back')
    type('Last Name', 'Pluviose-Monestime')
    proceed()
    expect(screen.getByText('Nadia Pluviose-Monestime')).toBeInTheDocument()
    click('Back')
    expect(screen.getByLabelText('Note for the Admins')).toHaveValue('')
    click('Back')
    expect(screen.getByLabelText('Email')).toHaveValue('nadege@example.com')
  })

  it('sends what a bot puts in the hidden website field, so the server can drop it', async () => {
    const fetch = renderPage()
    const trap = document.getElementById('ra-website')!
    expect(trap.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(trap).toHaveAttribute('tabindex', '-1')
    fireEvent.change(trap, { target: { value: 'https://spam.example.com' } })
    throughToReview()

    click('Send my request')

    await screen.findByRole('heading', { name: 'Thank you, Nadège' })
    expect(sentBody(fetch)).toMatchObject({ website: 'https://spam.example.com' })
  })

  it('shows the server’s reason and clears it on the next move', async () => {
    renderPage(() =>
      Promise.resolve(Response.json({ error: { code: 'validation_error', message: 'invalid access request: a birthday is required' } }, { status: 400 })),
    )
    throughToReview()

    click('Send my request')

    expect(await screen.findByRole('alert')).toHaveTextContent('A birthday is required.')
    click('Back')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('sends once and holds the screen while sending', async () => {
    const fetch = renderPage(() => new Promise<Response>(() => {}))
    throughToReview()

    click('Send my request')
    fireEvent.click(await screen.findByRole('button', { name: 'Sending…' }))
    click('Back')
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(fetch).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('heading', { name: 'Check your request' })).toBeInTheDocument()
  })
})
