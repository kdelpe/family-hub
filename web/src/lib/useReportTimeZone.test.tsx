import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useReportTimeZone } from './useReportTimeZone'

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
const ok = () => Promise.resolve(new Response(null, { status: 204 }))

beforeEach(() => sessionStorage.clear())
afterEach(() => vi.unstubAllGlobals())

describe('useReportTimeZone', () => {
  it('reports the device’s zone once a session per login', async () => {
    const fetch = vi.fn(ok)
    vi.stubGlobal('fetch', fetch)

    const first = renderHook(() => useReportTimeZone('u1'))
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    expect(fetch).toHaveBeenCalledWith('/api/me/time-zone', expect.objectContaining({ method: 'PUT', body: JSON.stringify({ time_zone: zone }) }))
    first.unmount()
    renderHook(() => useReportTimeZone('u1'))
    renderHook(() => useReportTimeZone('u2'))

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  })

  it('reports nothing while signed out', () => {
    const fetch = vi.fn(ok)
    vi.stubGlobal('fetch', fetch)

    renderHook(() => useReportTimeZone(null))

    expect(fetch).not.toHaveBeenCalled()
  })

  it('tries again next time when the report failed', async () => {
    const fetch = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')))
    vi.stubGlobal('fetch', fetch)

    renderHook(() => useReportTimeZone('u1'))
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    renderHook(() => useReportTimeZone('u1'))

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  })
})
