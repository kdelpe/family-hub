import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { authKeys } from '../../api/auth'
import { type Home, homeKeys } from '../../api/home'
import { personKeys } from '../../api/persons'
import { type Story, storyKeys } from '../../api/stories'
import { treeKeys } from '../../api/tree'
import { useMotionPaused } from '../../lib/motion'
import { fadeOut, HomeHearth } from './HomeHearth'

const fridayEvening = new Date('2026-11-20T18:30')

const counts = { people: 26, generations: 6, new_this_month: 1 }

const nothing = { birthdays: [], newcomers: [] }

const person = (id: string, first_name: string, last_name = 'Pluviose') => ({ id, first_name, last_name, side: 'first', gender: 'female', is_deceased: false })

// Maya (p1) with her mother Nadège and her cousin Naomie.
const tree = {
  persons: [person('p1', 'Maya'), person('nadege', 'Nadège'), person('gma', 'Rose'), person('aunt', 'Naïka'), person('naomie', 'Naomie', 'Désir'), person('far', 'Distant', 'Stranger')],
  relationships: [
    { id: 'r1', type: 'parent_child', subtype: 'biological', parent_id: 'nadege', child_id: 'p1' },
    { id: 'r2', type: 'parent_child', subtype: 'biological', parent_id: 'gma', child_id: 'nadege' },
    { id: 'r3', type: 'parent_child', subtype: 'biological', parent_id: 'gma', child_id: 'aunt' },
    { id: 'r4', type: 'parent_child', subtype: 'biological', parent_id: 'aunt', child_id: 'naomie' },
  ],
}

function renderHome(personId: string | null, home: Omit<Home, 'counts'> & Partial<Home> = nothing, stories: Story[] = [], role = 'admin') {
  const client = new QueryClient()
  client.setQueryData(authKeys.me, { id: 'u1', email: 'maya.pluviose@example.com', role, person_id: personId })
  client.setQueryData(personKeys.one('p1'), { id: 'p1', first_name: 'Maya', last_name: 'Pluviose' })
  client.setQueryData(homeKeys.all, { counts, ...home })
  client.setQueryData(treeKeys.all, tree)
  client.setQueryData(storyKeys.published, stories)
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={createMemoryRouter([{ path: '/', element: <HomeHearth now={fridayEvening} /> }])} />
    </QueryClientProvider>,
  )
}

const story = (featured: boolean): Story => ({
  id: 'brooklyn',
  title: 'How we came to Brooklyn',
  status: 'published',
  consent_confirmed: true,
  teller: { id: 'gma', first_name: 'Rose', last_name: 'Pluviose', nickname: null },
  recorded_on: '2026-10-01',
  recorded_on_precision: 'month',
  place: null,
  summary: 'We landed at JFK in January with one suitcase between us.',
  language: 'en',
  topics: [],
  people: [],
  other_people: [],
  featured,
  created_by: null,
  created_at: '2026-11-26T10:00:00Z',
  revision: '1-ab',
})

// Each card's picture under This week, by the card it opens.
const pictures: Record<string, RegExp> = {
  'Story of the week': /^Story of the week:/,
  'Coming up': /^Birthdays coming up$/,
  'New in the tree': /^New in the tree$/,
}

// Each card opens from its picture under the greeting; returns the card, opening it first if it isn't open yet.
function openCard(name: keyof typeof pictures) {
  if (!screen.queryByRole('dialog', { name })) {
    const other = screen.queryByRole('dialog')
    if (other) {
      fireEvent.keyDown(other, { key: 'Escape' })
    }
    fireEvent.click(screen.getByRole('button', { name: pictures[name] }))
  }
  return screen.getByRole('region', { name })
}

