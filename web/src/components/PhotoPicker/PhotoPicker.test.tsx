import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Person } from '../../api/persons'
import { squarePhoto } from '../../lib/squarePhoto'
import { PhotoPicker } from './PhotoPicker'

vi.mock('../../lib/squarePhoto', () => ({ squarePhoto: vi.fn() }))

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

function renderPicker(person: Person, answers: Record<string, () => Promise<Response>>) {
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    const answer = answers[`${init?.method ?? 'GET'} ${url}`]
    return answer ? answer() : json(404, { error: { code: 'not_found', message: 'x' } })
  })
  vi.stubGlobal('fetch', fetch)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <PhotoPicker person={person} mine />
    </QueryClientProvider>,
  )
  return fetch
}

function pick() {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
  fireEvent.change(input, { target: { files: [new File(['raw'], 'me.heic', { type: 'image/heic' })] } })
}

beforeEach(() => {
  vi.mocked(squarePhoto).mockResolvedValue({ picture: new Blob(['square'], { type: 'image/jpeg' }), side: 512 })
  URL.createObjectURL = vi.fn(() => 'blob:preview')
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('PhotoPicker', () => {
  it('shows the centre square, then uploads it to the bucket and makes it the picture', async () => {
    const fetch = renderPicker(maya, {
      'POST /api/persons/maya/avatar/upload-url': () => json(201, { media_id: 'm1', url: bucketURL, headers: { 'Content-Type': 'image/jpeg' } }),
      [`PUT ${bucketURL}`]: () => Promise.resolve(new Response(null, { status: 200 })),
      'PUT /api/persons/maya/avatar': () => Promise.resolve(new Response(null, { status: 204 })),
    })

    pick()
    expect(await screen.findByRole('img', { name: 'Your new photo' })).toHaveAttribute('src', 'blob:preview')
    fireEvent.click(screen.getByRole('button', { name: 'Use this photo' }))

    expect(await screen.findByText('Photo saved.')).toBeInTheDocument()
    // Even where the person shown isn't reread, like the admin's sheet.
    expect(screen.getByRole('button', { name: 'Remove photo' })).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith('/api/media/m1/url?variant=display', expect.anything())
    const calls = fetch.mock.calls.map(([url, init]) => [`${init?.method} ${url}`, init?.body])
    expect(calls[0]).toEqual(['POST /api/persons/maya/avatar/upload-url', JSON.stringify({ mime_type: 'image/jpeg', size_bytes: 6 })])
    expect(calls[1]![0]).toBe(`PUT ${bucketURL}`)
    expect(fetch.mock.calls[1]![1]!.headers).toEqual({ 'Content-Type': 'image/jpeg' })
    expect(calls[2]).toEqual(['PUT /api/persons/maya/avatar', JSON.stringify({ media_id: 'm1', width: 512, height: 512 })])
  })

  it('keeps the old picture when the bucket refuses the upload', async () => {
    const fetch = renderPicker(maya, {
      'POST /api/persons/maya/avatar/upload-url': () => json(201, { media_id: 'm1', url: bucketURL, headers: {} }),
      [`PUT ${bucketURL}`]: () => Promise.resolve(new Response(null, { status: 403 })),
    })

    pick()
    fireEvent.click(await screen.findByRole('button', { name: 'Use this photo' }))

    expect(await screen.findByText(/^The photo wasn’t saved\./)).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: 'Use this photo' })).toBeEnabled()
  })

  it('says so when the browser can’t open the photo', async () => {
    vi.mocked(squarePhoto).mockRejectedValue(new Error('decode'))
    renderPicker(maya, {})

    pick()

    expect(await screen.findByText('That photo couldn’t be opened. Try a JPEG or PNG.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add a photo' })).toBeInTheDocument()
  })

  it('shows the picture, and removes it once asked', async () => {
    const fetch = renderPicker(
      { ...maya, avatar_media_id: 'm1' },
      {
        'GET /api/media/m1/url?variant=display': () => json(200, { url: 'https://media.example.com/m1?sig' }),
        'DELETE /api/persons/maya/avatar': () => Promise.resolve(new Response(null, { status: 204 })),
      },
    )
    await vi.waitFor(() => expect(document.querySelector('img')).toHaveAttribute('src', 'https://media.example.com/m1?sig'))

    fireEvent.click(screen.getByRole('button', { name: 'Remove photo' }))
    expect(await screen.findByText('Remove your photo?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' }))

    expect(await screen.findByText('Photo removed.')).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith('/api/persons/maya/avatar', expect.objectContaining({ method: 'DELETE' }))
  })
})
