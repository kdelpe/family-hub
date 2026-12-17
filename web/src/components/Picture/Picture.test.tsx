import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Picture } from './Picture'

const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }))

function renderWith(node: ReactNode) {
  const fetch = vi.fn((url: string) => json({ url: `https://media.example.com/${url.split('/')[3]}?sig` }))
  vi.stubGlobal('fetch', fetch)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const { container } = render(<QueryClientProvider client={client}>{node}</QueryClientProvider>)
  return { fetch, container }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Picture', () => {
  it('keeps the placeholder until the photo has loaded, then shows it over the initials', async () => {
    const { fetch, container } = renderWith(<Picture mediaID="m1" initials="RP" placeholder={<span>fade</span>} />)

    await vi.waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', 'https://media.example.com/m1?sig'))
    expect(fetch).toHaveBeenCalledWith('/api/media/m1/url?variant=display', expect.anything())
    expect(screen.getByText('fade')).toBeInTheDocument()

    fireEvent.load(container.querySelector('img')!)
    expect(container.querySelector('img')).toHaveAttribute('draggable', 'false')

    expect(screen.getByText('RP')).toBeInTheDocument()
    expect(screen.queryByText('fade')).not.toBeInTheDocument()
  })

  it('shows only the initials, and asks for nothing, without a photo', () => {
    const { fetch, container } = renderWith(
      <Picture mediaID={undefined} initials="RP" placeholder={<span>fade</span>} />,
    )

    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText('fade')).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('falls back to the initials and placeholder when the photo fails to load', async () => {
    const { container } = renderWith(<Picture mediaID="m1" initials="RP" placeholder={<span>fade</span>} />)
    expect(screen.getByText('fade')).toBeInTheDocument()
    const img = await vi.waitFor(() => {
      const shown = container.querySelector('img')
      if (!shown) {
        throw new Error('no photo yet')
      }
      return shown
    })

    fireEvent.error(img)

    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText('RP')).toBeInTheDocument()
    expect(screen.getByText('fade')).toBeInTheDocument()
  })
})
