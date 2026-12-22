import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useRef, useState } from 'react'

import { onSessionEnded, sameSession, sessionGeneration } from '../../api/auth'
import { ApiError } from '../../api/client'
import { type ContactMethod, type ContactRequest, contactRequestKeys, decideRequest } from '../../api/contacts'
import { ConfirmDialog } from '../../components/ConfirmDialog/ConfirmDialog'
import { Picture } from '../../components/Picture/Picture'
import { errorMessage } from '../../lib/errorMessage'
import { initials } from '../../lib/names'
import { ContactIcon, iconTone } from '../MyProfile/ContactDetails'
import styles from './Requests.module.css'

export const yourDetail: Record<ContactRequest['kind'], string> = { phone: 'phone number', whatsapp: 'WhatsApp number', address: 'address' }

// As in the mockup: a request names them in full, its answer by first name.
export const firstName = (name: string) => name.split(' ')[0] ?? name

export type Answer = 'shared' | 'declined'

// Who asked, as the tree knows them: how they're related to you and their photo, when it has them.
export type Asker = { relation?: string; mediaID?: string | null }

// Their initials, from the name the request carries.
const face = (name: string) => {
  const [first = '', ...rest] = name.split(' ')
  return initials({ first_name: first, last_name: rest.at(-1) ?? null })
}

const kindIcon = (kind: ContactRequest['kind']): Pick<ContactMethod, 'kind' | 'platform'> =>
  kind === 'whatsapp' ? { kind: 'social', platform: 'whatsapp' } : { kind, platform: null }

// One row of the card, on every tab: their face, name and relation, then the detail's icon and what about it.
function Row({
  request,
  asker,
  what,
  withNote,
  children,
}: {
  request: ContactRequest
  asker: Asker
  what: ReactNode
  withNote?: boolean
  children: ReactNode
}) {
  return (
    <li className={styles.row}>
      <Picture mediaID={asker.mediaID} initials={face(request.from.name)} className={styles.face} />
      <div className={styles.words}>
        <span className={styles.who}>
          <strong className={styles.name}>{request.from.name}</strong>
          {asker.relation && <span className={styles.relation}> · {asker.relation}</span>}
        </span>
        <span className={styles.what}>
          <span aria-hidden="true" data-tone={iconTone(kindIcon(request.kind))} className={styles.kind}>
            <ContactIcon contact={kindIcon(request.kind)} />
          </span>
          <span>{what}</span>
        </span>
        {withNote && request.note && <q className={styles.quote}>{request.note}</q>}
      </div>
      {children}
    </li>
  )
}

const asked = (request: ContactRequest, when: string) => (
  <>
    asked for your {yourDetail[request.kind]} <span className={styles.when}>· {when}</span>
  </>
)

function useDecision(personId: string, request: ContactRequest, onDecided: (decision: 'share' | 'decline' | 'revoke') => void) {
  const queryClient = useQueryClient()
  const queryKey = contactRequestKeys.mine(personId)
  return useMutation({
    mutationFn: (decision: 'share' | 'decline' | 'revoke') => decideRequest(request.id, decision),
    onMutate: sessionGeneration,
    onSuccess: (_, decision, since) => {
      if (!sameSession(since)) {
        return
      }
      onDecided(decision)
      // Answered, it moves to Shared with or Answered.
      const status = ({ share: 'shared', decline: 'declined', revoke: 'revoked' } as const)[decision]
      // Dated now, so Answered sorts it newest first even if the reread that follows fails.
      const decided_at = new Date().toISOString()
      queryClient.setQueryData<ContactRequest[]>(queryKey, (rows) => rows?.map((r) => (r.id === request.id ? { ...r, status, decided_at } : r)))
      void queryClient.invalidateQueries({ queryKey })
    },
    onError: (error, decision, since) => {
      onSessionEnded(queryClient)(error, decision, since)
      // Answered meanwhile, maybe in another tab: show where it stands now.
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey })
      }
    },
  })
}

const decisionError = (error: Error) =>
  error instanceof ApiError && error.status === 409 ? 'This was already answered.' : errorMessage(error)

