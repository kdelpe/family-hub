import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { authKeys } from '../../api/auth'
import { type Story, storyKeys } from '../../api/stories'
import { treeKeys } from '../../api/tree'
import { AddStory } from './AddStory'

const person = (id: string, first_name: string, gender: string) => ({ id, first_name, last_name: 'Pluviose', side: 'first', gender, is_deceased: false, bio_excerpt: null })
const tree = {
  persons: [person('maya', 'Maya', 'female'), person('jr', 'Jean-Robert', 'male'), { ...person('jo', 'Joseph', 'male'), nickname: 'Tonton Jo' }],
  relationships: [{ id: 'r1', type: 'parent_child', subtype: 'biological', parent_id: 'jr', child_id: 'maya' }],
}

const draft: Story = {
  id: 'brooklyn',
  title: 'How we came to Brooklyn',
  status: 'draft',
  consent_confirmed: false,
  teller: { id: 'jr', first_name: 'Jean-Robert', last_name: 'Pluviose', nickname: null },
  recorded_on: '2026-10-01',
  recorded_on_precision: 'month',
  place: 'Nadège’s kitchen',
  summary: null,
  language: 'mixed',
  chapters: [{ at: 495, title: 'The night we left' }],
  transcript: [
    { at: 0, text: 'We lived two streets from the market.' },
    { at: 495, text: 'Papa had gone ahead to New York.' },
  ],
  topics: ['Moving & immigration'],
  people: [],
  other_people: ['Père Antoine'],
  featured: false,
  created_by: 'u1',
  created_at: '2026-11-26T10:00:00Z',
  revision: '4-ab',
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>
let fetch: ReturnType<typeof vi.fn<Fetch>>
// What the fake server holds for the story being edited.
let served: Story

function renderGuide(path = '/stories/new', role = 'admin', stories: Story[] = []) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(authKeys.me, { id: 'u1', email: 'maya.pluviose@example.com', role, person_id: 'maya' })
  client.setQueryData(treeKeys.all, tree)
  client.setQueryData(storyKeys.published, [])
  for (const s of stories) {
    client.setQueryData(storyKeys.one(s.id), s)
    served = s
  }
  const routes = [
    { path: '/stories/new', element: <AddStory /> },
    { path: '/stories/:id/edit', element: <AddStory /> },
    { path: '/stories/:id', element: <p>Story page</p> },
  ]
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </QueryClientProvider>,
  )
}

