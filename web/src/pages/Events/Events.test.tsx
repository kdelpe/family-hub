import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { domMax, LazyMotion, MotionGlobalConfig } from 'motion/react'
import { StrictMode } from 'react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { authKeys, endSession } from '../../api/auth'
import { eventKeys, type FamilyEvent } from '../../api/events'
import { type EventCover, mediaKeys } from '../../api/media'
import { treeKeys } from '../../api/tree'
import { Toaster } from '../../components/Toaster/Toaster'
import { useMotionPaused } from '../../lib/motion'
import { Events } from './Events'

const event = (over: Partial<FamilyEvent>): FamilyEvent => ({
  id: 'e1',
  title: 'Wedding',
  date: null,
  date_precision: null,
  location: null,
  description: null,
  people: [],
  created_at: '2026-11-21T10:00:00Z',
  ...over,
})

const person = (id: string, first_name: string, last_name: string) => ({ id, first_name, last_name, side: 'first', gender: 'female', is_deceased: false })
const tree = { persons: [person('rose', 'Rose', 'Monestime'), person('fritz', 'Fritz', 'Pluviose'), person('frantz', 'Frantz', 'Pluviose')], relationships: [] }

let lastClient: QueryClient
let lastRouter: ReturnType<typeof createMemoryRouter>

// motion: with Motion's features and animations on, so a closing panel stays mounted while it leaves.
// strict: under StrictMode, as the app runs, which runs effects twice in development.
function renderPage(events?: FamilyEvent[], role = 'member', { motion = false, strict = false, at = '/' as string | { pathname: string; state: unknown }, covers = [] as EventCover[] | null } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  lastClient = client
  client.setQueryData(authKeys.me, { id: 'u1', email: 'maya.pluviose@example.com', role, person_id: null })
  client.setQueryData(treeKeys.all, tree)
  if (events) {
    client.setQueryData(eventKeys.all, events)
  }
  // Every event's cover comes in one read; none here unless given. null leaves it to fetch.
  if (covers) {
    client.setQueryData(mediaKeys.covers, covers)
  }
  const router = createMemoryRouter([{ path: '/', element: <Events /> }], { initialEntries: [at] })
  lastRouter = router
  const page = (
    <QueryClientProvider client={client}>
      <Toaster>
        <RouterProvider router={router} />
      </Toaster>
    </QueryClientProvider>
  )
  if (motion) {
    MotionGlobalConfig.skipAnimations = false
  }
  const app = motion ? <LazyMotion features={domMax}>{page}</LazyMotion> : page
  render(strict ? <StrictMode>{app}</StrictMode> : app)
}