export function RequestRow({
  personId,
  request,
  asker,
  when,
  answer,
  onAnswered,
}: {
  personId: string
  request: ContactRequest
  asker: Asker
  when: string
  answer: Answer | undefined
  onAnswered: (answer: Answer) => void
}) {
  // Both ask first: a decline can't be taken back, and a share shows the detail at once (owner's call).
  const [confirming, setConfirming] = useState<'share' | 'decline' | null>(null)
  const answerRef = useRef<HTMLSpanElement>(null)
  // Once answered, the buttons that opened it are gone.
  const answered = useRef(false)
  const decide = useDecision(personId, request, (d) => {
    answered.current = true
    setConfirming(null)
    onAnswered(d === 'share' ? 'shared' : 'declined')
  })
  const first = firstName(request.from.name)
  const detail = yourDetail[request.kind]

  return (
    <Row request={request} asker={asker} what={asked(request, when)} withNote>
      <div className={styles.actions}>
        {!answer && (
          <>
            <button type="button" onClick={() => setConfirming('share')} className={`pill ${styles.share}`}>
              Share
            </button>
            <button type="button" onClick={() => setConfirming('decline')} className={`pill ${styles.outline}`}>
              Don’t share
            </button>
          </>
        )}
        {/* Mounted before the answer, so screen readers announce it. */}
        <span ref={answerRef} tabIndex={-1} role="status" className={styles.answer}>
          {answer === 'shared' ? `Shared with ${first}.` : answer === 'declined' ? `Not shared. ${first} won’t be told.` : ''}
        </span>
      </div>
      <ConfirmDialog
        open={confirming !== null && !answer}
        question={confirming === 'decline' ? `Don’t share your ${detail} with ${first}?` : `Share your ${detail} with ${first}?`}
        // A share covers every value of the kind, now and later (§5.2), not just the one they may have in mind.
        note={
          confirming === 'decline'
            ? 'You can’t change your mind later.'
            : `${first} will see every ${detail} you’ve set to “Family can ask”, including ones you add later.`
        }
        yes={confirming === 'decline' ? 'Yes, don’t share' : 'Yes, share'}
        no="Cancel"
        busy={decide.isPending}
        error={decide.isError ? decisionError(decide.error) : undefined}
        onYes={() => confirming && decide.mutate(confirming)}
        onCancel={() => {
          setConfirming(null)
          decide.reset()
        }}
        focusAfterClose={() => (answered.current ? answerRef.current : null)}
      />
    </Row>
  )
}

const answeredAs: Partial<Record<ContactRequest['status'], string>> = {
  shared: '✓ Shared',
  declined: 'Not shared',
  revoked: 'Stopped sharing',
}

export function AnsweredRow({ request, asker, when }: { request: ContactRequest; asker: Asker; when: string }) {
  return (
    <Row request={request} asker={asker} what={asked(request, when)} withNote>
      <span data-status={request.status} className={styles.status}>
        {answeredAs[request.status]}
      </span>
    </Row>
  )
}

export function SharedRow({
  personId,
  request,
  asker,
  onStopped,
}: {
  personId: string
  request: ContactRequest
  asker: Asker
  onStopped: () => void
}) {
  // A second step: once taken back, a share can't be given again, and they can't ask twice.
  const [confirming, setConfirming] = useState(false)
  const stop = useDecision(personId, request, onStopped)
  const detail = yourDetail[request.kind]

  return (
    <Row request={request} asker={asker} what={`Can see your ${detail}`}>
      <div className={styles.actions}>
        <button type="button" onClick={() => setConfirming(true)} className={`pill ${styles.outline}`}>
          Stop sharing
        </button>
      </div>
      <ConfirmDialog
        open={confirming}
        question={`Stop sharing your ${detail} with ${firstName(request.from.name)}?`}
        yes="Yes, stop"
        no="Keep sharing"
        busy={stop.isPending}
        error={stop.isError ? decisionError(stop.error) : undefined}
        onYes={() => stop.mutate('revoke')}
        onCancel={() => {
          setConfirming(false)
          stop.reset()
        }}
      />
    </Row>
  )
}
