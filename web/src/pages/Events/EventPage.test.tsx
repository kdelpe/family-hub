import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { authKeys } from '../../api/auth'
import { ApiError } from '../../api/client'
import { eventKeys, type FamilyEvent } from '../../api/events'
import { type AlbumItem, mediaKeys } from '../../api/media'
import { treeKeys } from '../../api/tree'
import { Toaster } from '../../components/Toaster/Toaster'
import { EventPage } from './EventPage'
import { hideEvent, unhideEvent } from './pendingRemovals'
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

// Newest first, as the server sends them.
const events = [
  event({ id: 'thanks', title: 'Thanksgiving at Fritz’s', date: '2026-11', date_precision: 'month', location: 'Brooklyn', description: 'Everyone under one roof.' }),
  event({ id: 'naomie', title: 'Naomie is born', date: '2025-07-02', date_precision: 'day' }),
  event({ id: 'wedding', title: 'Jean-Robert & Nadège’s wedding', date: '1984', date_precision: 'year' }),
]

const upload = vi.hoisted(() => vi.fn())
const update = vi.hoisted(() => vi.fn())
const remove = vi.hoisted(() => vi.fn())
// The server's album: by default whatever the page already holds.
const server = vi.hoisted(() => ({ album: null as unknown[] | null }))
vi.mock('../../api/media', async (original) => ({
  ...(await original<object>()),
  uploadEventPhoto: upload,
  updateMedia: update,
  deleteMedia: remove,
  getAlbum: (eventID: string) => Promise.resolve(server.album ?? client.getQueryData(['media', 'album', eventID]) ?? []),
}))
// Someone else signing in, in another tab, as the album sees it.
const session = vi.hoisted(() => ({ generation: 0 }))
vi.mock('../../api/auth', async (original) => ({
  ...(await original<object>()),
  sessionGeneration: () => session.generation,
  sameSession: (since: number | undefined) => since === session.generation,
  // A 401 ends the session, as the real one does.
  onSessionEnded: () => (error: { status?: number }) => {
    if (error.status === 401) {
      session.generation++
    }
  },
}))
vi.mock('../../lib/preparePhoto', () => ({
  preparePhoto: (file: File) =>
    file.name === 'broken.jpg' ? Promise.reject(new Error('unreadable')) : Promise.resolve({ name: file.name, original: file, display: null, width: 4, height: 3 }),
}))

const photo = (n: number, over: Partial<AlbumItem> = {}): AlbumItem => ({
  id: `m${n}`,
  kind: 'photo',
  caption: `Photo ${n}`,
  width: 4000,
  height: 3000,
  people: [],
  url: `https://media.example.com/m${n}`,
  ...over,
})

const person = (id: string, first: string, last = 'Pluviose') => ({ id, first_name: first, last_name: last, nickname: null })
const odile = person('p1', 'Odile')
const naika = person('p2', 'Naïka', 'Jean-Louis')
const mackenson = person('p3', 'Mackenson', 'Jean-Louis')
const tree = [odile, naika, mackenson]

let client: QueryClient

function renderAt(path: string, { album = [] as AlbumItem[], role = 'member' } = {}) {
  // Fresh for good: a refetch would fail here without a server, and swap the page for its error.
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(authKeys.me, { id: 'u1', email: 'maya.pluviose@example.com', role, person_id: null })
  client.setQueryData(eventKeys.all, events)
  client.setQueryData(treeKeys.all, { persons: tree, relationships: [] })
  for (const e of events) {
    client.setQueryData(mediaKeys.album(e.id), e.id === path.split('?')[0]!.split('/').pop() ? album : [])
  }
  const router = createMemoryRouter(
    [
      { path: '/events', element: <Events /> },
      { path: '/events/:id', element: <EventPage /> },
    ],
    { initialEntries: [path] },
  )
  render(
    <QueryClientProvider client={client}>
      <Toaster>
        <RouterProvider router={router} />
      </Toaster>
    </QueryClientProvider>,
  )
  return router
}

