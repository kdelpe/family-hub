import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { endSession } from '../../api/auth'
import { type DirectoryEntry, directoryKeys } from '../../api/contacts'
import { AskButton } from './AskButton'

const entry: DirectoryEntry = {
  id: 'nadege',
  first_name: 'Nadège',
  last_name: 'Pluviose',
  nickname: null,
  side: 'both',
  has_account: true,
  contacts: [{ kind: 'whatsapp', requestable: true, my_request_status: 'none' }],
}

afterEach(() => {
  vi.unstubAllGlobals()
})

// Asks for Nadège's WhatsApp with the answer held back; returns the client and a function that lets the answer through.
async function askAndHold() {
  let answer!: () => void
  vi.stubGlobal(
    'fetch',
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          answer = () => resolve(new Response(JSON.stringify({ kind: 'whatsapp', my_request_status: 'requested' }), { status: 200 }))
        }),
    ),
  )
  const client = new QueryClient()
  client.setQueryData(directoryKeys.all, [entry])
  render(
    <QueryClientProvider client={client}>
      <AskButton personId="nadege" firstName="Nadège" kind="whatsapp" asked={false} size="small" />
    </QueryClientProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Request WhatsApp' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Send request' }))
  await waitFor(() => expect(fetch).toHaveBeenCalled())
  const settle = async () => {
    await act(async () => answer())
    await waitFor(() => expect(client.isMutating()).toBe(0))
  }
  return { client, answer: settle }
}

describe('AskButton', () => {
  it('doesn’t mark an ask as made for whoever signed in while it was on its way', async () => {
    const { client, answer } = await askAndHold()

    // Another person signs in and loads the directory before the answer arrives.
    act(() => {
      endSession(client)
      client.setQueryData(directoryKeys.all, [entry])
    })
    await answer()

    expect(client.getQueryData<DirectoryEntry[]>(directoryKeys.all)![0]!.contacts).toEqual(entry.contacts)
    expect(screen.getByRole('button', { name: 'Request WhatsApp' })).toBeInTheDocument()
    expect(screen.queryByText('WhatsApp requested')).toBeNull()
  })

  it('leaves a directory whose refresh failed hidden, rather than marking it fetched', async () => {
    const { client, answer } = await askAndHold()
    await client.fetchQuery({ queryKey: directoryKeys.all, queryFn: () => Promise.reject(new Error('offline')) }).catch(() => {})
    expect(client.getQueryState(directoryKeys.all)?.status).toBe('error')

    await answer()

    expect(client.getQueryState(directoryKeys.all)?.status).toBe('error')
    expect(screen.getAllByText('WhatsApp requested')).not.toEqual([])
  })

  it.each([
    { name: 'with a reason, trimmed', typed: '  For the reunion invitations \n', sent: 'For the reunion invitations' },
    { name: 'without one', typed: '', sent: '' },
  ])('asks Nadège first, then sends the request $name', async ({ typed, sent }) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ kind: 'whatsapp', my_request_status: 'requested' }), { status: 200 })))
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AskButton personId="nadege" firstName="Nadège" kind="whatsapp" asked={false} size="small" />
      </QueryClientProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Request WhatsApp' }))
    const dialog = await screen.findByRole('dialog', { name: 'Ask Nadège for their WhatsApp number?' })
    const box = screen.getByLabelText('Why are you asking? (optional)')
    expect(box).toHaveFocus()
    fireEvent.change(box, { target: { value: typed } })
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }))

    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls[0]![1]!.body))).toEqual({ kind: 'whatsapp', note: sent })
    // The button is gone, so focus lands on what took its place.
    await waitFor(() => expect(document.activeElement).toHaveTextContent('WhatsApp requested'))
  })

  it('sends nothing when the ask is cancelled', async () => {
    vi.stubGlobal('fetch', vi.fn())
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AskButton personId="nadege" firstName="Nadège" kind="phone" asked={false} size="small" />
      </QueryClientProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Request phone number' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(fetch).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Request phone number' })).toBeInTheDocument()
  })

  const openAsk = async (answer: () => Promise<Response>) => {
    vi.stubGlobal('fetch', vi.fn(answer))
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AskButton personId="nadege" firstName="Nadège" kind="phone" asked={false} size="small" />
      </QueryClientProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Request phone number' }))
    return within(await screen.findByRole('dialog')).getByLabelText('Why are you asking? (optional)')
  }

  it.each([
    { name: '150 emoji, counted once each', typed: '🌴'.repeat(150), sends: true },
    { name: '151 characters', typed: 'a'.repeat(151), sends: false },
  ])('holds the reason to 150 characters as the server counts them: $name', async ({ typed, sends }) => {
    const box = await openAsk(async () => new Response(JSON.stringify({ kind: 'phone', my_request_status: 'requested' }), { status: 200 }))

    fireEvent.change(box, { target: { value: typed } })
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }))

    if (sends) {
      await waitFor(() => expect(fetch).toHaveBeenCalled())
    } else {
      expect(screen.getByRole('alert')).toHaveTextContent('Keep it to 150 characters.')
      expect(fetch).not.toHaveBeenCalled()
    }
  })

  it('says what the server refused, and locks the reason while it’s sending', async () => {
    let refuse!: () => void
    const box = await openAsk(
      () =>
        new Promise<Response>((resolve) => {
          refuse = () =>
            resolve(
              new Response(JSON.stringify({ error: { code: 'validation_error', message: 'invalid contact request: the note contains a character that isn’t allowed' } }), {
                status: 400,
              }),
            )
        }),
    )
    fireEvent.change(box, { target: { value: 'Hi\tthere' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }))

    await waitFor(() => expect(box).toHaveAttribute('readonly'))
    await act(async () => refuse())

    expect(await screen.findByRole('alert')).toHaveTextContent('The note contains a character that isn’t allowed.')
    expect(box).not.toHaveAttribute('readonly')
  })
})
