import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type RefObject, useId, useRef, useState } from 'react'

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
import { refusedMessage } from '../../lib/errorMessage'
import { CheckPill } from '../CheckPill/CheckPill'
import { ConfirmDialog } from '../ConfirmDialog/ConfirmDialog'
import styles from './AskButton.module.css'

const askLabels: Record<RequestKind, string> = {
  phone: 'Request phone number',
  whatsapp: 'Request WhatsApp',
}

const askedFor: Record<RequestKind, string> = { phone: 'phone number', whatsapp: 'WhatsApp number' }

// The note as the server keeps it: Windows line ends made plain, then Unicode White_Space trimmed from both ends, as
// Go's TrimSpace does (unlike JavaScript's trim, it takes U+0085 and leaves U+FEFF).
export const cleanNote = (note: string) => note.replace(/\r\n/g, '\n').replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '')

// The dashed "Request phone number" button (design-notes §4.3), which turns into "✓ … requested" once asked. It asks
// first, with room for an optional reason only they see (owner, 2026-12-21). returnFocus: a control of the page's that
// stays put, for focus when the number turns out to be shared already and this button's row goes away.
export function AskButton({
  personId,
  firstName,
  kind,
  asked: wasAsked,
  size,
  returnFocus,
}: {
  personId: string
  firstName: string
  kind: RequestKind
  asked: boolean
  size: 'large' | 'small'
  returnFocus?: RefObject<HTMLElement | null>
}) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const noteId = useId()
  const noteBox = useRef<HTMLTextAreaElement>(null)
  const pillRef = useRef<HTMLSpanElement>(null)
  const statusRef = useRef<HTMLSpanElement>(null)
  const ask = useMutation({
    mutationFn: (reason: string) => askFor(personId, kind, reason),
    onMutate: sessionGeneration,
    // Not awaited: the ask is done, and a failed reload mustn't hold or undo it.
    onSuccess: ({ my_request_status }, _, since) => {
      setOpen(false)
      // Asked as whoever was signed in before: the person signed in now hasn't asked.
      if (!sameSession(since)) {
        return
      }
      const refreshed = queryClient.invalidateQueries({ queryKey: contactKeys.of(personId) })
      if (my_request_status === 'shared') {
        // The refresh takes this button's row away, and focus with it, unless it's handed to the page.
        // Checked once the page has drawn the refresh, which is when the row goes.
        void Promise.all([refreshed, queryClient.invalidateQueries({ queryKey: directoryKeys.all })]).then(() =>
          setTimeout(() => {
            if (!document.activeElement || document.activeElement === document.body) {
              returnFocus?.current?.focus()
            }
          }),
        )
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
  // Already shared: the refetched contacts show it instead of the button.
  const shared = asked && ask.data.my_request_status === 'shared'
  const done = `${kindWords[kind]} requested`
  // Counted as the server counts, by character rather than the browser's UTF-16 units, so an emoji counts once.
  const tooLong = [...cleanNote(note)].length > maxAskNoteLength
  return (
    <>
      {/* Mounted before the ask, so screen readers announce the change; focus lands here when the button is gone. */}
      <span ref={statusRef} tabIndex={-1} role="status" className="visually-hidden">
        {shared ? `${kindWords[kind]} already shared with you` : asked ? done : ''}
      </span>
      {shared ? null : wasAsked || asked ? (
        <span ref={pillRef} tabIndex={-1} className={styles.done}>
          <CheckPill size={size}>{done}</CheckPill>
        </span>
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
        </span>
      )}
      {/* Outside the button's place, so it can fade out and hand focus on after the button has gone. */}
      <ConfirmDialog
        open={open}
        question={`Ask ${firstName} for their ${askedFor[kind]}?`}
        yes="Send request"
        no="Cancel"
        busy={ask.isPending}
        error={
          tooLong
            ? `Keep it to ${maxAskNoteLength} characters.`
            : ask.error
              ? ask.error instanceof ApiError && ask.error.status === 403
                ? 'Your login isn’t linked to you in the tree yet, so you can’t ask. An admin can link it.'
                : refusedMessage(ask.error)
              : undefined
        }
        onYes={() => !tooLong && ask.mutate(cleanNote(note))}
        onCancel={() => setOpen(false)}
        firstFocus={noteBox}
        focusAfterClose={() => pillRef.current ?? (shared ? (returnFocus?.current ?? statusRef.current) : asked ? statusRef.current : null)}
      >
        <div className={styles.reason}>
          <label htmlFor={noteId} className={styles.reasonLabel}>
            Why are you asking? <span className={styles.optional}>(optional)</span>
          </label>
          <textarea
            ref={noteBox}
            id={noteId}
            rows={3}
            value={note}
            // What's sent is what was there on Send, so nothing typed while it's on its way is lost unseen.
            readOnly={ask.isPending}
            aria-invalid={tooLong || undefined}
            onChange={(e) => setNote(e.target.value)}
            className={styles.reasonBox}
          />
        </div>
      </ConfirmDialog>
    </>
  )
}