describe('HomeHearth', () => {
  it('opens each card from its picture, and keeps it off the page until then', () => {
    renderHome('p1', { birthdays: [], newcomers: [] })

    expect(screen.queryByRole('region', { name: 'Coming up' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Birthdays coming up' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Birthdays coming up' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Coming up' }))
    expect(dialog.getByText('No birthdays in the next two weeks.')).toBeInTheDocument()
  })

  it('offers story creation to admins', () => {
    renderHome('p1')
    expect(screen.getByRole('link', { name: 'Add a story' })).toHaveAttribute('href', '/stories/new')
  })

  it('links members to the archive without offering story creation', () => {
    renderHome('p1', nothing, [], 'member')
    expect(screen.getByRole('link', { name: 'All stories' })).toHaveAttribute('href', '/stories')
    expect(screen.queryByRole('link', { name: 'Add a story' })).toBeNull()
  })

  it('shows the Story of the week compact, with a way to it', () => {
    renderHome('p1', nothing, [story(true)])

    const screenOf = within(openCard('Story of the week'))
    expect(screenOf.getByRole('heading', { name: 'How we came to Brooklyn' })).toBeInTheDocument()
    expect(screenOf.queryByText(/JFK/)).not.toBeInTheDocument()
    expect(screenOf.getByRole('link', { name: 'Watch the story' })).toHaveAttribute('href', '/stories/brooklyn')
  })

  it('shows a Story of the week with no teller or summary as just its title and when', () => {
    renderHome('p1', nothing, [{ ...story(true), teller: null, summary: null }])

    const screenOf = within(openCard('Story of the week'))
    expect(screenOf.queryByText(/^Told by/)).not.toBeInTheDocument()
    expect(screenOf.getByText('Recorded October 2026')).toBeInTheDocument()
    expect(screenOf.queryByText(/JFK/)).not.toBeInTheDocument()
  })

  it('keeps the Story of the week in its place, empty, when none is featured', () => {
    renderHome('p1', nothing, [story(false)])

    const screenOf = within(openCard('Story of the week'))
    expect(screenOf.getByRole('heading', { name: 'No stories yet' })).toBeInTheDocument()
    expect(screenOf.queryByRole('link', { name: 'Watch the story' })).not.toBeInTheDocument()
  })

  it('greets the viewer by name for the time of day', () => {
    renderHome('p1')

    expect(screen.getByRole('heading', { level: 1, name: 'Good evening, Maya.' })).toBeInTheDocument()
  })

  it('greets a login linked to nobody without a name', () => {
    renderHome(null)

    expect(screen.getByRole('heading', { level: 1, name: 'Good evening.' })).toBeInTheDocument()
  })

  it('lists the birthdays coming up, soonest first, and says when there are none', () => {
    renderHome('p1', {
      newcomers: [],
      birthdays: [
        { id: 'nadege', first_name: 'Nadège', last_name: 'Pluviose', nickname: null, on: '2026-11-20', in_days: 0 },
        { id: 'mack', first_name: 'Mackenson', last_name: 'Pluviose', nickname: null, on: '2026-11-24', in_days: 4 },
      ],
    })

    const card = within(openCard('Coming up'))
    expect(card.getByRole('link', { name: 'Nadège’s birthday' })).toHaveAttribute('href', '/people/nadege')
    expect(card.getByText('Today')).toBeInTheDocument()
    expect(card.getByText('In 4 days')).toBeInTheDocument()
    expect(within(openCard('New in the tree')).getByText('Nobody added to the tree in the last month.')).toBeInTheDocument()
  })

  it('shows three birthdays at a time, in date order, then the next ones, and keeps the soonest marked', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const names = ['Ana', 'Bruno', 'Carla', 'Didier', 'Elise']
      renderHome('p1', {
        newcomers: [],
        birthdays: names.map((first_name, i) => ({ id: first_name, first_name, last_name: null, nickname: null, on: `2026-11-2${i}`, in_days: i })),
      })
      const card = within(openCard('Coming up'))
      const shown = () => card.getAllByRole('link').map((a) => a.textContent)
      expect(shown()).toEqual(['Ana’s birthday', 'Bruno’s birthday', 'Carla’s birthday'])
      expect(card.queryByRole('button', { name: 'See all' })).toBeNull()

      act(() => vi.advanceTimersByTime(4000 + fadeOut))
      expect(shown()).toEqual(['Didier’s birthday', 'Elise’s birthday'])

      act(() => vi.advanceTimersByTime(4000 + fadeOut))
      expect(shown()).toEqual(['Ana’s birthday', 'Bruno’s birthday', 'Carla’s birthday'])
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    { name: 'today', id: 'mack', in_days: 0, line: 'Mackenson’s birthday is today.' },
    { name: 'tomorrow', id: 'mack', in_days: 1, line: 'Mackenson’s birthday is tomorrow.' },
    { name: 'in a few days', id: 'mack', in_days: 3, line: 'Mackenson’s birthday is in 3 days.' },
    { name: 'the viewer’s own', id: 'p1', in_days: 3, line: 'Your birthday is in 3 days.' },
  ])('says in the hero when the next birthday is: $name', ({ id, in_days, line }) => {
    renderHome('p1', {
      newcomers: [],
      birthdays: [
        { id, first_name: 'Mackenson', last_name: 'Pluviose', nickname: null, on: '2026-11-23', in_days },
        { id: 'later', first_name: 'Later', last_name: null, nickname: null, on: '2026-11-30', in_days: 10 },
      ],
    })

    const hero = within(screen.getByRole('region', { name: 'Welcome' }))
    expect(hero.getByText(line)).toBeInTheDocument()
    if (id === 'p1') {
      expect(hero.queryByRole('link', { name: /See profile/ })).toBeNull()
      expect(hero.getByRole('link', { name: 'View family tree' })).toHaveAttribute('href', '/tree')
    } else {
      expect(hero.getByRole('link', { name: 'See profile, Mackenson' })).toHaveAttribute('href', '/people/mack')
    }
  })

  it('says nothing about birthdays in the hero when none is coming up', () => {
    renderHome('p1')

    expect(within(screen.getByRole('region', { name: 'Welcome' })).queryByText(/birthday/)).toBeNull()
  })

  it('says so when no birthday is coming up', () => {
    renderHome('p1')

    expect(within(openCard('Coming up')).getByText('No birthdays in the next two weeks.')).toBeInTheDocument()
  })

  it('names newcomers by their relation to you and when they were added', async () => {
    renderHome('p1', {
      birthdays: [],
      newcomers: [
        { id: 'naomie', first_name: 'Naomie', last_name: 'Désir', nickname: 'Mimi', added_at: new Date('2026-11-17T12:00').toISOString() },
        { id: 'far', first_name: 'Distant', last_name: 'Stranger', nickname: null, added_at: new Date('2026-11-20T09:00').toISOString() },
      ],
    })

    const card = within(openCard('New in the tree'))
    expect(card.getByRole('link', { name: 'Naomie Désir “Mimi”' })).toHaveAttribute('href', '/people/naomie')
    expect(await card.findByText('Cousin · added Tuesday')).toBeInTheDocument()
    expect(card.getByText('Added today')).toBeInTheDocument()
  })

  describe('with more than three newcomers', () => {
    const five = ['Ana', 'Bea', 'Cal', 'Dov', 'Eli'].map((first, i) => ({
      id: `n${i}`,
      first_name: first,
      last_name: 'Pluviose',
      nickname: null, added_at: new Date(`2026-11-1${i}T12:00`).toISOString(),
    }))
    const names = () =>
      within(openCard('New in the tree'))
        .getAllByRole('link')
        .map((a) => a.textContent)

    afterEach(() => {
      vi.useRealTimers()
    })

    it('shows three at a time, with no See more, then the next ones', () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      renderHome(null, { birthdays: [], newcomers: five })

      expect(names()).toEqual(['Ana Pluviose', 'Bea Pluviose', 'Cal Pluviose'])
      expect(screen.queryByRole('button', { name: 'See more' })).toBeNull()
      act(() => vi.advanceTimersByTime(4000 + fadeOut))
      expect(names()).toEqual(['Dov Pluviose', 'Eli Pluviose'])
    })

    it('holds still while pointed at', () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      renderHome(null, { birthdays: [], newcomers: five })

      fireEvent.pointerEnter(openCard('New in the tree'))
      act(() => vi.advanceTimersByTime(16000))

      expect(names()).toEqual(['Ana Pluviose', 'Bea Pluviose', 'Cal Pluviose'])
    })

    it('holds still while a link in it has focus, even once the pointer leaves', () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      renderHome(null, { birthdays: [], newcomers: five })
      const card = openCard('New in the tree')

      act(() => within(card).getByRole('link', { name: 'Ana Pluviose' }).focus())
      fireEvent.pointerEnter(card)
      fireEvent.pointerLeave(card)
      act(() => vi.advanceTimersByTime(16000))

      expect(names()).toEqual(['Ana Pluviose', 'Bea Pluviose', 'Cal Pluviose'])
    })

    it('stops with its pause button, and goes again with play', () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      renderHome(null, { birthdays: [], newcomers: five })
      const card = within(openCard('New in the tree'))

      fireEvent.click(card.getByRole('button', { name: 'New in the tree: pause' }))
      fireEvent.blur(card.getByRole('button', { name: 'New in the tree: play' }))
      act(() => vi.advanceTimersByTime(16000))
      expect(names()).toEqual(['Ana Pluviose', 'Bea Pluviose', 'Cal Pluviose'])

      fireEvent.click(card.getByRole('button', { name: 'New in the tree: play' }))
      act(() => vi.advanceTimersByTime(4000 + fadeOut))
      expect(names()).toEqual(['Dov Pluviose', 'Eli Pluviose'])
    })

    it('keeps the rows shown when pointed at while they fade out', () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      renderHome(null, { birthdays: [], newcomers: five })

      act(() => vi.advanceTimersByTime(4000))
      fireEvent.pointerEnter(openCard('New in the tree'))
      act(() => vi.advanceTimersByTime(fadeOut * 2))

      expect(names()).toEqual(['Ana Pluviose', 'Bea Pluviose', 'Cal Pluviose'])
    })

    it('pages by hand, back and forth, and says which page it shows', () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      renderHome(null, { birthdays: [], newcomers: five })
      const card = within(openCard('New in the tree'))
      expect(card.getByText('1 of 2')).toBeInTheDocument()

      fireEvent.click(card.getByRole('button', { name: 'New in the tree: next' }))
      act(() => vi.advanceTimersByTime(fadeOut))
      expect(names()).toEqual(['Dov Pluviose', 'Eli Pluviose'])
      expect(card.getByText('2 of 2')).toBeInTheDocument()

      fireEvent.click(card.getByRole('button', { name: 'New in the tree: previous' }))
      act(() => vi.advanceTimersByTime(fadeOut))
      expect(names()).toEqual(['Ana Pluviose', 'Bea Pluviose', 'Cal Pluviose'])
    })

    it('holds still when motion is paused', () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      let setPaused: (paused: boolean) => void = () => {}
      function Pause() {
        setPaused = useMotionPaused()[1]
        return null
      }
      render(<Pause />)
      act(() => setPaused(true))
      try {
        renderHome(null, { birthdays: [], newcomers: five })

        act(() => vi.advanceTimersByTime(16000))

        expect(names()).toEqual(['Ana Pluviose', 'Bea Pluviose', 'Cal Pluviose'])
      } finally {
        act(() => setPaused(false))
      }
    })
  })

  it('shows a card for a name pointed at, with links to their profile and their place in the tree', async () => {
    renderHome('p1', {
      birthdays: [],
      newcomers: [{ id: 'naomie', first_name: 'Naomie', last_name: 'Désir', nickname: null, added_at: new Date('2026-11-17T12:00').toISOString() }],
    })

    openCard('New in the tree')
    fireEvent.pointerEnter(await screen.findByRole('link', { name: 'Naomie Désir' }), { pointerType: 'mouse' })

    const inTree = await screen.findByRole('link', { name: 'In the tree' })
    const card = within(inTree.parentElement!.parentElement!)
    expect(card.getByText('Cousin')).toBeInTheDocument()
    expect(card.getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/people/naomie')
    expect(inTree).toHaveAttribute('href', '/tree?person=naomie')
  })

  it('doesn’t open a name’s card on keyboard focus', async () => {
    renderHome('p1', {
      birthdays: [],
      newcomers: [{ id: 'naomie', first_name: 'Naomie', last_name: 'Désir', nickname: null, added_at: new Date('2026-11-17T12:00').toISOString() }],
    })
    openCard('New in the tree')
    const name = await screen.findByRole('link', { name: 'Naomie Désir' })

    act(() => name.focus())
    await new Promise((r) => setTimeout(r, 400))

    expect(name).toHaveFocus()
    expect(screen.queryByRole('link', { name: 'In the tree' })).toBeNull()
  })

  it('keeps the greeting still once Pause motion is switched back off, rather than replaying its rise', () => {
    let setPaused: (paused: boolean) => void = () => {}
    function Pause() {
      setPaused = useMotionPaused()[1]
      return null
    }
    render(<Pause />)
    act(() => setPaused(true))
    try {
      renderHome('p1')
      const hero = screen.getByRole('region', { name: 'Welcome' })
      expect(hero).toHaveAttribute('data-still')

      act(() => setPaused(false))

      expect(hero).toHaveAttribute('data-still')
    } finally {
      act(() => setPaused(false))
    }
  })
})
