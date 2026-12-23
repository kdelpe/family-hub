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
  it('doesn’t send a zone the server refused again this session', async () => {
    const fetch = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ error: { code: 'validation_error', message: 'x' } }), { status: 400 })),
    )
    vi.stubGlobal('fetch', fetch)

    renderHook(() => useReportTimeZone('u1'))
    await waitFor(() => expect(sessionStorage.length).toBe(1))
    renderHook(() => useReportTimeZone('u1'))

    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('still knows a refused zone after another one was sent', async () => {
    const fetch = vi.fn((_: string, init?: RequestInit) =>
      Promise.resolve(
        String(init?.body).includes(zone)
          ? new Response(JSON.stringify({ error: { code: 'validation_error', message: 'x' } }), { status: 400 })
          : new Response(null, { status: 204 }),
      ),
    )
    vi.stubGlobal('fetch', fetch)
    const other = zone === 'Asia/Tokyo' ? 'Europe/Paris' : 'Asia/Tokyo'
    const real = Intl.DateTimeFormat
    const on = (z: string) =>
      vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => ({ resolvedOptions: () => ({ ...new real().resolvedOptions(), timeZone: z }) }) as Intl.DateTimeFormat)

    renderHook(() => useReportTimeZone('u1'))
    await waitFor(() => expect(sessionStorage.getItem('fh-time-zone-refused')).toContain(zone))
    on(other)
    document.dispatchEvent(new Event('visibilitychange'))
    await waitFor(() => expect(sessionStorage.getItem('fh-time-zone-sent')).toBe(`u1 ${other}`))
    on(zone)
    document.dispatchEvent(new Event('visibilitychange'))
    await new Promise((done) => setTimeout(done, 50))

    expect(fetch).toHaveBeenCalledTimes(2)
    vi.restoreAllMocks()
  })

  it('reports a new zone when the tab comes back into view', async () => {
    const fetch = vi.fn(ok)
    vi.stubGlobal('fetch', fetch)
    renderHook(() => useReportTimeZone('u1'))
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(sessionStorage.length).toBe(1))

    const real = Intl.DateTimeFormat
    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(
      () => ({ resolvedOptions: () => ({ ...new real().resolvedOptions(), timeZone: zone === 'Asia/Tokyo' ? 'Europe/Paris' : 'Asia/Tokyo' }) }) as Intl.DateTimeFormat,
    )
    document.dispatchEvent(new Event('visibilitychange'))

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    vi.restoreAllMocks()
  })
  it('leaves the latest zone saved when the device moves back while a report is on its way', async () => {
    const [a, b] = zone === 'Asia/Tokyo' ? ['Asia/Tokyo', 'Europe/Paris'] : [zone, 'Asia/Tokyo']
    const answers: (() => void)[] = []
    const fetch = vi.fn(
      () => new Promise<Response>((resolve) => answers.push(() => resolve(new Response(null, { status: 204 })))),
    )
    vi.stubGlobal('fetch', fetch)
    const real = Intl.DateTimeFormat
    const on = (z: string) =>
      vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => ({ resolvedOptions: () => ({ ...new real().resolvedOptions(), timeZone: z }) }) as Intl.DateTimeFormat)
    const bodies = () => fetch.mock.calls.map((c) => JSON.parse(String((c as unknown as [string, RequestInit])[1].body)).time_zone)

    renderHook(() => useReportTimeZone('u1'))
    await waitFor(() => expect(answers).toHaveLength(1))
    answers[0]!()
    await waitFor(() => expect(sessionStorage.getItem('fh-time-zone-sent')).toBe(`u1 ${a}`))
    // Off to B; its report is held back, and the device is back in A before it lands.
    on(b)
    document.dispatchEvent(new Event('visibilitychange'))
    await waitFor(() => expect(answers).toHaveLength(2))
    on(a)
    document.dispatchEvent(new Event('visibilitychange'))
    answers[1]!()

    await waitFor(() => expect(answers).toHaveLength(3))
    answers[2]!()
    await waitFor(() => expect(sessionStorage.getItem('fh-time-zone-sent')).toBe(`u1 ${a}`))
    expect(bodies()).toEqual([a, b, a])
    vi.restoreAllMocks()
  })
  it('sends no queued report after signing out', async () => {
    const answers: (() => void)[] = []
    const fetch = vi.fn(() => new Promise<Response>((resolve) => answers.push(() => resolve(new Response(null, { status: 204 })))))
    vi.stubGlobal('fetch', fetch)
    const hook = renderHook(() => useReportTimeZone('u1'))
    await waitFor(() => expect(answers).toHaveLength(1))
    const real = Intl.DateTimeFormat
    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(
      () => ({ resolvedOptions: () => ({ ...new real().resolvedOptions(), timeZone: zone === 'Asia/Tokyo' ? 'Europe/Paris' : 'Asia/Tokyo' }) }) as Intl.DateTimeFormat,
    )
    document.dispatchEvent(new Event('visibilitychange'))

    hook.unmount()
    answers[0]!()
    await new Promise((done) => setTimeout(done, 50))

    expect(fetch).toHaveBeenCalledTimes(1)
    vi.restoreAllMocks()
  })
})
