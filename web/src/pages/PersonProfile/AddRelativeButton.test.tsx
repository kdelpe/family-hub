import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { domMax, LazyMotion, MotionGlobalConfig } from 'motion/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Person } from '../../api/persons'
import type { Tree, TreePerson } from '../../api/tree'
import { AddRelativeButton } from './AddRelativeButton'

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

const nadege = full('nadege', { maiden_name: 'Monestime' })

type Answer = { status: number; body?: unknown }

function renderButton({
  answers = {},
  motion = false,
}: {
  answers?: Record<string, Answer | Answer[]>
  // Motion's features loaded and animating, as in the app; otherwise m.* elements render plainly.
  motion?: boolean
} = {}) {
  const all: Record<string, Answer | Answer[]> = {
    'GET /api/tree': { status: 200, body: tree },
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
  const router = createMemoryRouter([{ path: '/', element: <AddRelativeButton person={nadege} /> }])
  const page = (
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  if (motion) {
    MotionGlobalConfig.skipAnimations = false
  }
  render(motion ? <LazyMotion features={domMax}>{page}</LazyMotion> : page)
  return fetch
}

afterEach(() => {
  MotionGlobalConfig.skipAnimations = true
  vi.unstubAllGlobals()
})

describe('AddRelativeButton', () => {
  const pick = (name: string | RegExp) => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }))
  const type = (text: string) => fireEvent.change(within(screen.getByRole('dialog')).getByRole('searchbox', { name: 'Name' }), { target: { value: text } })
  const open = async (choice: string) => {
    fireEvent.click(await screen.findByRole('button', { name: 'Add a relative' }))
    fireEvent.click(screen.getByRole('button', { name: choice }))
  }
  const addNew = (names: Partial<Record<'First Name' | 'Maiden or Middle Name' | 'Last Name' | 'Nickname', string>>) => {
    pick(/^Add someone new/)
    const sheet = within(screen.getByRole('dialog'))
    for (const [label, value] of Object.entries(names)) {
      fireEvent.change(sheet.getByRole('textbox', { name: new RegExp(`^${label}`) }), { target: { value } })
    }
    pick('Next')
    // The details are all optional.
    pick('Next')
  }
  const paolo = { ...full('nadege'), id: 'paolo', first_name: 'Paolo', last_name: 'Pluviose' }
  const added = (person: Person, ids: string[]) => ({ status: 201, body: { person, relationships: ids.map((id) => ({ id })) } })

  it('offers four choices, opens the sheet for one, and gives focus back once it closes', async () => {
    renderButton()
    const button = await screen.findByRole('button', { name: 'Add a relative' })
    expect(button).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    const choices = within(screen.getByRole('list', { name: 'Add to Nadège’s family' })).getAllByRole('button')
    expect(choices.map((b) => b.textContent)).toEqual(['A parent', 'A partner', 'A child', 'A brother or sister'])
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('list', { name: 'Add to Nadège’s family' })).not.toBeInTheDocument()

    await open('A partner')
    expect(screen.queryByRole('list', { name: 'Add to Nadège’s family' })).not.toBeInTheDocument()
    pick('Cancel')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(button).toHaveFocus())
  })

  it('says when the tree can’t load', async () => {
    renderButton({ answers: { 'GET /api/tree': { status: 500, body: { error: { code: 'internal', message: 'x' } } } } })

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add a relative' })).not.toBeInTheDocument()
  })

  it('asks for each part of a new name, keeps it from a stray Escape, and moves on only with a first name', async () => {
    renderButton()
    await open('A child')
    type('Ti Paolo')
    pick(/^Add someone new/)

    const sheet = within(screen.getByRole('dialog'))
    expect(sheet.getByRole('heading', { name: 'What’s their name?' })).toBeInTheDocument()
    const first = sheet.getByRole('textbox', { name: 'First Name' })
    expect(first).toHaveFocus()
    expect(first).toHaveValue('')
    expect(sheet.getByRole('textbox', { name: /^Maiden or Middle Name\s*\(optional\)$/ })).toBeInTheDocument()
    expect(sheet.getByRole('textbox', { name: 'Last Name' })).toBeInTheDocument()
    expect(sheet.getByRole('textbox', { name: /^Nickname\s*\(optional\)$/ })).toBeInTheDocument()
    fireEvent.change(first, { target: { value: '   ' } })
    expect(sheet.getByRole('button', { name: 'Next' })).toBeDisabled()

    fireEvent.change(first, { target: { value: 'Jean Robert' } })
    fireEvent.keyDown(first, { key: 'Escape' })
    await new Promise((done) => setTimeout(done, 600))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(first).toHaveValue('Jean Robert')
    pick('Next')
    expect(sheet.getByRole('heading', { name: 'What else do you know about Jean Robert?' })).toBeInTheDocument()
    pick('Next')
    expect(sheet.getByRole('heading', { name: 'How is Jean Robert Nadège’s child?' })).toBeInTheDocument()
  })

  it.each([
    {
      name: 'a new child, with their other parent',
      open: 'A child',
      steps: () => {
        type('Paolo')
        addNew({ 'First Name': ' Paolo ', 'Maiden or Middle Name': 'Jean', 'Last Name': 'Pluviose', Nickname: 'Ti Paolo' })
        pick('Born to Nadège')
        pick(/^Jean-Robert Pluviose/)
      },
      sentence: 'Paolo Pluviose “Ti Paolo” will be Nadège’s child. Jean-Robert is the other parent.',
      body: {
        relation: 'child',
        person: { first_name: 'Paolo', middle_name: 'Jean', last_name: 'Pluviose', nickname: 'Ti Paolo', gender: null, birth_date: null, birth_date_precision: null, birth_place: null },
        subtype: 'biological',
        other_parent_id: 'jeanrobert',
      },
    },
    {
      name: 'a former partner already in the tree',
      open: 'A partner',
      steps: () => {
        type('sab')
        pick(/^Sabine Pluviose/)
        pick('No, partners')
        pick(/^No, it ended/)
      },
      sentence: 'Sabine Pluviose will be Nadège’s former partner.',
      body: { relation: 'partner', person_id: 'sabine', subtype: 'partner', ended: true },
    },
    {
      name: 'an adoptive mother',
      open: 'A parent',
      steps: () => {
        type('Sabine')
        pick(/^Sabine Pluviose/)
        pick('Adopted Nadège')
      },
      sentence: 'Sabine Pluviose will be Nadège’s adoptive mother.',
      body: { relation: 'parent', person_id: 'sabine', subtype: 'adoptive' },
    },
    {
      name: 'a new sister, through the one parent recorded',
      open: 'A brother or sister',
      steps: () => {
        type('Odette')
        addNew({ 'First Name': 'Odette', 'Maiden or Middle Name': '  ' })
      },
      sentence: 'Odette will be Nadège’s sibling. They’ll be linked as a child of Lucien.',
      body: { relation: 'sibling', person: { first_name: 'Odette', middle_name: null, last_name: null, nickname: null, gender: null, birth_date: null, birth_date_precision: null, birth_place: null } },
    },
  ])('adds $name', async ({ open: label, steps, sentence, body }) => {
    const fetch = renderButton({ answers: { 'POST /api/persons/nadege/relatives': added(paolo, ['n1']) } })
    await open(label)

    steps()

    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(sentence)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: /^Add / }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(fetch).toHaveBeenCalledWith('/api/persons/nadege/relatives', expect.objectContaining({ method: 'POST', body: JSON.stringify(body) }))
  })

  it('says who was added, and Undo takes off the links and the person added', async () => {
    const fetch = renderButton({
      answers: {
        'POST /api/persons/nadege/relatives': added(paolo, ['n1']),
        'DELETE /api/relationships/n1': { status: 204 },
        'DELETE /api/persons/paolo': { status: 204 },
      },
    })
    await open('A child')
    type('Paolo Pluviose')
    addNew({ 'First Name': 'Paolo', 'Last Name': 'Pluviose' })
    pick('Born to Nadège')
    pick(/^Someone else/)
    pick('Add Paolo')

    expect(await screen.findByRole('status')).toHaveTextContent('Paolo added as Nadège’s child.')
    const body = { relation: 'child', person: { first_name: 'Paolo', middle_name: null, last_name: 'Pluviose', nickname: null, gender: null, birth_date: null, birth_date_precision: null, birth_place: null }, subtype: 'biological' }
    expect(fetch).toHaveBeenCalledWith('/api/persons/nadege/relatives', expect.objectContaining({ method: 'POST', body: JSON.stringify(body) }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add a relative' })).toHaveFocus())

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))

    await waitFor(() => expect(screen.queryByText('Paolo added as Nadège’s child.')).not.toBeInTheDocument())
    const deletes = fetch.mock.calls.filter(([, init]) => init?.method === 'DELETE').map(([url]) => url)
    expect(deletes).toEqual(['/api/relationships/n1', '/api/persons/paolo'])
  })

  it('keeps the message and Undo when the tree’s refresh after an add fails', async () => {
    renderButton({
      answers: {
        'GET /api/tree': [{ status: 200, body: tree }, { status: 503 }],
        'POST /api/persons/nadege/relatives': added(full('sabine'), ['n1']),
      },
    })
    await open('A parent')
    type('Sabine')
    pick(/^Sabine Pluviose/)
    pick('Adopted Nadège')
    pick('Add Sabine')

    expect(await screen.findByRole('status')).toHaveTextContent('Sabine added as Nadège’s')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('puts the toast away on Done, keeping the add', async () => {
    const fetch = renderButton({ answers: { 'POST /api/persons/nadege/relatives': added(full('sabine'), ['n1']) } })
    await open('A parent')
    type('Sabine')
    pick(/^Sabine Pluviose/)
    pick('Adopted Nadège')
    pick('Add Sabine')

    fireEvent.click(await screen.findByRole('button', { name: 'Done' }))

    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(fetch.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toEqual([])
  })

  it('keeps someone already in the tree when undone', async () => {
    const fetch = renderButton({
      answers: { 'POST /api/persons/nadege/relatives': added(full('sabine'), ['n1']), 'DELETE /api/relationships/n1': { status: 204 } },
    })
    await open('A parent')
    type('Sabine')
    pick(/^Sabine Pluviose/)
    pick('Adopted Nadège')
    pick('Add Sabine')
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument())
    expect(fetch.mock.calls.filter(([, init]) => init?.method === 'DELETE').map(([url]) => url)).toEqual(['/api/relationships/n1'])
  })

  it('carries on from where a failed Undo stopped', async () => {
    const fetch = renderButton({
      answers: {
        'POST /api/persons/nadege/relatives': added(paolo, ['n1', 'n2']),
        'DELETE /api/relationships/n1': [{ status: 204 }, { status: 404, body: { error: { code: 'not_found', message: 'not found' } } }],
        'DELETE /api/relationships/n2': [{ status: 503, body: { error: { code: 'busy', message: 'busy' } } }, { status: 204 }],
        'DELETE /api/persons/paolo': { status: 204 },
      },
    })
    await open('A child')
    type('Paolo Pluviose')
    addNew({ 'First Name': 'Paolo', 'Last Name': 'Pluviose' })
    pick('Born to Nadège')
    pick(/^Jean-Robert Pluviose/)
    pick('Add Paolo')

    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(await screen.findByText('The family hub is busy right now. Try again in a moment.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument())
    expect(fetch.mock.calls.filter(([, init]) => init?.method === 'DELETE').map(([url]) => url)).toEqual([
      '/api/relationships/n1',
      '/api/relationships/n2',
      '/api/relationships/n1',
      '/api/relationships/n2',
      '/api/persons/paolo',
    ])
  })

  it('offers “Both” only to someone with two parents', async () => {
    const threeParents: Tree = {
      persons: [...tree.persons, slim('rose', 'Rose', 'female'), slim('marc', 'Marc', 'male')],
      relationships: [
        ...tree.relationships,
        { id: 'p2', type: 'parent_child', subtype: 'biological', parent_id: 'rose', child_id: 'nadege' },
        { id: 'p3', type: 'parent_child', subtype: 'adoptive', parent_id: 'marc', child_id: 'nadege' },
      ],
    }
    renderButton({ answers: { 'GET /api/tree': { status: 200, body: threeParents } } })
    await open('A brother or sister')
    type('Odette')
    addNew({ 'First Name': 'Odette' })

    const options = within(screen.getByRole('dialog')).getAllByRole('button', { name: /^(Both|Only)/ })
    expect(options.map((b) => b.textContent)).toEqual([
      'LMOnly Lucien Monestime',
      'RPOnly Rose Pluviose',
      'MPOnly Marc Pluviose',
    ])
  })

  it('links an existing half sibling only through the parent they lack', async () => {
    const twoParents: Tree = {
      persons: [...tree.persons, slim('rose', 'Rose', 'female'), slim('ti', 'Ti', 'female')],
      relationships: [
        ...tree.relationships,
        { id: 'p2', type: 'parent_child', subtype: 'biological', parent_id: 'rose', child_id: 'nadege' },
        { id: 'p3', type: 'parent_child', subtype: 'biological', parent_id: 'rose', child_id: 'ti' },
      ],
    }
    renderButton({ answers: { 'GET /api/tree': { status: 200, body: twoParents } } })
    await open('A brother or sister')
    type('Ti')
    pick(/^Ti Pluviose/)

    expect(within(screen.getByRole('dialog')).getByRole('button', { name: /^Only Rose Pluviose/ })).toBeDisabled()
    pick(/^Both: Lucien and Rose/)

    expect(screen.getByText('Ti Pluviose will be Nadège’s sister. They’ll be linked as a child of Lucien.')).toBeInTheDocument()
  })

  it.each([
    { name: 'a half-sister, each with a parent the other lacks', who: 'Ti', only: /^Only Rose Pluviose/, sentence: 'Ti Pluviose will be Nadège’s half-sister. They’ll be linked as a child of Rose.' },
    {
      name: 'the neutral word, when the parents recorded prove neither',
      who: 'Jean-Robert',
      only: /^Only Lucien Monestime/,
      sentence: 'Jean-Robert Pluviose will be Nadège’s sibling. They’ll be linked as a child of Lucien.',
    },
  ])('calls an existing sibling $name', async ({ who, only, sentence }) => {
    const twoParents: Tree = {
      persons: [...tree.persons, slim('rose', 'Rose', 'female'), slim('zoe', 'Zoé', 'female'), slim('ti', 'Ti', 'female')],
      relationships: [
        ...tree.relationships,
        { id: 'p2', type: 'parent_child', subtype: 'biological', parent_id: 'rose', child_id: 'nadege' },
        { id: 'p3', type: 'parent_child', subtype: 'biological', parent_id: 'zoe', child_id: 'ti' },
      ],
    }
    renderButton({ answers: { 'GET /api/tree': { status: 200, body: twoParents } } })
    await open('A brother or sister')
    type(who)
    pick(new RegExp(`^${who} Pluviose`))
    pick(only)

    expect(screen.getByText(sentence)).toBeInTheDocument()
  })

  it('leaves out an other parent the child already has', async () => {
    // Sabine is Jean-Robert's daughter; Nadège adopts her, with Jean-Robert as the other parent.
    const fetch = renderButton({ answers: { 'POST /api/persons/nadege/relatives': added(full('sabine'), ['n1']) } })
    await open('A child')
    type('Sabine')
    pick(/^Sabine Pluviose/)
    pick('Adopted by Nadège')
    pick(/^Jean-Robert Pluviose/)
    pick('Add Sabine')

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const body = { relation: 'child', person_id: 'sabine', subtype: 'adoptive' }
    expect(fetch).toHaveBeenCalledWith('/api/persons/nadege/relatives', expect.objectContaining({ body: JSON.stringify(body) }))
  })

  it('keeps Tab inside the sheet', async () => {
    renderButton()
    await open('A parent')
    const dialog = screen.getByRole('dialog')
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' })
    const search = within(dialog).getByRole('searchbox', { name: 'Name' })

    // Cancel is the first stop on this screen (Back is hidden), and the search box the last.
    search.focus()
    fireEvent.keyDown(search, { key: 'Tab' })
    expect(cancel).toHaveFocus()
    fireEvent.keyDown(cancel, { key: 'Tab', shiftKey: true })
    expect(search).toHaveFocus()
  })

  it('sends a new son’s sex, birthday and birthplace, and keeps them from a stray Escape', async () => {
    const fetch = renderButton({ answers: { 'POST /api/persons/nadege/relatives': added(paolo, ['n1']) } })
    await open('A child')
    type('Paolo')
    pick(/^Add someone new/)
    const sheet = within(screen.getByRole('dialog'))
    fireEvent.change(sheet.getByRole('textbox', { name: 'First Name' }), { target: { value: 'Paolo' } })
    pick('Next')

    pick('Female')
    pick('Female')
    expect(sheet.getByRole('button', { name: 'Female' })).toHaveAttribute('aria-pressed', 'false')
    pick('Male')
    pick('Year')
    fireEvent.change(sheet.getByRole('textbox', { name: 'Year' }), { target: { value: '1998' } })
    const place = sheet.getByRole('textbox', { name: 'Birthplace' })
    fireEvent.change(place, { target: { value: ' Riverside ' } })
    fireEvent.keyDown(place, { key: 'Escape' })
    await new Promise((done) => setTimeout(done, 600))
    pick('Next')
    pick('Born to Nadège')
    pick(/^Someone else/)

    expect(sheet.getByText('Paolo will be Nadège’s son.')).toBeInTheDocument()
    pick('Add Paolo')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(fetch).toHaveBeenCalledWith(
      '/api/persons/nadege/relatives',
      expect.objectContaining({
        body: JSON.stringify({
          relation: 'child',
          person: {
            first_name: 'Paolo',
            middle_name: null,
            last_name: null,
            nickname: null,
            gender: 'male',
            birth_date: '1998',
            birth_date_precision: 'year',
            birth_place: 'Riverside',
          },
          subtype: 'biological',
        }),
      }),
    )
  })

  const toDetails = async () => {
    renderButton()
    await open('A child')
    type('Paolo')
    pick(/^Add someone new/)
    const sheet = within(screen.getByRole('dialog'))
    fireEvent.change(sheet.getByRole('textbox', { name: 'First Name' }), { target: { value: 'Paolo' } })
    pick('Next')
    return sheet
  }

  it('marks a birthday in the future on the field itself, and holds Next', async () => {
    const sheet = await toDetails()
    pick('Year')
    const year = sheet.getByRole('textbox', { name: 'Year' })
    fireEvent.change(year, { target: { value: '2999' } })

    expect(year).toHaveAttribute('aria-invalid', 'true')
    expect(year).toHaveAccessibleDescription('Pick a date that isn’t in the future.')
    expect(sheet.getByRole('button', { name: 'Next' })).toBeDisabled()
  })

  it('says when the birthplace is past 200 characters, and holds Next', async () => {
    const sheet = await toDetails()
    fireEvent.change(sheet.getByRole('textbox', { name: 'Birthplace' }), { target: { value: ` ${'é'.repeat(201)} ` } })

    expect(sheet.getByRole('alert')).toHaveTextContent('Keep the birthplace to 200 characters.')
    expect(sheet.getByRole('button', { name: 'Next' })).toBeDisabled()
  })

  it('never brings back an exact birthday or its year once they’ve changed', async () => {
    const sheet = await toDetails()
    fireEvent.change(sheet.getByLabelText('Date'), { target: { value: '1998-04-12' } })
    pick('Year')
    fireEvent.change(sheet.getByRole('textbox', { name: 'Year' }), { target: { value: '1997' } })

    pick('Exact day')
    expect(sheet.getByLabelText('Date')).toHaveValue('')
    pick('Year')
    expect(sheet.getByRole('textbox', { name: 'Year' })).toHaveValue('1997')

    pick('Exact day')
    fireEvent.change(sheet.getByLabelText('Date'), { target: { value: '1996-01-02' } })
    fireEvent.change(sheet.getByLabelText('Date'), { target: { value: '' } })
    pick('Year')
    expect(sheet.getByRole('textbox', { name: 'Year' })).toHaveValue('')
  })

  it('keeps an exact birthday when only how exact it is changes', async () => {
    const sheet = await toDetails()
    fireEvent.change(sheet.getByLabelText('Date'), { target: { value: '1998-04-12' } })

    pick('Year')
    pick('Exact day')

    expect(sheet.getByLabelText('Date')).toHaveValue('1998-04-12')
    expect(sheet.getByRole('button', { name: 'Next' })).toBeEnabled()
  })

  it('lets an emptied year take a carried-over month with it', async () => {
    const sheet = await toDetails()
    fireEvent.change(sheet.getByLabelText('Date'), { target: { value: '1998-04-12' } })
    pick('Year')
    fireEvent.change(sheet.getByRole('textbox', { name: 'Year' }), { target: { value: '' } })

    pick('Exact day')

    expect(sheet.getByLabelText('Date')).toHaveValue('')
    expect(sheet.getByRole('button', { name: 'Next' })).toBeEnabled()
  })

  it('keeps a month picked without a year through a trip to Exact day', async () => {
    const sheet = await toDetails()
    pick('Month')
    fireEvent.change(sheet.getByRole('combobox', { name: 'Month' }), { target: { value: '04' } })

    pick('Exact day')
    expect(sheet.getByRole('button', { name: 'Next' })).toBeDisabled()
    pick('Month')

    expect(sheet.getByRole('combobox', { name: 'Month' })).toHaveValue('04')
  })

  it('lets Next go after Back from an exact day waiting to be picked', async () => {
    const sheet = await toDetails()
    pick('Year')
    fireEvent.change(sheet.getByRole('textbox', { name: 'Year' }), { target: { value: '1998' } })
    pick('Exact day')
    expect(sheet.getByRole('button', { name: 'Next' })).toBeDisabled()

    pick('← Back')
    pick('Next')

    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Next' })).toBeEnabled()
  })

  it('lets 200 characters of birthplace through, counted by character', async () => {
    const sheet = await toDetails()
    fireEvent.change(sheet.getByRole('textbox', { name: 'Birthplace' }), { target: { value: '🌴'.repeat(200) } })

    expect(sheet.queryByRole('alert')).toBeNull()
    expect(sheet.getByRole('button', { name: 'Next' })).toBeEnabled()
  })

  it('keeps an exact birthday’s year when it’s made less exact', async () => {
    const sheet = await toDetails()
    fireEvent.change(sheet.getByLabelText('Date'), { target: { value: '1998-04-12' } })

    pick('Year')

    expect(sheet.getByRole('textbox', { name: 'Year' })).toHaveValue('1998')
  })

  it('lets Next go again after Back drops a half-typed birthday', async () => {
    const sheet = await toDetails()
    const date = sheet.getByLabelText('Date')
    Object.defineProperty(date, 'validity', { value: { badInput: true } })
    fireEvent.input(date, { target: { value: '' } })
    expect(sheet.getByRole('button', { name: 'Next' })).toBeDisabled()

    pick('← Back')
    pick('Next')

    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Next' })).toBeEnabled()
  })

  it('keeps someone new from a stray Escape on the steps after their details', async () => {
    await toDetails()
    pick('Next')
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'How is Paolo Nadège’s child?' })).toBeInTheDocument()

    fireEvent.keyDown(within(dialog).getByRole('heading', { name: 'How is Paolo Nadège’s child?' }), { key: 'Escape' })
    await new Promise((done) => setTimeout(done, 600))

    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('closes at once with motion paused or reduced', async () => {
    renderButton({ motion: true })
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} }))
    await open('A parent')

    pick('Cancel')

    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('holds the details back until the birthday is a real date', async () => {
    renderButton()
    await open('A child')
    type('Paolo')
    pick(/^Add someone new/)
    const sheet = within(screen.getByRole('dialog'))
    fireEvent.change(sheet.getByRole('textbox', { name: 'First Name' }), { target: { value: 'Paolo' } })
    pick('Next')

    pick('Year')
    fireEvent.change(sheet.getByRole('textbox', { name: 'Year' }), { target: { value: '98' } })

    expect(sheet.getByRole('button', { name: 'Next' })).toBeDisabled()
  })

  it('fades away on Cancel with Motion running, giving focus back to Add a relative', async () => {
    renderButton({ motion: true })
    await open('A parent')

    pick('Cancel')

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 3000 })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add a relative' })).toHaveFocus())
  })

  it('clears a filled search box on Escape before closing', async () => {
    renderButton()
    await open('A parent')
    type('Sab')
    const search = within(screen.getByRole('dialog')).getByRole('searchbox', { name: 'Name' })

    fireEvent.keyDown(search, { key: 'Escape' })
    expect(search).toHaveValue('')
    fireEvent.keyDown(search, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('says why the server refused, and stays open to go back', async () => {
    renderButton({
      answers: {
        'POST /api/persons/nadege/relatives': {
          status: 409,
          body: { error: { code: 'conflict', message: 'relationship conflict: the child already has two biological parents' } },
        },
      },
    })
    await open('A parent')
    type('Sabine')
    pick(/^Sabine Pluviose/)
    pick('Birth mother')
    pick('Add Sabine')

    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('The child already has two biological parents.')
    pick('← Back')
    expect(screen.getByRole('heading', { name: 'How is Sabine Nadège’s parent?' })).toHaveFocus()
  })

  it('can’t pick someone already related that way', async () => {
    renderButton()
    await open('A child')

    type('Maya')

    expect(within(screen.getByRole('dialog')).getByRole('button', { name: /^Maya Pluviose/ })).toBeDisabled()
    expect(screen.getByText('Already Nadège’s child')).toBeInTheDocument()
  })

  it('asks for a parent before a sibling, and Cancel or Escape closes', async () => {
    const noParents: Tree = { ...tree, relationships: tree.relationships.filter((r) => r.id !== 'r1') }
    renderButton({ answers: { 'GET /api/tree': { status: 200, body: noParents } } })
    await open('A brother or sister')

    expect(screen.getByRole('heading', { name: 'Who are Nadège’s parents?' })).toBeInTheDocument()
    pick(/^Add a parent for Nadège/)
    expect(screen.getByRole('heading', { name: 'Who is Nadège’s parent?' })).toBeInTheDocument()

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await open('A parent')
    pick('Cancel')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add a relative' })).toHaveFocus())
  })
})
