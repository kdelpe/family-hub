import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'

import { sameSession, sessionGeneration } from '../../api/auth'
import { ApiError } from '../../api/client'
import {
  askFor,
  contactKeys,
  type DirectoryEntry,
  directoryKeys,
  isRequestable,
  kindWords,
  maxAskNoteLength,
  type RequestKind,
} from '../../api/contacts'
import { errorMessage } from '../../lib/errorMessage'
import { CheckPill } from '../CheckPill/CheckPill'
import { ConfirmDialog } from '../ConfirmDialog/ConfirmDialog'
import styles from './AskButton.module.css'

const askLabels: Record<RequestKind, string> = {
  phone: 'Request phone number',
  whatsapp: 'Request WhatsApp',
}

const askedFor: Record<RequestKind, string> = { phone: 'phone number', whatsapp: 'WhatsApp number' }

// The dashed "Request phone number" button (design-notes §4.3), which turns into "✓ … requested" once asked. It asks
// first, with room for an optional reason only they see (owner, 2026-12-21).
export function AskButton({
  personId,
  firstName,
  kind,
  asked: wasAsked,
  size,
}: {
  personId: string
  firstName: string
  kind: RequestKind
  asked: boolean
  size: 'large' | 'small'
}) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const noteId = useId()
  const noteBox = useRef<HTMLTextAreaElement>(null)
  const ask = useMutation({
    mutationFn: (reason: string) => askFor(personId, kind, reason.trim()),
    onMutate: sessionGeneration,
    // Not awaited: the ask is done, and a failed reload mustn't hold or undo it.
    onSuccess: ({ my_request_status }, _, since) => {
      setOpen(false)
      // Asked as whoever was signed in before: the person signed in now hasn't asked.
      if (!sameSession(since)) {
        return
      }
      void queryClient.invalidateQueries({ queryKey: contactKeys.of(personId) })
      if (my_request_status === 'shared') {
        void queryClient.invalidateQueries({ queryKey: directoryKeys.all })
        return
      }
      // The directory holds the whole family, so only this one entry changes rather than all of it being fetched again.
      // A directory whose last fetch failed stays as it is: writing to it would mark it fetched and show it again.
      if (queryClient.getQueryState(directoryKeys.all)?.status !== 'success') {
        return
      }
      queryClient.setQueryData<DirectoryEntry[]>(directoryKeys.all, (people) =>
        people?.map((p) =>
          p.id !== personId
            ? p
            : { ...p, contacts: p.contacts.map((c) => (isRequestable(c) && c.kind === kind ? { ...c, my_request_status: 'requested' } : c)) },
        ),
      )
    },
  })
  const asked = ask.isSuccess && sameSession(ask.context)
  if (asked && ask.data.my_request_status === 'shared') {
    // Already shared: the refetched contacts show it instead.
    return null
  }
  const done = `${kindWords[kind]} requested`
  return (
    <>
      {/* Mounted before the ask, so screen readers announce the change. */}
      <span role="status" className="visually-hidden">
        {asked ? done : ''}
      </span>
      {wasAsked || asked ? (
        <CheckPill size={size}>{done}</CheckPill>
      ) : (
        <span className={styles.ask}>
          <button
            type="button"
            className={`pill ${styles.button} ${size === 'large' ? styles.large : `tap ${styles.small}`}`}
            onClick={() => {
              ask.reset()
              setOpen(true)
            }}
          >
            {askLabels[kind]}
          </button>
          <ConfirmDialog
            open={open}
            question={`Ask ${firstName} for their ${askedFor[kind]}?`}
            yes="Send request"
            no="Cancel"
            busy={ask.isPending}
            error={
              ask.error
                ? ask.error instanceof ApiError && ask.error.status === 403
                  ? 'Your login isn’t linked to you in the tree yet, so you can’t ask. An admin can link it.'
                  : errorMessage(ask.error)
                : undefined
            }
            onYes={() => ask.mutate(note)}
            onCancel={() => setOpen(false)}
            firstFocus={noteBox}
          >
            <div className={styles.reason}>
              <label htmlFor={noteId} className={styles.reasonLabel}>
                Why are you asking? <span className={styles.optional}>(optional)</span>
              </label>
              <textarea
                ref={noteBox}
                id={noteId}
                rows={3}
                maxLength={maxAskNoteLength}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className={styles.reasonBox}
              />
            </div>
          </ConfirmDialog>
        </span>
      )}
    </>
  )
}