afterEach(() => {
  MotionGlobalConfig.skipAnimations = true
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Events', () => {
  const thanksgiving = event({ id: 'a', title: 'Thanksgiving', date: '2026-11-26', date_precision: 'day', location: 'Fritz’s house', description: 'Everyone under one roof.' })
  const reunion = event({ id: 'b', title: 'Reunion', date: '2025-07', date_precision: 'month' })
  const wedding = event({ id: 'c', title: 'Wedding', date: '1984', date_precision: 'year' })
  it('titles the page Events for screen readers only, so the prints start at the top', () => {
    renderPage([thanksgiving])

    expect(screen.getByRole('heading', { level: 1, name: 'Events' })).toHaveClass('visually-hidden')
  })

  it('shows every event as a scrapbook print with date, place, story, and album link', () => {
    renderPage([thanksgiving, reunion, wedding])
    const cards = screen.getAllByRole('article')
    expect(cards).toHaveLength(3)
    const card = within(cards[0]!)
    expect(card.getByRole('heading', { name: 'Thanksgiving' })).toBeInTheDocument()
    expect(card.getByText('November 26, 2026 · Fritz’s house')).toBeInTheDocument()
    expect(card.getByText('Everyone under one roof.')).toBeInTheDocument()
    expect(card.getByRole('link', { name: 'Thanksgiving' })).toHaveAttribute('href', '/events/a')
  })

  it('shows each event’s cover, photo count and who’s in them, from one read for every event', () => {
    const rose = { id: 'rose', first_name: 'Rose', last_name: 'Monestime', nickname: null }
    renderPage([thanksgiving, reunion], 'member', {
      covers: [{ event_id: 'a', kind: 'photo', url: 'https://media.example.com/a.jpg', photos: 3, videos: 1, people: [rose] }],
    })

    const [first, second] = screen.getAllByRole('article').map((card) => within(card))
    expect(first!.getByText('3 photos · 1 video')).toBeInTheDocument()
    expect(document.querySelector('img')).toHaveAttribute('src', 'https://media.example.com/a.jpg')
    expect(first!.getByRole('link', { name: 'Rose Monestime' })).toHaveAttribute('href', '/people/rose')
    expect(second!.getByText('A moment to remember', { exact: false })).toBeInTheDocument()
    expect(lastClient.getQueryCache().findAll({ queryKey: ['media'] }).map((q) => q.queryKey)).toEqual([mediaKeys.covers])
  })

  it('says nothing in the photo spot until the covers are in', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    renderPage([thanksgiving], 'member', { covers: null })

    expect(screen.queryByText('A moment to remember')).toBeNull()
    expect(screen.queryByText('Open the album')).toBeNull()
  })

  it('reads the covers again when an old link fails', async () => {
    const fetch = vi.fn(() => new Promise(() => {}))
    vi.stubGlobal('fetch', fetch)
    renderPage([thanksgiving], 'member', { covers: [{ event_id: 'a', kind: 'photo', url: 'https://media.example.com/a.jpg', photos: 1, videos: 0, people: [] }] })
    // Six minutes on: the links may have run out.
    const now = Date.now() + 6 * 60_000
    vi.spyOn(Date, 'now').mockReturnValue(now)

    fireEvent.error(document.querySelector('img')!)

    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/media/covers', expect.anything()))
  })

  it('says when the photos couldn’t be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => (url === '/api/media/covers' ? Promise.resolve(new Response('{}', { status: 500 })) : new Promise(() => {}))))
    renderPage([thanksgiving], 'member', { covers: null })

    expect(await screen.findByRole('alert')).toHaveTextContent('The photos couldn’t be loaded.')
  })

  it('gives each print one link for keyboards and screen readers, its title', () => {
    renderPage([thanksgiving])

    expect(within(screen.getByRole('article')).getAllByRole('link').map((l) => l.textContent)).toEqual(['Thanksgiving'])
  })

  it('back from an event, focuses its print', () => {
    renderPage([thanksgiving, reunion, wedding], 'member', { at: { pathname: '/', state: { print: 'b' } } })

    expect(screen.getByRole('link', { name: 'Reunion' })).toHaveFocus()
  })

  it('back from an event, focuses its print once a failed read of the events comes back', async () => {
    let events: Promise<Response> = Promise.resolve(new Response('{}', { status: 500 }))
    vi.stubGlobal('fetch', vi.fn((url: string) => (url === '/api/events' ? events : new Promise(() => {}))))
    // The list is already cached when the read fails: it's there, but the prints aren't shown.
    renderPage([thanksgiving, reunion], 'member', { at: { pathname: '/', state: { print: 'b' } } })
    await act(() => lastClient.refetchQueries({ queryKey: eventKeys.all }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()

    events = Promise.resolve(Response.json({ events: [thanksgiving, reunion] }))
    await act(() => lastClient.refetchQueries({ queryKey: eventKeys.all }))

    await waitFor(() => expect(screen.getByRole('link', { name: 'Reunion' })).toHaveFocus())
  })

  it('keeps the prints still on hover while motion is paused', () => {
    let setPaused: (paused: boolean) => void = () => {}
    function Pause() {
      setPaused = useMotionPaused()[1]
      return null
    }
    render(<Pause />)
    act(() => setPaused(true))
    try {
      renderPage([thanksgiving])

      expect(screen.getByRole('main')).toHaveAttribute('data-still')
    } finally {
      act(() => setPaused(false))
    }
  })

  it('opens the selected event from its scrapbook print', () => {
    renderPage([thanksgiving, reunion, wedding], 'member', { at: '/' })
    fireEvent.click(screen.getByRole('link', { name: 'Reunion' }))
    expect(lastRouter.state.location.pathname).toBe('/events/b')
  })

  describe('removing an event', () => {
    const picnic = event({ id: 'p', title: 'Picnic', date: '2025', date_precision: 'year' })
    const party = event({ id: 'w', title: 'Wedding', date: '1984', date_precision: 'year' })

    function serveEvents(deleteStatus = 204) {
      const deleted: string[] = []
      const fetch = vi.fn((url: string, init?: RequestInit) => {
        if (init?.method === 'DELETE') {
          deleted.push(url)
          return Promise.resolve(deleteStatus === 204 ? new Response(null, { status: 204 }) : Response.json({ error: { code: 'x', message: 'x' } }, { status: deleteStatus }))
        }
        const gone = deleteStatus === 204 && deleted.length > 0
        return Promise.resolve(Response.json({ events: gone ? [picnic] : [picnic, party] }))
      })
      vi.stubGlobal('fetch', fetch)
      return deleted
    }
    const listed = () => screen.queryAllByRole('article').map((card) => within(card).getByRole('heading', { level: 2 }).textContent)
    const removeWedding = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Remove “Wedding”' }))
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Remove “Wedding”?' })).getByRole('button', { name: 'Remove' }))
    }
    // Radix closes a toast on Escape, as it would when its 5 seconds run out.
    const letToastRunOut = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })

    it('offers Remove to admins only', () => {
      renderPage([picnic, party], 'member')

      expect(screen.queryByRole('button', { name: 'Remove “Wedding”' })).toBeNull()
    })

    it('takes it off at once, shows the next one along, and keeps it on the server while Undo is offered', async () => {
      const deleted = serveEvents()
      renderPage([picnic, party], 'admin')

      removeWedding()

      await waitFor(() => expect(listed()).toEqual(['Picnic']))
      expect(screen.getByText('Removed “Wedding”.')).toBeInTheDocument()
      await act(() => lastClient.refetchQueries({ queryKey: eventKeys.all }))
      expect(listed()).toEqual(['Picnic'])
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
      expect(await screen.findByRole('heading', { name: 'Wedding' })).toBeInTheDocument()
      expect(deleted).toEqual([])
    })

    it('removes it on the server once Undo has run out', async () => {
      const deleted = serveEvents()
      renderPage([picnic, party], 'admin')
      removeWedding()
      await screen.findByText('Removed “Wedding”.')

      letToastRunOut()

      await waitFor(() => expect(deleted).toEqual(['/api/events/w']))
      expect(listed()).toEqual(['Picnic'])
    })

    it('clears the note and sends nothing when the session ends during Undo', async () => {
      const deleted = serveEvents()
      renderPage([picnic, party], 'admin')
      removeWedding()
      await screen.findByText('Removed “Wedding”.')

      act(() => endSession(new QueryClient()))

      await waitFor(() => expect(screen.queryByText('Removed “Wedding”.')).toBeNull())
      expect(deleted).toEqual([])
    })

    it('brings it back and says why when the server won’t remove it', async () => {
      serveEvents(503)
      renderPage([picnic, party], 'admin')
      removeWedding()
      await screen.findByText('Removed “Wedding”.')

      letToastRunOut()

      expect(await screen.findByText(/^Couldn’t remove “Wedding”\./)).toBeInTheDocument()
      expect(await screen.findByRole('heading', { name: 'Wedding' })).toBeInTheDocument()
    })
  })

  it('writes each kind of date on the scrapbook prints', () => {
    const dates = [
      event({ id: 'a', title: 'A month', date: '2025-07', date_precision: 'month' }),
      event({ id: 'b', title: 'A year', date: '1990', date_precision: 'year' }),
      event({ id: 'c', title: 'About a year', date: '1962', date_precision: 'circa' }),
      event({ id: 'd', title: 'Undated' }),
    ]
    renderPage(dates)
    expect(screen.getAllByRole('article').map((card) => card.querySelector('p')?.textContent)).toEqual(['July 2025', '1990', 'Around 1962', 'Family gathering'])
  })

  it('says when there are no events yet', () => {
    renderPage([])

    expect(screen.getByText('No events yet.')).toBeInTheDocument()
  })

  it('says why the events could not be read', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
    renderPage()

    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  it('offers + New event to admins only', () => {
    renderPage([])
    expect(screen.queryByRole('button', { name: '+ New event' })).toBeNull()
  })
})