const sent = (method: string) => fetch.mock.calls.filter(([, init]) => init?.method === method).map(([url, init]) => ({ url, body: JSON.parse(init!.body as string) }))
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  served = draft
  fetch = vi.fn<Fetch>(async (url, init) => {
    const id = url.match(/^\/api\/stories\/([^/?]+)$/)?.[1] ?? 'new'
    if (!init?.method || init.method === 'GET') {
      if (url.startsWith('/api/stories?') || url === '/api/stories') {
        return Response.json({ stories: [] })
      }
      return id === 'brooklyn' ? Response.json(served) : Response.json({ error: { code: 'not_found', message: 'not found' } }, { status: 404 })
    }
    const body = JSON.parse(init.body as string)
    return Response.json({ ...served, id, ...body, status: body.status ?? (id === 'new' ? 'draft' : served.status) }, { status: init.method === 'POST' ? 201 : 200 })
  })
  vi.stubGlobal('fetch', fetch)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AddStory', () => {
  it('walks from the storyteller to publishing, saving it and then sharing it', async () => {
    renderGuide()

    fireEvent.change(screen.getByRole('searchbox', { name: 'Find the Storyteller' }), { target: { value: 'jean' } })
    fireEvent.click(screen.getByRole('button', { name: /Jean-Robert Pluviose/ }))
    next()
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: '  How we came to Brooklyn ' } })
    fireEvent.change(screen.getByRole('textbox', { name: /Where was it recorded/ }), { target: { value: 'Nadège’s kitchen' } })
    fireEvent.click(screen.getByRole('button', { name: 'Year' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Year' }), { target: { value: '2026' } })
    fireEvent.click(screen.getByRole('button', { name: 'Moving & immigration' }))
    fireEvent.change(screen.getByRole('searchbox', { name: /People in this story/ }), { target: { value: 'tonton jo' } })
    expect(screen.queryByRole('button', { name: /not in the tree/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Joseph Pluviose “Tonton Jo”' }))
    expect(within(screen.getByRole('list', { name: 'People in this story' })).getByText(/Joseph Pluviose “Tonton Jo”/)).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: /People in this story/ }), { target: { value: 'Père Antoine' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add “Père Antoine” (not in the tree)' }))
    next()
    fireEvent.click(screen.getByRole('button', { name: 'A mix' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Transcript' }), { target: { value: 'We lived in Jacmel.\n8:15 Papa had gone ahead.\nThe letter came.' } })
    fireEvent.click(screen.getByRole('button', { name: '+ Add a chapter' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Chapter 1 starts at' }), { target: { value: '8:15' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Chapter 1 title' }), { target: { value: 'The night we left' } })

    const preview = within(screen.getByRole('region', { name: 'As it will show' }))
    expect(preview.getByText('As it will show · 3 lines')).toBeInTheDocument()
    expect(preview.getByText('The night we left')).toBeInTheDocument()
    expect(preview.getAllByText('8:15')).toHaveLength(2)

    next()
    const publish = screen.getByRole('button', { name: 'Publish story' })
    expect(publish).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox', { name: /Jean-Robert agreed to share this recording/ }))
    fireEvent.click(publish)

    expect(await screen.findByRole('heading', { name: 'Shared with the family' })).toBeInTheDocument()
    expect(sent('POST')).toEqual([
      {
        url: '/api/stories',
        body: {
          title: 'How we came to Brooklyn',
          teller_id: 'jr',
          consent_confirmed: true,
          recorded_on: '2026',
          recorded_on_precision: 'year',
          place: 'Nadège’s kitchen',
          summary: null,
          language: 'mixed',
          chapters: [{ at: 495, title: 'The night we left' }],
          transcript: [
            { at: 0, text: 'We lived in Jacmel.' },
            { at: 495, text: 'Papa had gone ahead.' },
            { at: 495, text: 'The letter came.' },
          ],
          topics: ['Moving & immigration'],
          person_ids: ['jo'],
          other_people: ['Père Antoine'],
        },
      },
    ])
    // Published only if still as created.
    expect(sent('PATCH')).toEqual([{ url: '/api/stories/new', body: { status: 'published', if_revision: '4-ab' } }])
    expect(screen.getByRole('link', { name: 'View the story' })).toHaveAttribute('href', '/stories/new')
  })

  it('saves a draft from any step, without consent', async () => {
    renderGuide()
    next()
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'The band bus' } })

    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }))

    expect(await screen.findByRole('heading', { name: 'Saved as a draft' })).toBeInTheDocument()
    expect(sent('POST')[0]!.body).toMatchObject({ title: 'The band bus', teller_id: null, consent_confirmed: false, recorded_on: null })
    expect(sent('PATCH')).toEqual([])
    // Focus moves from the button that saved it, now gone, to what was done.
    expect(screen.getByRole('heading', { name: 'Saved as a draft' })).toHaveFocus()
  })

  it('names a transcript line too long to save', () => {
    renderGuide()
    fireEvent.click(screen.getByRole('button', { name: /Details/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'The band bus' } })
    fireEvent.click(screen.getByRole('button', { name: /Transcript/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Transcript' }), { target: { value: `Short.\n${'a'.repeat(5001)}` } })

    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Line 2 of the transcript is over 5,000 characters.')
    expect(sent('POST')).toEqual([])
  })

  it('says what stops it saving, and sends nothing', () => {
    renderGuide()
    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Give the story a title on Details.')
    // It opens the step to fix.
    expect(screen.getByRole('textbox', { name: 'Title' })).toBeInTheDocument()

    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'The band bus' } })
    fireEvent.click(screen.getByRole('button', { name: /Transcript/ }))
    fireEvent.click(screen.getByRole('button', { name: '+ Add a chapter' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Chapter 1 starts at' }), { target: { value: 'soon' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Give chapter 1 a time like 8:15 and a title on Transcript, or remove it.')
    expect([...sent('POST'), ...sent('PATCH')]).toEqual([])
  })

  it('reopens a draft with what it has, and saves the changes to it', async () => {
    renderGuide('/stories/brooklyn/edit', 'admin', [draft])

    expect(screen.getByRole('heading', { level: 1, name: 'Edit story' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /Jean-Robert Pluviose/ })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: /Details/ }))
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('How we came to Brooklyn')
    expect(screen.getByRole('combobox', { name: 'Month' })).toHaveValue('10')
    fireEvent.click(screen.getByRole('button', { name: /Transcript/ }))
    expect(screen.getByRole('textbox', { name: 'Transcript' })).toHaveValue('0:00 We lived two streets from the market.\n8:15 Papa had gone ahead to New York.')
    expect(screen.getByRole('textbox', { name: 'Chapter 1 starts at' })).toHaveValue('8:15')

    fireEvent.click(screen.getByRole('button', { name: /Details/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'How we came to Flatbush' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }))

    expect(await screen.findByRole('heading', { name: 'Saved as a draft' })).toBeInTheDocument()
    expect(sent('POST')).toEqual([])
    // Only what changed: a teller, a tagged person or a transcript line the form can't show exactly isn't resent.
    expect(sent('PATCH')).toEqual([{ url: '/api/stories/brooklyn', body: { title: 'How we came to Flatbush', if_revision: '4-ab' } }])
  })

  it('sends the date with its precision, even when only one changed', async () => {
    renderGuide('/stories/brooklyn/edit', 'admin', [{ ...draft, recorded_on: '1965-01-01', recorded_on_precision: 'year' }])
    await screen.findByRole('button', { name: /Jean-Robert Pluviose/ })
    fireEvent.click(screen.getByRole('button', { name: /Details/ }))
    fireEvent.click(screen.getByRole('button', { name: 'About' }))

    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }))

    expect(await screen.findByRole('heading', { name: 'Saved as a draft' })).toBeInTheDocument()
    expect(sent('PATCH')[0]!.body).toEqual({ recorded_on: '1965', recorded_on_precision: 'circa', if_revision: '4-ab' })
  })

  it('keeps the breaks in a line left as it was', async () => {
    const verses = { ...draft, transcript: [{ at: 0, text: 'Verse one\nVerse two' }, { at: 60, text: 'Typo hree.' }] }
    renderGuide('/stories/brooklyn/edit', 'admin', [verses])
    await screen.findByRole('button', { name: /Jean-Robert Pluviose/ })
    fireEvent.click(screen.getByRole('button', { name: /Transcript/ }))
    const box = screen.getByRole('textbox', { name: 'Transcript' })
    expect(box).toHaveValue('0:00 Verse one Verse two\n1:00 Typo hree.')
    // The first line's time corrected too: its words, and so its breaks, are the same.
    fireEvent.change(box, { target: { value: '0:02 Verse one Verse two\n1:00 Typo three.' } })

    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }))

    expect(await screen.findByRole('heading', { name: 'Saved as a draft' })).toBeInTheDocument()
    expect(sent('PATCH')[0]!.body.transcript).toEqual([
      { at: 2, text: 'Verse one\nVerse two' },
      { at: 60, text: 'Typo three.' },
    ])
  })

  it('says when someone else has changed the story meanwhile', async () => {
    renderGuide('/stories/brooklyn/edit', 'admin', [draft])
    await screen.findByRole('button', { name: /Jean-Robert Pluviose/ })
    fetch.mockImplementation(async (url, init) =>
      init?.method === 'PATCH'
        ? Response.json({ error: { code: 'conflict', message: 'story changed: someone has shared it or taken it back to a draft' } }, { status: 409 })
        : Response.json(url.includes('?') || url === '/api/stories' ? { stories: [] } : draft),
    )
    fireEvent.click(screen.getByRole('button', { name: /Details/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Flatbush' } })

    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Someone has changed this story since you opened it.')
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Flatbush')
  })

  it('saves changes to a shared story without taking it back to a draft', async () => {
    renderGuide('/stories/brooklyn/edit', 'admin', [{ ...draft, status: 'published', consent_confirmed: true }])
    await screen.findByRole('button', { name: /Jean-Robert Pluviose/ })
    fireEvent.click(screen.getByRole('button', { name: /Details/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Flatbush' } })

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByRole('heading', { name: 'Shared with the family' })).toBeInTheDocument()
    expect(sent('PATCH')).toEqual([{ url: '/api/stories/brooklyn', body: { title: 'Flatbush', if_revision: '4-ab' } }])
  })

  it('sends nothing when nothing changed, so no one else’s copy goes stale', async () => {
    renderGuide('/stories/brooklyn/edit', 'admin', [{ ...draft, status: 'published', consent_confirmed: true }])
    await screen.findByRole('button', { name: /Jean-Robert Pluviose/ })

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByRole('heading', { name: 'Shared with the family' })).toBeInTheDocument()
    expect(sent('PATCH')).toEqual([])
  })

  it('asks for consent again when the storyteller changes', async () => {
    renderGuide('/stories/brooklyn/edit', 'admin', [{ ...draft, consent_confirmed: true }])
    fireEvent.click(await screen.findByRole('button', { name: /Joseph Pluviose/ }))
    fireEvent.click(screen.getByRole('button', { name: /Share/ }))

    expect(screen.getByRole('checkbox', { name: /Joseph agreed/ })).not.toBeChecked()
    // A draft reopens to be saved as a draft.
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: /Publish to the family/ }))
    expect(screen.getByRole('button', { name: 'Publish story' })).toBeDisabled()
  })

  it('keeps a shared story from being saved without its storyteller’s agreement', async () => {
    renderGuide('/stories/brooklyn/edit', 'admin', [{ ...draft, status: 'published', consent_confirmed: true }])
    fireEvent.click(await screen.findByRole('button', { name: /Joseph Pluviose/ }))

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(screen.getByRole('alert')).toHaveTextContent('A shared story needs its storyteller’s agreement.')
    expect(screen.getByRole('checkbox', { name: /Joseph agreed/ })).not.toBeChecked()
    expect(sent('PATCH')).toEqual([])
  })

  it('keeps a shared story from losing its storyteller', async () => {
    renderGuide('/stories/brooklyn/edit', 'admin', [{ ...draft, status: 'published', consent_confirmed: true }])
    fireEvent.click(await screen.findByRole('button', { name: /Jean-Robert Pluviose/ }))
    fireEvent.click(screen.getByRole('button', { name: /Share/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /The storyteller agreed/ }))

    fireEvent.click(screen.getAllByRole('button', { name: 'Save changes' }).at(-1)!)

    expect(screen.getByRole('alert')).toHaveTextContent('Pick who is telling it on Storyteller before sharing it.')
    expect(sent('PATCH')).toEqual([])
  })

  it('refuses two chapters at the same time', () => {
    renderGuide()
    fireEvent.click(screen.getByRole('button', { name: /Details/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'The band bus' } })
    fireEvent.click(screen.getByRole('button', { name: /Transcript/ }))
    for (const [i, title] of ['Leaving', 'Arriving'].entries()) {
      fireEvent.click(screen.getByRole('button', { name: '+ Add a chapter' }))
      fireEvent.change(screen.getByRole('textbox', { name: `Chapter ${i + 1} starts at` }), { target: { value: '8:15' } })
      fireEvent.change(screen.getByRole('textbox', { name: `Chapter ${i + 1} title` }), { target: { value: title } })
    }

    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Two chapters start at the same time.')
    expect(sent('POST')).toEqual([])
  })

  it('won’t share a story without a storyteller', () => {
    renderGuide()
    fireEvent.click(screen.getByRole('button', { name: /Details/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'The band bus' } })
    fireEvent.click(screen.getByRole('button', { name: /Share/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /The storyteller agreed/ }))

    fireEvent.click(screen.getByRole('button', { name: 'Publish story' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Pick who is telling it on Storyteller before sharing it.')
    expect(screen.getByRole('group', { name: 'Storyteller' })).toBeInTheDocument()
    expect(sent('POST')).toEqual([])
  })

  it('is for admins only, for now', () => {
    renderGuide('/stories/new', 'member')

    expect(screen.getByText('Only admins can add stories for now.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
  })
})
