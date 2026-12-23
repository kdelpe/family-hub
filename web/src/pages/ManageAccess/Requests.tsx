import { useMutation, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { type AccessRequestItem, adminKeys, declineRequest, type Member, reopenRequest } from '../../api/admin'
import { ApiError } from '../../api/client'
import { bornOn } from '../../lib/dates'
import { errorMessage } from '../../lib/errorMessage'
import { sideLabel } from '../../lib/familySides'
import { initials } from '../../lib/names'
import { ApproveRequest } from './ApproveRequest'
import styles from './ManageAccess.module.css'

const dayMs = 24 * 60 * 60 * 1000

// "Requested 2 days ago", counted in calendar days on the viewer's clock.
export function requestedWhen(request: AccessRequestItem, now: Date): string {
  const verb = request.source === 'member_suggestion' ? 'Suggested' : 'Requested'
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.max(0, Math.round((startOfDay(now) - startOfDay(new Date(request.created_at))) / dayMs))
  if (days === 0) {
    return `${verb} today`
  }
  return days === 1 ? `${verb} yesterday` : `${verb} ${days} days ago`
}

// "Daughter of Frantz Monestime": the relationship they gave, to each name they gave.
export function relatedLine(relationship: string | null, name: string): string {
  if (!relationship) {
    return name
  }
  return `${relationship[0]!.toUpperCase()}${relationship.slice(1)} of ${name}`
}

export function Requests({
  requests,
  members,
  onApprove,
  now = new Date(),
}: {
  requests: UseQueryResult<AccessRequestItem[]>
  members: UseQueryResult<Member[]>
  onApprove: (request: AccessRequestItem, personId?: string) => void
  now?: Date
}) {
  // A count too, so a second send to someone of the same first name still moves focus.
  const [sent, setSent] = useState<{ first: string; n: number } | null>(null)
  const sentNote = useRef<HTMLParagraphElement>(null)
  // The card that held focus goes once the request is approved.
  useEffect(() => {
    if (sent) {
      sentNote.current?.focus()
    }
  }, [sent])
  if (requests.error) {
    return <p role="alert">{errorMessage(requests.error)}</p>
  }
  if (!requests.data) {
    return null
  }
  return (
    <section aria-label="Access requests" className={styles.requests}>
      {sent && (
        <p ref={sentNote} tabIndex={-1} role="status" className={styles.sentNote}>
          Invitation sent to {sent.first}.
        </p>
      )}
      {requests.data.length === 0 && <p className={styles.muted}>No requests waiting.</p>}
      {requests.data.map((request) => (
        <Request
          key={request.id}
          request={request}
          members={members}
          // An approval going on through the letter makes an earlier "sent" out of date.
          onApprove={(r, personId) => {
            setSent(null)
            onApprove(r, personId)
          }}
          onSent={(first) => setSent((was) => ({ first, n: (was?.n ?? 0) + 1 }))}
          now={now}
        />
      ))}
    </section>
  )
}

function Request({
  request,
  members,
  onApprove,
  onSent,
  now,
}: {
  request: AccessRequestItem
  members: UseQueryResult<Member[]>
  onApprove: (request: AccessRequestItem, personId?: string) => void
  onSent: (first: string) => void
  now: Date
}) {
  const queryClient = useQueryClient()
  const change = useMutation({
    mutationFn: () => (request.status === 'pending' ? declineRequest(request.id) : reopenRequest(request.id)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: adminKeys.requests }),
  })
  const act = () => {
    if (!change.isPending) {
      change.mutate()
    }
  }
  const when = (
    <>
      <span className={styles.when}>{requestedWhen(request, now)}</span>
      {change.error && (
        <span role="alert" className={styles.rowError}>
          {changeErrorMessage(change.error, request.status)}
        </span>
      )}
    </>
  )

  return (
    <article aria-labelledby={`ar-${request.id}`} className={styles.request}>
      {request.note && <p className={styles.requestNote}>“{request.note}”</p>}
      <div className={styles.requestWho}>
        <span aria-hidden="true" className={styles.requestAvatar}>
          {requestInitials(request)}
        </span>
        <div className={styles.requestWords}>
          <h2 id={`ar-${request.id}`} className={styles.requestName}>
            {request.full_name}
            {request.nickname && <span className={styles.nickname}> “{request.nickname}”</span>}
          </h2>
          {request.related_names.map((related, index) => (
            <span key={index} className={styles.relatedLine}>
              {relatedLine(request.relationship, related.name)}
              <span className={related.match ? styles.found : `${styles.found} ${styles.notFound}`}>
                {related.match ? '✓ In the tree' : 'Not found — check spelling'}
              </span>
            </span>
          ))}
          <span className={styles.small}>
            {request.birth_date && <>Born {bornOn(request.birth_date, 'day')} · </>}
            {request.email}
          </span>
          <span className={styles.small}>
            {request.source === 'self'
              ? 'Asked on the sign-in page'
              : `Suggested by ${request.suggested_by?.name ?? 'a member'}`}
            {request.side && <> · {sideLabel(request.side)}</>}
          </span>
        </div>
      </div>

      {request.status === 'pending' ? (
        <ApproveRequest
          request={request}
          members={members}
          busy={change.isPending}
          onLetter={(personId) => onApprove(request, personId)}
          onSent={onSent}
          when={when}
        >
          <button type="button" className={`pill ${styles.notNow}`} aria-disabled={change.isPending} onClick={act}>
            Not now
          </button>
        </ApproveRequest>
      ) : (
        <div className={styles.requestActions}>
          <div className={styles.setAside}>
            <span className={styles.strong}>Set aside</span>
            <span className={styles.small}>They won’t be told. You can undo this for 90 days.</span>
            <button type="button" className={styles.undo} aria-disabled={change.isPending} onClick={act}>
              Undo
            </button>
          </div>
          {when}
        </div>
      )}
    </article>
  )
}

// Requests made before the form asked for each name have only the full name.
function requestInitials(request: AccessRequestItem): string {
  if (request.first_name) {
    return initials({ first_name: request.first_name, last_name: request.last_name })
  }
  const words = request.full_name.trim().split(/\s+/)
  return initials({ first_name: words[0] ?? '', last_name: words.length > 1 ? words[words.length - 1]! : null })
}

function changeErrorMessage(error: Error, status: AccessRequestItem['status']): string {
  // An undo is refused both when someone already undid it and when a newer request from that email is waiting.
  if (error instanceof ApiError && status === 'declined' && error.status === 409) {
    return 'This request changed meanwhile, or a newer one from this email is waiting. Reload the page.'
  }
  if (error instanceof ApiError && (error.status === 404 || error.status === 409)) {
    return 'This request changed meanwhile. Reload the page.'
  }
  return errorMessage(error)
}
