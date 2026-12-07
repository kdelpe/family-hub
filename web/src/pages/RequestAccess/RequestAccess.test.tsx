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
  type('First name', ' Nadège ')
  type('Last name', 'Pluviose')
  type('Month', '3')
  type('Day', '14')
  type('Year', '1990')
  proceed()
}

function throughToReview() {
  aboutYou()
  proceed()
  type('Email', 'nadege@example.com')
  proceed()
}

const sentBody = (fetch: ReturnType<typeof vi.fn>) => JSON.parse((fetch.mock.calls[0]![1] as RequestInit).body as string) as Record<string, unknown>

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('RequestAccess', () => {
  it('asks one screen at a time and sends everything, thanking them by nickname', async () => {
    const fetch = renderPage()
    type('First name', ' Nadège ')
    type('Last name', 'Pluviose')
    click('+ Add a middle name or nickname')
    expect(screen.getByLabelText('Middle name (optional)')).toHaveFocus()
    type('Middle name (optional)', 'Rose')
    type('Nickname (optional)', 'Dede')
    type('Month', '3')
    type('Day', '14')
    type('Year', '1990')
    proceed()

    expect(screen.getByRole('heading', { name: 'Who are you related to?' })).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', 'Step 2 of 4')
    click('son')
    type('of', ' Jean-Robert Pluviose ')
    proceed()

    type('Email', 'nadege@example.com')
    type('Anything else the admins should know? (optional)', 'Cousin Maya told me.')
    proceed()

    expect(screen.getByRole('heading', { name: 'Does this look right?' })).toBeInTheDocument()
    expect(screen.getByText('Nadège Rose Pluviose “Dede”')).toBeInTheDocument()
    expect(screen.getByText('March 14, 1990')).toBeInTheDocument()
    expect(screen.getByText('Son of Jean-Robert Pluviose')).toBeInTheDocument()
    click('Send my request')

    expect(await screen.findByRole('heading', { name: 'Thank you, Dede' })).toHaveFocus()
    expect(fetch).toHaveBeenCalledWith('/api/access-requests', expect.objectContaining({ method: 'POST' }))
    expect(sentBody(fetch)).toEqual({
      first_name: 'Nadège',
      middle_name: 'Rose',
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
    click('wife, husband or partner')
    proceed()
    type('Email', 'nadege@example.com')
    proceed()
    expect(screen.getByText('Wife, husband or partner')).toBeInTheDocument()

    click('Send my request')

    await screen.findByRole('heading', { name: 'Thank you, Nadège' })
    expect(sentBody(fetch)).toMatchObject({ side: 'married_in', relationship: 'wife, husband or partner', related_names: [] })
  })

  it.each([
    { name: 'no first name', first: '  ', day: '14', year: '1990', alert: 'Add your first name.', focus: 'First name' },
    { name: 'no birthday', first: 'Nadège', day: '', year: '', alert: 'Add the month, day and year of your birthday.', focus: 'Day' },
    { name: 'a day that month never has', first: 'Nadège', day: '31', year: '1990', alert: 'That date doesn’t exist.', focus: 'Day' },
    { name: 'no year', first: 'Nadège', day: '14', year: '', alert: 'Add the month, day and year of your birthday.', focus: 'Year' },
    { name: 'a year that isn’t a number', first: 'Nadège', day: '14', year: 'abcd', alert: 'Enter the year with four digits, 1900 or later.', focus: 'Year' },
    { name: 'a year before 1900', first: 'Nadège', day: '14', year: '1899', alert: 'Enter the year with four digits, 1900 or later.', focus: 'Year' },
    { name: 'a birthday years ahead', first: 'Nadège', day: '14', year: '2999', alert: 'Pick a date that isn’t in the future.', focus: 'Year' },
  ])('stays on About you with $name', ({ first, day, year, alert, focus }) => {
    renderPage()
    type('First name', first)
    type('Last name', 'Pluviose')
    type('Month', first.trim() ? '2' : '3')
    type('Day', day)
    type('Year', year)

    proceed()

    expect(screen.getByRole('alert')).toHaveTextContent(alert)
    expect(screen.getByLabelText(focus)).toHaveFocus()
    expect(screen.getByRole('heading', { name: 'About you' })).toBeInTheDocument()
  })

  it('wants an email that looks like one', () => {
    renderPage()
    aboutYou()
    proceed()
    type('Email', 'nadege')

    proceed()

    expect(screen.getByRole('alert')).toHaveTextContent('Enter an email like you@example.com.')
  })

  it('keeps answers going back, and returns to the review after an edit', () => {
    renderPage()
    throughToReview()

    fireEvent.click(screen.getByRole('button', { name: 'Edit name' }))
    expect(screen.getByLabelText('First name')).toHaveValue(' Nadège ')
    type('First name', 'Nadia')
    proceed()

    expect(screen.getByRole('heading', { name: 'Does this look right?' })).toBeInTheDocument()
    expect(screen.getByText('Nadia Pluviose')).toBeInTheDocument()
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
    expect(screen.getByRole('heading', { name: 'Does this look right?' })).toBeInTheDocument()
  })
})