// jsdom doesn't scroll; Events keeps the year shown in sight with it.
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  server.album = null
  upload.mockReset()
  update.mockReset()
  remove.mockReset()
  session.generation = 0
  unhideEvent('naomie')
  unhideEvent('wedding')
})

describe('EventPage', () => {
  it('shows the event, its story and a cover waiting for its first photo', () => {
    renderAt('/events/thanks')

    expect(screen.getByRole('heading', { level: 1, name: 'Thanksgiving at Fritz’s' })).toBeInTheDocument()
    expect(screen.getByText('November 2026 · Brooklyn')).toBeInTheDocument()
    expect(screen.getByText('Everyone under one roof.')).toBeInTheDocument()
    expect(screen.getByText('No photos or videos yet')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '‹ Events' })).toHaveAttribute('href', '/events?event=thanks')
  })

  it.each([
    { name: 'the newest, with only an older one', id: 'thanks', newer: null, older: 'Naomie is born · 2025' },
    { name: 'one in the middle, with both', id: 'naomie', newer: 'Thanksgiving at Fritz’s · 2026', older: 'Jean-Robert & Nadège’s wedding · 1984' },
    { name: 'the oldest, with only a newer one', id: 'wedding', newer: 'Naomie is born · 2025', older: null },
  ])('links to the events either side: $name', ({ id, newer, older }) => {
    renderAt(`/events/${id}`)

    const link = (label: string, title: string | null) =>
      title === null ? expect(screen.queryByRole('link', { name: new RegExp(`^${label}`) })).toBeNull() : expect(screen.getByRole('link', { name: `${label}${title}` })).toBeInTheDocument()
    link('‹ Newer', newer)
    link('Older ›', older)
  })

  it.each([
    { name: 'one with another beyond it', from: 'thanks', link: 'Older ›Naomie is born · 2025', to: 'Naomie is born' },
    { name: 'the newest, whose Newer link goes', from: 'naomie', link: '‹ NewerThanksgiving at Fritz’s · 2026', to: 'Thanksgiving at Fritz’s' },
    { name: 'the oldest, whose Older link goes', from: 'naomie', link: 'Older ›Jean-Robert & Nadège’s wedding · 1984', to: 'Jean-Robert & Nadège’s wedding' },
  ])('moves focus to the top of the next event: $name', ({ from, link, to }) => {
    renderAt(`/events/${from}`)
    const followed = screen.getByRole('link', { name: link })
    followed.focus()

    fireEvent.click(followed)

    expect(screen.getByRole('heading', { level: 1, name: to })).toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveFocus()
  })

  it('says so when the event isn’t there', () => {
    renderAt('/events/gone')

    expect(screen.getByText('This event isn’t in the album. It may have been removed.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
  })

  it('skips an event being removed, while its Undo still shows', () => {
    hideEvent('naomie')
    renderAt('/events/thanks')

    expect(screen.getByRole('link', { name: 'Older ›Jean-Robert & Nadège’s wedding · 1984' })).toBeInTheDocument()
  })

  it('leaves out the other events’ links when there are none', () => {
    hideEvent('naomie')
    hideEvent('wedding')
    renderAt('/events/thanks')

    expect(screen.queryByRole('navigation', { name: 'Other events' })).toBeNull()
  })

  it('opens from its chapter on Events', () => {
    const router = renderAt('/events?event=naomie')

    fireEvent.click(screen.getByRole('link', { name: 'Naomie is born' }))

    expect(router.state.location.pathname).toBe('/events/naomie')
    expect(screen.getByRole('heading', { level: 1, name: 'Naomie is born' })).toBeInTheDocument()
  })

  describe('its album', () => {
    it('shows the first photo as the cover, then one row of prints, then the rest on Show all', () => {
      renderAt('/events/thanks', { album: [1, 2, 3, 4, 5, 6, 7].map((n) => photo(n)) })

      expect(screen.getByRole('img', { name: 'Photo 1' })).toHaveAttribute('src', 'https://media.example.com/m1')
      expect(screen.queryByText('No photos or videos yet')).not.toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'Photos and videos · 7' })).toBeInTheDocument()
      expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Photo 2', 'Photo 3', 'Photo 4', 'Photo 5'])

      fireEvent.click(screen.getByRole('button', { name: 'Show all 7 photos' }))

      expect(screen.getAllByRole('listitem')).toHaveLength(6)
      expect(screen.queryByRole('button', { name: /Show all/ })).not.toBeInTheDocument()
    })

    it('ends an admin’s row with the dashed Add print, so it shows three photos', () => {
      renderAt('/events/thanks', { role: 'admin', album: [1, 2, 3, 4, 5, 6, 7].map((n) => photo(n)) })

      expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Photo 2', 'Photo 3', 'Photo 4', 'Add photos or videos'])
      expect(screen.queryByRole('button', { name: 'Add photos' })).not.toBeInTheDocument()
    })

    it('names everyone in the photos once, A–Z, linked to their profiles', () => {
      const [ana, bea, carl, dan, eve] = [person('p1', 'Ana'), person('p2', 'Bea'), person('p3', 'Carl'), person('p4', 'Dan'), person('p5', 'Eve')]
      renderAt('/events/thanks', { album: [photo(1, { people: [eve, bea] }), photo(2, { people: [bea, ana, carl] }), photo(3, { people: [dan] })] })

      const names = screen.getByText(/In these photos:/)
      expect(names).toHaveTextContent('In these photos: Ana Pluviose, Bea Pluviose, Carl Pluviose, Dan Pluviose and 1 more')
      expect(screen.getByRole('link', { name: 'Ana Pluviose' })).toHaveAttribute('href', '/people/p1')
      expect(screen.getByText('Bea, Ana, Carl')).toBeInTheDocument()
    })

    it('shows a member only the cover when it is the one photo', () => {
      renderAt('/events/thanks', { album: [photo(1)] })

      expect(screen.getByRole('img', { name: 'Photo 1' })).toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: /Photos and videos/ })).not.toBeInTheDocument()
    })

    it('shows a member no album section while there are no photos', () => {
      renderAt('/events/thanks')

      expect(screen.getByText('No photos or videos yet')).toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: /Photos and videos/ })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Add photos or videos' })).not.toBeInTheDocument()
    })

    it('gives an admin, in an empty album, the dashed print that opens the picker', () => {
      renderAt('/events/thanks', { role: 'admin' })
      const input = document.querySelector<HTMLInputElement>('input[type=file]')!
      const opened = vi.spyOn(input, 'click')

      fireEvent.click(screen.getByRole('button', { name: 'Add photos or videos' }))

      expect(opened).toHaveBeenCalled()
      expect(input).toHaveAttribute('accept', 'image/jpeg,image/png,image/webp')
    })

    it.each([
      { name: 'all added', files: ['a.jpg', 'b.jpg'], want: '2 photos added.' },
      { name: 'one added', files: ['a.jpg'], want: 'Photo added.' },
      { name: 'one that couldn’t be opened', files: ['a.jpg', 'broken.jpg'], want: 'One photo wasn’t added. One couldn’t be opened: try a JPEG or PNG.' },
    ])('adds the picked photos one after another: $name', async ({ files, want }) => {
      upload.mockResolvedValue(undefined)
      renderAt('/events/thanks', { role: 'admin' })
      const input = document.querySelector<HTMLInputElement>('input[type=file]')!

      fireEvent.change(input, { target: { files: files.map((f) => new File(['x'], f, { type: 'image/jpeg' })) } })

      await waitFor(() => expect(screen.getByRole('status', { name: '' })).toHaveTextContent(want))
      expect(upload.mock.calls.map(([event, p]) => [event, p.name])).toEqual(files.filter((f) => f !== 'broken.jpg').map((f) => ['thanks', f]))
    })

    it('stops adding, and says nothing, once someone else signs in', async () => {
      // The first photo goes in; someone else signs in before the second.
      upload.mockImplementation(async () => {
        session.generation++
      })
      renderAt('/events/thanks', { role: 'admin' })
      const input = document.querySelector<HTMLInputElement>('input[type=file]')!

      fireEvent.change(input, { target: { files: ['a.jpg', 'b.jpg'].map((f) => new File(['x'], f, { type: 'image/jpeg' })) } })

      await waitFor(() => expect(upload).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(screen.getByRole('button', { name: 'Add photos or videos' })).toBeEnabled())
      expect(screen.queryByText(/photos? (?:were|was|added\.)/i)).not.toBeInTheDocument()
    })

    it('stops adding once a photo finds the session ended', async () => {
      upload.mockRejectedValue(new ApiError(401, 'unauthorized', 'sign in'))
      renderAt('/events/thanks', { role: 'admin' })
      const input = document.querySelector<HTMLInputElement>('input[type=file]')!

      fireEvent.change(input, { target: { files: ['a.jpg', 'b.jpg'].map((f) => new File(['x'], f, { type: 'image/jpeg' })) } })

      await waitFor(() => expect(upload).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(screen.queryByText('Adding… 1 of 2')).not.toBeInTheDocument())
      expect(upload).toHaveBeenCalledTimes(1)
      expect(screen.queryByText(/photos? (?:were|was|added\.)/i)).not.toBeInTheDocument()
    })
  })

  describe('its viewer', () => {
    const three = () => [photo(1), photo(2, { people: [odile, naika] }), photo(3, { caption: null })]
    const viewer = () => screen.getByRole('dialog')

    it('opens a print full screen, with its caption and people, and moves along by arrow, key and thumbnail', async () => {
      const router = renderAt('/events/thanks', { album: three() })

      fireEvent.click(screen.getByRole('button', { name: 'Photo 2' }))

      expect(await screen.findByRole('dialog', { name: 'Thanksgiving at Fritz’s: photo 2 of 3' })).toBeInTheDocument()
      expect(router.state.location.search).toBe('?photo=m2')
      expect(screen.getAllByText('Photo 2').length).toBeGreaterThan(0)
      expect(screen.getByRole('link', { name: 'Odile Pluviose' })).toHaveAttribute('href', '/people/p1')
      expect(screen.getByRole('link', { name: 'Naïka Jean-Louis' })).toHaveAttribute('href', '/people/p2')

      fireEvent.click(screen.getByRole('button', { name: 'Next photo' }))
      expect(await screen.findByRole('dialog', { name: /photo 3 of 3$/ })).toBeInTheDocument()
      expect(screen.getByRole('img', { name: 'A photo from Thanksgiving at Fritz’s' })).toBeInTheDocument()

      fireEvent.keyDown(viewer(), { key: 'ArrowRight' })
      expect(await screen.findByRole('dialog', { name: /photo 1 of 3$/ })).toBeInTheDocument()

      const thumbs = within(screen.getByRole('list', { name: 'All photos' }))
      expect(thumbs.getByRole('button', { name: 'Photo 1' })).toHaveAttribute('aria-current', 'true')
      fireEvent.click(thumbs.getByRole('button', { name: 'Photo 3' }))
      expect(await screen.findByRole('dialog', { name: /photo 3 of 3$/ })).toBeInTheDocument()
    })

    it('closes on Close, back to the event page without the photo in its address', async () => {
      const router = renderAt('/events/thanks', { album: three() })
      fireEvent.click(screen.getByRole('button', { name: 'Photo 2' }))
      await screen.findByRole('dialog')

      fireEvent.click(screen.getByRole('button', { name: 'Close' }))

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(router.state.location.pathname).toBe('/events/thanks')
      expect(router.state.location.search).toBe('')
    })

    it('opens straight to the photo a link names, and closes onto its event', async () => {
      const router = renderAt('/events/thanks?photo=m3', { album: three() })

      expect(await screen.findByRole('dialog', { name: /photo 3 of 3$/ })).toBeInTheDocument()
      fireEvent.keyDown(viewer(), { key: 'Escape' })

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(router.state.location.pathname).toBe('/events/thanks')
      expect(router.state.location.search).toBe('')
    })

    it('gives a member nothing to edit', async () => {
      renderAt('/events/thanks?photo=m2', { album: three() })

      await screen.findByRole('dialog')
      expect(screen.queryByRole('button', { name: 'Edit caption and people' })).not.toBeInTheDocument()
    })

    it('lets an admin change the caption and who is in it', async () => {
      update.mockResolvedValue({ ...photo(2), caption: 'Grann and the cake', people: [naika, mackenson] })
      renderAt('/events/thanks?photo=m2', { role: 'admin', album: three() })
      fireEvent.click(await screen.findByRole('button', { name: 'Edit caption and people' }))

      fireEvent.change(screen.getByLabelText('Caption'), { target: { value: '  Grann and the cake ' } })
      fireEvent.click(screen.getByRole('button', { name: 'Remove Odile Pluviose' }))
      fireEvent.change(screen.getByLabelText('Who’s in this photo'), { target: { value: 'Mack' } })
      fireEvent.click(screen.getByRole('button', { name: 'Mackenson Jean-Louis' }))
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))

      await waitFor(() => expect(screen.queryByRole('heading', { name: 'Edit photo' })).not.toBeInTheDocument())
      expect(update).toHaveBeenCalledWith('m2', { caption: 'Grann and the cake', person_ids: ['p2', 'p3'] })
      expect(within(viewer()).getByText('Grann and the cake')).toBeInTheDocument()
      expect(within(viewer()).getByRole('link', { name: 'Mackenson Jean-Louis' })).toBeInTheDocument()
    })

    it('clears the caption when an admin empties it', async () => {
      update.mockResolvedValue({ ...photo(2), caption: null, people: [] })
      renderAt('/events/thanks?photo=m2', { role: 'admin', album: three() })
      fireEvent.click(await screen.findByRole('button', { name: 'Edit caption and people' }))

      fireEvent.change(screen.getByLabelText('Caption'), { target: { value: '   ' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))

      await waitFor(() => expect(update).toHaveBeenCalledWith('m2', { caption: null }))
    })

    it('keeps the panel open and says why when a save is refused', async () => {
      update.mockRejectedValue(new ApiError(400, 'validation_error', 'unknown person'))
      renderAt('/events/thanks?photo=m2', { role: 'admin', album: three() })
      fireEvent.click(await screen.findByRole('button', { name: 'Edit caption and people' }))
      fireEvent.change(screen.getByLabelText('Caption'), { target: { value: 'Grann' } })

      fireEvent.click(screen.getByRole('button', { name: 'Save' }))

      expect(await screen.findByRole('alert')).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'Edit photo' })).toBeInTheDocument()
    })

    it('lets an admin delete a photo once they confirm, then shows the next', async () => {
      remove.mockResolvedValue(undefined)
      const router = renderAt('/events/thanks?photo=m2', { role: 'admin', album: three() })
      fireEvent.click(await screen.findByRole('button', { name: 'Edit caption and people' }))

      fireEvent.click(screen.getByRole('button', { name: 'Delete this photo' }))
      expect(remove).not.toHaveBeenCalled()
      fireEvent.click(await screen.findByRole('button', { name: 'Yes, delete' }))

      await waitFor(() => expect(router.state.location.search).toBe('?photo=m3'))
      expect(remove).toHaveBeenCalledWith('m2')
      expect(await screen.findByRole('dialog', { name: /photo 2 of 2$/ })).toBeInTheDocument()
    })

    it('opens a link to a photo no longer in the album onto the event, and says so', async () => {
      const router = renderAt('/events/thanks?photo=gone', { album: three() })

      expect(await screen.findByText('That photo isn’t in this album any more.')).toBeInTheDocument()
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(router.state.location.search).toBe('')
    })

    it('keeps an admin on the photo being edited: no moving along, and Esc closes only the panel', async () => {
      renderAt('/events/thanks?photo=m2', { role: 'admin', album: three() })
      fireEvent.click(await screen.findByRole('button', { name: 'Edit caption and people' }))

      expect(screen.queryByRole('button', { name: 'Next photo' })).not.toBeInTheDocument()
      expect(screen.queryByRole('list', { name: 'All photos' })).not.toBeInTheDocument()
      fireEvent.keyDown(viewer(), { key: 'ArrowRight' })
      expect(screen.getByRole('dialog', { name: /photo 2 of 3$/ })).toBeInTheDocument()

      fireEvent.keyDown(screen.getByLabelText('Caption'), { key: 'Escape' })

      await waitFor(() => expect(screen.queryByRole('heading', { name: 'Edit photo' })).not.toBeInTheDocument())
      expect(screen.getByRole('dialog', { name: /photo 2 of 3$/ })).toBeInTheDocument()
    })

    it('doesn’t reopen the edit panel on a photo closed while editing', async () => {
      renderAt('/events/thanks', { role: 'admin', album: three() })
      fireEvent.click(screen.getByRole('button', { name: 'Photo 2' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Edit caption and people' }))

      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      fireEvent.click(screen.getByRole('button', { name: 'Photo 2' }))

      await screen.findByRole('dialog')
      expect(screen.queryByRole('heading', { name: 'Edit photo' })).not.toBeInTheDocument()
    })

    it('leaves a video’s arrow keys to the video', async () => {
      renderAt('/events/thanks?photo=m2', { album: [photo(1), photo(2, { kind: 'video', caption: 'The toast' }), photo(3)] })
      await screen.findByRole('dialog')

      fireEvent.keyDown(within(viewer()).getByLabelText('The toast'), { key: 'ArrowRight' })

      expect(screen.getByRole('dialog', { name: /photo 2 of 3$/ })).toBeInTheDocument()
    })

    it('leaves a photo another admin deleted, and says so', async () => {
      const router = renderAt('/events/thanks?photo=m2', { album: three() })
      await screen.findByRole('dialog')

      act(() => client.setQueryData(mediaKeys.album('thanks'), [photo(1), photo(3)]))

      expect(await screen.findByText('That photo was just deleted.')).toBeInTheDocument()
      await waitFor(() => expect(router.state.location.search).toBe(''))
    })

    it('keeps the album’s link age when a save changes only words', async () => {
      update.mockResolvedValue({ ...photo(2), caption: 'Grann', people: [] })
      renderAt('/events/thanks?photo=m2', { role: 'admin', album: three() })
      const before = client.getQueryState(mediaKeys.album('thanks'))!.dataUpdatedAt
      fireEvent.click(await screen.findByRole('button', { name: 'Edit caption and people' }))
      fireEvent.change(screen.getByLabelText('Caption'), { target: { value: 'Grann' } })

      fireEvent.click(screen.getByRole('button', { name: 'Save' }))

      await waitFor(() => expect(within(viewer()).getByText('Grann')).toBeInTheDocument())
      expect(client.getQueryState(mediaKeys.album('thanks'))!.dataUpdatedAt).toBe(before)
    })

    it('leaves the screen alone when a delete finishes after the viewer was closed', async () => {
      let finish = () => {}
      remove.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)))
      const router = renderAt('/events/thanks', { role: 'admin', album: three() })
      fireEvent.click(screen.getByRole('button', { name: 'Photo 2' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Edit caption and people' }))
      fireEvent.click(screen.getByRole('button', { name: 'Delete this photo' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Yes, delete' }))

      await act(() => router.navigate(-1))
      await act(async () => finish())

      await waitFor(() => expect(client.getQueryData<AlbumItem[]>(mediaKeys.album('thanks'))?.map((i) => i.id)).toEqual(['m1', 'm3']))
      expect(router.state.location.pathname).toBe('/events/thanks')
      expect(router.state.location.search).toBe('')
      expect(screen.queryByRole('dialog', { name: /photo/ })).not.toBeInTheDocument()
    })

    it('reads the album again before calling a linked photo missing, and opens it if it was only new', async () => {
      server.album = [...three(), photo(4)]
      renderAt('/events/thanks?photo=m4', { album: three() })

      expect(await screen.findByRole('dialog', { name: /photo 4 of 4$/ })).toBeInTheDocument()
    })

    it('keeps the link when the album can’t be read again', async () => {
      const media = await import('../../api/media')
      vi.spyOn(media, 'getAlbum').mockRejectedValueOnce(new ApiError(500, 'internal', 'down'))
      server.album = null
      const router = renderAt('/events/thanks?photo=m9', { album: three() })

      await waitFor(() => expect(client.getQueryState(mediaKeys.album('thanks'))?.status).toBe('error'))
      expect(router.state.location.search).toBe('?photo=m9')
      expect(screen.queryByText('That photo isn’t in this album any more.')).not.toBeInTheDocument()
    })

    it('sends only what the admin changed, and nothing when nothing did', async () => {
      update.mockResolvedValue({ ...photo(2), people: [naika] })
      renderAt('/events/thanks?photo=m2', { role: 'admin', album: three() })
      fireEvent.click(await screen.findByRole('button', { name: 'Edit caption and people' }))
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(screen.queryByRole('heading', { name: 'Edit photo' })).not.toBeInTheDocument())
      expect(update).not.toHaveBeenCalled()

      fireEvent.click(screen.getByRole('button', { name: 'Edit caption and people' }))
      fireEvent.click(screen.getByRole('button', { name: 'Remove Odile Pluviose' }))
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))

      await waitFor(() => expect(update).toHaveBeenCalledWith('m2', { person_ids: ['p2'] }))
    })

    it('holds the fields while saving, and moves focus into the panel and back', async () => {
      let finish: (value: unknown) => void = () => {}
      update.mockReturnValue(new Promise((resolve) => (finish = resolve)))
      renderAt('/events/thanks?photo=m2', { role: 'admin', album: three() })
      const edit = await screen.findByRole('button', { name: 'Edit caption and people' })
      fireEvent.click(edit)

      expect(screen.getByLabelText('Caption')).toHaveFocus()
      expect(screen.getByRole('button', { name: 'Close' }).closest('[inert]')).not.toBeNull()
      fireEvent.change(screen.getByLabelText('Caption'), { target: { value: 'Grann' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(screen.getByLabelText('Caption')).toBeDisabled())
      expect(screen.getByRole('button', { name: 'Remove Odile Pluviose' })).toBeDisabled()

      await act(async () => finish({ ...photo(2), caption: 'Grann' }))

      await waitFor(() => expect(screen.getByRole('button', { name: 'Edit caption and people' })).toHaveFocus())
    })

    it('sends only what changed since the panel opened, even after the album is read again', async () => {
      update.mockResolvedValue({ ...photo(2), caption: 'Grann', people: [naika] })
      renderAt('/events/thanks?photo=m2', { role: 'admin', album: three() })
      fireEvent.click(await screen.findByRole('button', { name: 'Edit caption and people' }))

      act(() => client.setQueryData(mediaKeys.album('thanks'), [photo(1), photo(2, { caption: 'Grann', people: [odile, naika] }), photo(3)]))
      expect(await within(viewer()).findByText('Grann')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Remove Odile Pluviose' }))
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))

      await waitFor(() => expect(update).toHaveBeenCalledWith('m2', { person_ids: ['p2'] }))
    })

    it('says nothing of a linked photo once the event has been left', async () => {
      let answer: (album: AlbumItem[]) => void = () => {}
      const media = await import('../../api/media')
      vi.spyOn(media, 'getAlbum').mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      const router = renderAt('/events/thanks?photo=m9', { album: three() })

      await act(() => router.navigate('/events'))
      await act(async () => answer(three()))

      expect(screen.queryByText('That photo isn’t in this album any more.')).not.toBeInTheDocument()
      expect(router.state.location.pathname).toBe('/events')
    })

    it('reads the album again after a save that stopped a read under way', async () => {
      update.mockResolvedValue({ ...photo(2), caption: 'Grann' })
      const media = await import('../../api/media')
      const read = vi.spyOn(media, 'getAlbum')
      read.mockReturnValueOnce(new Promise(() => {}))
      renderAt('/events/thanks?photo=m2', { role: 'admin', album: three() })
      fireEvent.click(await screen.findByRole('button', { name: 'Edit caption and people' }))
      void client.refetchQueries({ queryKey: mediaKeys.album('thanks') })
      await waitFor(() => expect(read).toHaveBeenCalledTimes(1))

      fireEvent.change(screen.getByLabelText('Caption'), { target: { value: 'Grann' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))

      await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
      read.mockRestore()
    })
  })
})
