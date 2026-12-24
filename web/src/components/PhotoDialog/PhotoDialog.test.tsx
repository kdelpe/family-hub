import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Person } from '../../api/persons'
import { photoSize, squarePhoto } from '../../lib/squarePhoto'
import { Toaster } from '../Toaster/Toaster'
import { PhotoButton } from './PhotoButton'
import { PhotoDialog } from './PhotoDialog'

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
  // null leaves the button out, as when the page holding it is left.
  const tree = (shown: Person | null) => (
    <QueryClientProvider client={client}>
      <Toaster>{shown && <PhotoButton person={shown} mine />}</Toaster>
    </QueryClientProvider>
  )
  const { rerender } = render(tree(person))
  fireEvent.click(screen.getByRole('button', { name: 'Change your photo' }))
  return Object.assign(fetch, { show: (next: Person | null) => rerender(tree(next)) })
}

const later = <T,>() => {
  let settle: (value: T) => void = () => {}
  const promise = new Promise<T>((resolve) => (settle = resolve))
  return { promise, settle }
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
  it.each([
    { name: 'your own', person: maya, mine: true, title: 'Your photo' },
    { name: 'someone else’s', person: { ...maya, first_name: 'Paolo' }, mine: false, title: 'Paolo’s photo' },
  ])('names $name photo for screen readers only, with a Close button', ({ person, mine, title }) => {
    vi.stubGlobal('fetch', vi.fn(() => json(404, { error: { code: 'not_found', message: 'x' } })))
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Toaster>
          <PhotoDialog person={person} mine={mine} open onClose={() => {}} />
        </Toaster>
      </QueryClientProvider>,
    )

    expect(screen.getByRole('dialog', { name: title })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: title })).toHaveClass('visually-hidden')
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument()
  })

  it('opens on the current picture, and the file chooser only from Choose a photo', () => {
    const chooser = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    renderButton(maya, {})

    expect(chooser).not.toHaveBeenCalled()
    expect(dialog().queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument()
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
    // The circle is 312px wide on a computer: 78px across is a quarter of it.
    fireEvent.pointerMove(stage, { pointerId: 1, clientX: 178, clientY: 61 })
    fireEvent.pointerUp(stage, { pointerId: 1 })
    fireEvent.click(dialog().getByRole('button', { name: 'Use this photo' }))

    expect(await screen.findByText('Photo saved.')).toBeInTheDocument()
    expect(squarePhoto).toHaveBeenCalledWith(expect.any(File), { zoom: 2, x: 0.25, y: -0.125 })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    const calls = fetch.mock.calls.map(([url, init]) => [`${init?.method ?? 'GET'} ${url}`, init?.body])
    expect(calls[0]).toEqual(['POST /api/persons/maya/avatar/upload-url', JSON.stringify({ mime_type: 'image/jpeg', size_bytes: 6 })])
    expect(calls[1]![0]).toBe(`PUT ${bucketURL}`)
    expect(calls[2]).toEqual(['PUT /api/persons/maya/avatar', JSON.stringify({ media_id: 'm1', width: 512, height: 512 })])
    // The button shows the new picture even though the person it was given wasn't read again.
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/media/m1/url?variant=display', expect.anything()))
  })

  it('opens with focus on the green button, not on Remove beside it', () => {
    renderButton({ ...maya, avatar_media_id: 'a1' }, {})

    expect(dialog().getByRole('button', { name: 'Choose a new photo' })).toHaveFocus()
  })

  it('measures a drag against the smaller circle on a phone', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    renderButton(maya, saving)
    pick()
    const stage = (await dialog().findByRole('img', { name: 'Your new photo' })).parentElement!
    fireEvent.change(dialog().getByRole('slider', { name: 'Zoom' }), { target: { value: '2' } })

    // 62px is a quarter of the phone's 248px circle.
    fireEvent.pointerDown(stage, { pointerId: 1, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(stage, { pointerId: 1, clientX: 162, clientY: 69 })
    fireEvent.pointerUp(stage, { pointerId: 1 })
    fireEvent.click(dialog().getByRole('button', { name: 'Use this photo' }))

    expect(await screen.findByText('Photo saved.')).toBeInTheDocument()
    expect(squarePhoto).toHaveBeenCalledWith(expect.any(File), { zoom: 2, x: 0.25, y: -0.125 })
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

  it('drops a photo still opening when the dialog is closed', async () => {
    const opening = later<{ width: number; height: number }>()
    vi.mocked(photoSize).mockReturnValueOnce(opening.promise)
    renderButton(maya, {})

    pick()
    fireEvent.click(dialog().getByRole('button', { name: 'Close' }))
    fireEvent.click(screen.getByRole('button', { name: 'Change your photo' }))
    opening.settle({ width: 400, height: 400 })

    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(dialog().queryByRole('img', { name: 'Your new photo' })).not.toBeInTheDocument()
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })

  it('takes the last photo away while another one opens, so it can’t be saved instead', async () => {
    renderButton(maya, {})
    pick('first.jpg')
    await dialog().findByRole('button', { name: 'Use this photo' })
    vi.mocked(photoSize).mockReturnValueOnce(later<{ width: number; height: number }>().promise)

    pick('second.jpg')

    expect(dialog().queryByRole('button', { name: 'Use this photo' })).not.toBeInTheDocument()
  })

  it('moves the photo with the arrow keys, further with Shift', async () => {
    renderButton(maya, saving)
    pick()
    const stage = await dialog().findByRole('group', { name: 'Photo position: move it with the arrow keys' })

    fireEvent.keyDown(stage, { key: 'ArrowRight', shiftKey: true })
    fireEvent.keyDown(stage, { key: 'ArrowUp' })
    fireEvent.click(dialog().getByRole('button', { name: 'Use this photo' }))

    await vi.waitFor(() => expect(squarePhoto).toHaveBeenCalledWith(expect.any(File), { zoom: 1, x: 0.1, y: -0.02 }))
  })

  it('hands focus back to the button that opened it', async () => {
    renderButton(maya, {})
    fireEvent.click(dialog().getByRole('button', { name: 'Close' }))
    const button = screen.getByRole('button', { name: 'Change your photo' })
    button.focus()

    fireEvent.click(button)
    fireEvent.click(dialog().getByRole('button', { name: 'Close' }))

    await vi.waitFor(() => expect(button).toHaveFocus())
  })

  it('hands focus back to the camera when a click didn’t focus it, as in Safari', async () => {
    renderButton(maya, {})
    fireEvent.click(dialog().getByRole('button', { name: 'Close' }))
    const button = screen.getByRole('button', { name: 'Change your photo' })

    fireEvent.pointerDown(button)
    fireEvent.click(button)
    fireEvent.click(dialog().getByRole('button', { name: 'Close' }))

    await vi.waitFor(() => expect(button).toHaveFocus())
  })

  it('keeps the crop still while saving, and ignores a press on the closing dialog', async () => {
    const upload = later<Response>()
    renderButton(maya, { ...saving, 'POST /api/persons/maya/avatar/upload-url': () => upload.promise })
    pick()
    const use = await dialog().findByRole('button', { name: 'Use this photo' })
    const stage = dialog().getByRole('group', { name: 'Photo position: move it with the arrow keys' })

    fireEvent.click(use)
    await dialog().findByRole('button', { name: 'Saving…' })
    fireEvent.wheel(stage, { deltaY: -400 })
    expect(dialog().getByRole<HTMLInputElement>('slider', { name: 'Zoom' }).value).toBe('1')
    upload.settle(new Response(null, { status: 500 }))
    await dialog().findByText(/^The photo wasn’t saved\./)

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    fireEvent.click(use)
    expect(squarePhoto).toHaveBeenCalledOnce()
  })

  it('follows the person again once they’ve caught up with the saved photo', async () => {
    const fetch = renderButton(maya, saving)
    pick()
    fireEvent.click(await dialog().findByRole('button', { name: 'Use this photo' }))
    await screen.findByText('Photo saved.')

    fetch.show({ ...maya, avatar_media_id: 'm1' })
    const button = screen.getByRole('button', { name: 'Change your photo' })
    await vi.waitFor(() => expect(button.querySelector('img')).not.toBeNull())
    // Then an admin removes it.
    fetch.show(maya)

    expect(button.querySelector('img')).toBeNull()
  })

  it('says in a toast when removing fails after the page was left', async () => {
    const answer = later<Response>()
    const fetch = renderButton(
      { ...maya, avatar_media_id: 'm1' },
      {
        'GET /api/media/m1/url?variant=display': () => json(200, { url: 'https://media.example.com/m1?sig' }),
        'DELETE /api/persons/maya/avatar': () => answer.promise,
      },
    )
    fireEvent.click(dialog().getByRole('button', { name: 'Remove' }))
    fireEvent.click(dialog().getByRole('button', { name: 'Yes, remove' }))

    fetch.show(null)
    answer.settle(new Response(JSON.stringify({ error: { code: 'internal', message: 'x' } }), { status: 500 }))

    expect(await screen.findByText(/^The photo wasn’t removed\./)).toBeInTheDocument()
  })

  it('removes the picture once asked again in the dialog', async () => {
    const fetch = renderButton(
      { ...maya, avatar_media_id: 'm1' },
      {
        'GET /api/media/m1/url?variant=display': () => json(200, { url: 'https://media.example.com/m1?sig' }),
        'DELETE /api/persons/maya/avatar': () => Promise.resolve(new Response(null, { status: 204 })),
      },
    )

    fireEvent.click(dialog().getByRole('button', { name: 'Remove' }))
    expect(dialog().getByText('Remove your photo? The initials show again in its place.')).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: 'Yes, remove' }))

    expect(await screen.findByText('Photo removed.')).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith('/api/persons/maya/avatar', expect.objectContaining({ method: 'DELETE' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the picture when Remove is taken back', () => {
    renderButton({ ...maya, avatar_media_id: 'm1' }, {})

    fireEvent.click(dialog().getByRole('button', { name: 'Remove' }))
    fireEvent.click(dialog().getByRole('button', { name: 'Keep it' }))

    expect(dialog().getByRole('button', { name: 'Choose a new photo' })).toBeInTheDocument()
  })
})
