import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Person } from '../../api/persons'
import { photoSize, squarePhoto } from '../../lib/squarePhoto'
import { Toaster } from '../Toaster/Toaster'
import { PhotoButton } from './PhotoButton'

vi.mock('../../lib/squarePhoto', () => ({ squarePhoto: vi.fn(), photoSize: vi.fn() }))

const maya: Person = {
  id: 'maya',
  first_name: 'Maya',
  middle_name: null,
  last_name: 'Pluviose',
  nickname: null,
  maiden_name: null,
  birth_place: null,
  gender: null,
  birth_date: null,
  birth_date_precision: null,
  death_date: null,
  death_date_precision: null,
  is_deceased: false,
  bio: null,
  avatar_media_id: null,
}

const bucketURL = 'https://media.example.com/media/2026/m1/original.jpg?sig'
const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }))
const saving = {
  'POST /api/persons/maya/avatar/upload-url': () => json(201, { media_id: 'm1', url: bucketURL, headers: { 'Content-Type': 'image/jpeg' } }),
  [`PUT ${bucketURL}`]: () => Promise.resolve(new Response(null, { status: 200 })),
  'PUT /api/persons/maya/avatar': () => Promise.resolve(new Response(null, { status: 204 })),
  'GET /api/media/m1/url?variant=display': () => json(200, { url: 'https://media.example.com/m1?sig' }),
}

function renderButton(person: Person, answers: Record<string, () => Promise<Response>>) {
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    const answer = answers[`${init?.method ?? 'GET'} ${url}`]
    return answer ? answer() : json(404, { error: { code: 'not_found', message: 'x' } })
  })
  vi.stubGlobal('fetch', fetch)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <Toaster>
        <PhotoButton person={person} mine />
      </Toaster>
    </QueryClientProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Change your photo' }))
  return fetch
}

const dialog = () => within(screen.getByRole('dialog', { name: 'Your photo' }))

function pick(name = 'me.jpg') {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
  fireEvent.change(input, { target: { files: [new File(['raw'], name, { type: 'image/jpeg' })] } })
}