describe('New event', () => {
  // The server: saves what it's sent, then lists it; it also answers who's signed in and the tree.
  // existing: listed before what's saved, as newer events are.
  function serve(existing: FamilyEvent[] = []) {
    const sent: unknown[] = []
    const fetch = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { title: string }
        sent.push(body)
        return Promise.resolve(Response.json(event({ id: `e${sent.length - 1}`, title: body.title }), { status: 201 }))
      }
      if (url === '/api/auth/me') {
        return Promise.resolve(Response.json({ id: 'u1', email: 'maya.pluviose@example.com', role: 'admin', person_id: null }))
      }
      if (url === '/api/tree') {
        return Promise.resolve(Response.json(tree))
      }
      return Promise.resolve(Response.json({ events: [...existing, ...sent.map((b, i) => event({ id: `e${i}`, title: (b as { title: string }).title }))] }))
    })
    vi.stubGlobal('fetch', fetch)
    return sent
  }

  const open = () => fireEvent.click(screen.getByRole('button', { name: '+ New event' }))
  const panel = () => within(screen.getByRole('region', { name: 'New event' }))
  const type = (label: string, value: string) => fireEvent.change(panel().getByLabelText(label), { target: { value } })

  // Closed 500ms into the 700ms Saved moment and opened again at once: the old panel is still sliding away when its
  // moment would have run out, so its hold must end as it starts to leave, not when it unmounts.
  it('drops a save’s closing when the panel is closed during the Saved moment and opened afresh', async () => {
    serve()
    renderPage([], 'admin', { motion: true, strict: true })
    open()
    type('What happened?', 'Picnic')
    fireEvent.click(panel().getByRole('button', { name: 'Save event' }))
    await panel().findByRole('button', { name: 'Saved' }, { timeout: 3000 })
    await act(() => new Promise((r) => setTimeout(r, 500)))

    open()
    expect(screen.getByRole('region', { name: 'New event', hidden: true })).toHaveAttribute('inert')
    open()
    await act(() => new Promise((r) => setTimeout(r, 1500)))

    expect(panel().getByLabelText('What happened?')).toHaveValue('')
    expect(screen.queryByText('Saved “Picnic”.')).toBeNull()
  })

  it('saves what was typed and the date at its precision', async () => {
    const sent = serve()
    renderPage([], 'admin')
    open()
    expect(panel().getByLabelText('What happened?')).toHaveFocus()

    type('What happened?', '  Rose’s kitchen ')
    type('Where?', 'Jacmel')
    fireEvent.click(panel().getByRole('button', { name: 'About' }))
    type('About which year', '1962')
    type('Tell the story (optional)', 'The earliest photos we have.')
    expect(panel().queryByText('Who was there?')).toBeNull()
    fireEvent.click(panel().getByRole('button', { name: 'Save event' }))

    expect(await panel().findByRole('button', { name: 'Saved' })).toBeDisabled()
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Saved “Rose’s kitchen”.'), { timeout: 3000 })
    expect(sent).toEqual([
      { title: 'Rose’s kitchen', date: '1962', date_precision: 'circa', location: 'Jacmel', description: 'The earliest photos we have.', person_ids: [] },
    ])
    await waitFor(() => expect(screen.queryByRole('region', { name: 'New event' })).toBeNull())
    expect(await screen.findByRole('heading', { level: 2, name: 'Rose’s kitchen' })).toBeInTheDocument()
  })

  it('shows the event just saved, wherever it falls', async () => {
    const newer = event({ id: 'n', title: 'Thanksgiving', date: '2026-11-26', date_precision: 'day' })
    serve([newer])
    renderPage([newer], 'admin')
    open()

    type('What happened?', 'Grandpa’s cab')
    fireEvent.click(panel().getByRole('button', { name: 'Save event' }))

    expect(await screen.findByRole('heading', { level: 2, name: 'Grandpa’s cab' }, { timeout: 3000 })).toBeInTheDocument()
  })

  it('sends a month as YYYY-MM and an exact day as picked', async () => {
    const sent = serve()
    renderPage([], 'admin')
    open()
    type('What happened?', 'Naomie is born')
    type('Date', '2025-07-02')
    fireEvent.click(panel().getByRole('button', { name: 'Save event' }))
    await screen.findByText('Saved “Naomie is born”.', {}, { timeout: 3000 })

    open()
    type('What happened?', 'Thanksgiving')
    fireEvent.click(panel().getByRole('button', { name: 'Month' }))
    fireEvent.change(panel().getByLabelText('Month', { selector: 'select' }), { target: { value: '11' } })
    type('Year', '2026')
    fireEvent.click(panel().getByRole('button', { name: 'Save event' }))
    await screen.findByText('Saved “Thanksgiving”.', {}, { timeout: 3000 })

    expect(sent).toEqual([
      { title: 'Naomie is born', date: '2025-07-02', date_precision: 'day', person_ids: [] },
      { title: 'Thanksgiving', date: '2026-11', date_precision: 'month', person_ids: [] },
    ])
  })

  it('waits for a title and a whole year before saving', () => {
    serve()
    renderPage([], 'admin')
    open()
    const save = panel().getByRole('button', { name: 'Save event' })
    expect(save).toBeDisabled()

    type('What happened?', 'Wedding')
    expect(save).toBeEnabled()
    fireEvent.click(panel().getByRole('button', { name: 'Year' }))
    type('Year', '196')
    expect(save).toBeDisabled()
    expect(panel().getByText('Write the year with four digits, like 1965.')).toBeInTheDocument()

    fireEvent.click(panel().getByRole('button', { name: 'Month' }))
    type('Year', '1962')
    expect(save).toBeDisabled()
    expect(panel().getByText('Pick the month too.')).toBeInTheDocument()
  })

  it('waits for a half-typed date to be finished or cleared', () => {
    serve()
    renderPage([], 'admin')
    open()
    type('What happened?', 'Wedding')
    const date = panel().getByLabelText('Date')
    // A date picker holding part of a date reports an empty value and badInput.
    const halfTyped = (bad: boolean) => {
      Object.defineProperty(date, 'validity', { configurable: true, value: { badInput: bad } })
      fireEvent.input(date, { target: { value: '' } })
    }

    halfTyped(true)
    expect(panel().getByRole('button', { name: 'Save event' })).toBeDisabled()
    expect(panel().getByText('Finish the date, or clear it.')).toBeInTheDocument()

    halfTyped(false)
    expect(panel().getByRole('button', { name: 'Save event' })).toBeEnabled()
  })

  it('forgets a half-typed date once another precision is picked', () => {
    serve()
    renderPage([], 'admin')
    open()
    type('What happened?', 'Wedding')
    const date = panel().getByLabelText('Date')
    Object.defineProperty(date, 'validity', { configurable: true, value: { badInput: true } })
    fireEvent.input(date, { target: { value: '' } })
    fireEvent.click(panel().getByRole('button', { name: 'Exact day' }))
    expect(panel().getByRole('button', { name: 'Save event' })).toBeDisabled()

    fireEvent.click(panel().getByRole('button', { name: 'Year' }))
    fireEvent.click(panel().getByRole('button', { name: 'Exact day' }))

    expect(panel().getByRole('button', { name: 'Save event' })).toBeEnabled()
    expect(panel().queryByText('Finish the date, or clear it.')).toBeNull()
  })

  it('keeps what was typed and says why when saving fails', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ error: { code: 'validation_error', message: 'invalid event: someone tagged isn’t in the tree' } }, { status: 400 }))))
    renderPage([], 'admin')
    open()
    type('What happened?', 'Wedding')
    fireEvent.click(panel().getByRole('button', { name: 'Save event' }))

    expect(await panel().findByRole('alert')).toHaveTextContent('Someone tagged isn’t in the tree.')
    expect(panel().getByLabelText('What happened?')).toHaveValue('Wedding')
  })

  it('locks the panel and + New event while saving', async () => {
    let answer: (r: Response) => void = () => {}
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) =>
        init?.method === 'POST'
          ? new Promise<Response>((resolve) => (answer = resolve))
          : Promise.resolve(Response.json(url === '/api/events' ? { events: [] } : { id: 'u1', email: 'maya.pluviose@example.com', role: 'admin', person_id: null })),
      ),
    )
    renderPage([], 'admin')
    open()
    type('What happened?', 'Wedding')
    fireEvent.click(panel().getByRole('button', { name: 'Save event' }))

    await vi.waitFor(() => expect(panel().getByLabelText('What happened?')).toBeDisabled())
    expect(panel().getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(panel().getByRole('button', { name: 'Close' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '+ New event' })).toBeDisabled()

    answer(Response.json(event({ id: 'new', title: 'Wedding' }), { status: 201 }))
    expect(await screen.findByText('Saved “Wedding”.', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '+ New event' })).toBeEnabled()
  })

  it('closes from Cancel and ×, handing focus back to + New event', async () => {
    serve()
    renderPage([], 'admin')
    for (const name of ['Cancel', 'Close']) {
      open()
      fireEvent.click(panel().getByRole('button', { name }))

      expect(screen.queryByRole('region', { name: 'New event' })).toBeNull()
      await vi.waitFor(() => expect(screen.getByRole('button', { name: '+ New event' })).toHaveFocus())
    }
  })
})