beforeEach(() => {
  vi.mocked(photoSize).mockResolvedValue({ width: 1000, height: 500 })
  vi.mocked(squarePhoto).mockResolvedValue({ picture: new Blob(['square'], { type: 'image/jpeg' }), side: 512 })
  URL.createObjectURL = vi.fn(() => 'blob:preview')
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('PhotoDialog', () => {
  it('opens on the current picture, and the file chooser only from Choose a photo', () => {
    const chooser = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    renderButton(maya, {})

    expect(chooser).not.toHaveBeenCalled()
    expect(dialog().queryByRole('button', { name: 'Remove photo' })).not.toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: 'Choose a photo' }))

    expect(chooser).toHaveBeenCalledOnce()
    chooser.mockRestore()
  })

  it('saves the photo where it was dragged and zoomed to, then closes', async () => {
    const fetch = renderButton(maya, saving)

    pick()
    const photo = await dialog().findByRole('img', { name: 'Your new photo' })
    expect(photo).toHaveAttribute('src', 'blob:preview')
    fireEvent.change(dialog().getByRole('slider', { name: 'Zoom' }), { target: { value: '2' } })
    const stage = photo.parentElement!
    fireEvent.pointerDown(stage, { pointerId: 1, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(stage, { pointerId: 1, clientX: 156, clientY: 72 })
    fireEvent.pointerUp(stage, { pointerId: 1 })
    fireEvent.click(dialog().getByRole('button', { name: 'Use this photo' }))

    expect(await screen.findByText('Photo saved.')).toBeInTheDocument()
    expect(squarePhoto).toHaveBeenCalledWith(expect.any(File), { zoom: 2, x: 0.2, y: -0.1 })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    const calls = fetch.mock.calls.map(([url, init]) => [`${init?.method ?? 'GET'} ${url}`, init?.body])
    expect(calls[0]).toEqual(['POST /api/persons/maya/avatar/upload-url', JSON.stringify({ mime_type: 'image/jpeg', size_bytes: 6 })])
    expect(calls[1]![0]).toBe(`PUT ${bucketURL}`)
    expect(calls[2]).toEqual(['PUT /api/persons/maya/avatar', JSON.stringify({ media_id: 'm1', width: 512, height: 512 })])
    // The button shows the new picture even though the person it was given wasn't read again.
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/media/m1/url?variant=display', expect.anything()))
  })

  it('moves the photo any way at the smallest zoom, until its centre reaches the circle’s edge', async () => {
    renderButton(maya, saving)
    pick()
    const stage = (await dialog().findByRole('img', { name: 'Your new photo' })).parentElement!

    fireEvent.pointerDown(stage, { pointerId: 1, clientX: 0, clientY: 0 })
    fireEvent.pointerMove(stage, { pointerId: 1, clientX: 5000, clientY: 5000 })
    fireEvent.pointerUp(stage, { pointerId: 1 })
    fireEvent.click(dialog().getByRole('button', { name: 'Use this photo' }))

    // 1000 × 500 at zoom 1: two circles wide and one high, so a circle's width of room across, half of one up and down.
    await vi.waitFor(() => expect(squarePhoto).toHaveBeenCalledWith(expect.any(File), { zoom: 1, x: 1, y: 0.5 }))
  })

  it('keeps the dialog open with the reason when the bucket refuses the upload', async () => {
    renderButton(maya, { ...saving, [`PUT ${bucketURL}`]: () => Promise.resolve(new Response(null, { status: 403 })) })

    pick()
    fireEvent.click(await dialog().findByRole('button', { name: 'Use this photo' }))

    expect(await dialog().findByText(/^The photo wasn’t saved\./)).toBeInTheDocument()
    expect(dialog().getByRole('button', { name: 'Use this photo' })).toBeEnabled()
  })

  it('says so when the browser can’t open the photo', async () => {
    vi.mocked(photoSize).mockRejectedValue(new Error('decode'))
    renderButton(maya, {})

    pick()

    expect(await dialog().findByText('That photo couldn’t be opened. Try a JPEG or PNG.')).toBeInTheDocument()
    expect(dialog().getByRole('button', { name: 'Choose a photo' })).toBeInTheDocument()
  })

  it('keeps the latest pick when an older photo takes longer to open', async () => {
    let finishOlder: (size: { width: number; height: number }) => void = () => {}
    vi.mocked(photoSize)
      .mockReturnValueOnce(new Promise((resolve) => (finishOlder = resolve)))
      .mockResolvedValueOnce({ width: 400, height: 400 })
    vi.mocked(URL.createObjectURL).mockImplementation((file) => `blob:${(file as File).name}`)
    renderButton(maya, {})

    pick('older.jpg')
    pick('newer.jpg')
    expect(await dialog().findByRole('img', { name: 'Your new photo' })).toHaveAttribute('src', 'blob:newer.jpg')
    finishOlder({ width: 800, height: 600 })

    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(dialog().getByRole('img', { name: 'Your new photo' })).toHaveAttribute('src', 'blob:newer.jpg')
  })

  it('removes the picture once asked again in the dialog', async () => {
    const fetch = renderButton(
      { ...maya, avatar_media_id: 'm1' },
      {
        'GET /api/media/m1/url?variant=display': () => json(200, { url: 'https://media.example.com/m1?sig' }),
        'DELETE /api/persons/maya/avatar': () => Promise.resolve(new Response(null, { status: 204 })),
      },
    )

    fireEvent.click(dialog().getByRole('button', { name: 'Remove photo' }))
    expect(dialog().getByText('Remove your photo? The initials show again in its place.')).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: 'Yes, remove' }))

    expect(await screen.findByText('Photo removed.')).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith('/api/persons/maya/avatar', expect.objectContaining({ method: 'DELETE' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the picture when Remove is taken back', () => {
    renderButton({ ...maya, avatar_media_id: 'm1' }, {})

    fireEvent.click(dialog().getByRole('button', { name: 'Remove photo' }))
    fireEvent.click(dialog().getByRole('button', { name: 'Keep it' }))

    expect(dialog().getByRole('button', { name: 'Choose a new photo' })).toBeInTheDocument()
  })
})
