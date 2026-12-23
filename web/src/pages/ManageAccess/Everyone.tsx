import { useMutation, useMutationState, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { useState } from 'react'

import { adminKeys, type Member, sendLink } from '../../api/admin'
import { ApiError } from '../../api/client'
import { errorMessage } from '../../lib/errorMessage'
import { fullName, fullNameAndNickname, initials } from '../../lib/names'
import styles from './ManageAccess.module.css'

const dayMs = 24 * 60 * 60 * 1000

export function memberStatus(member: Member, now: Date): string {
  switch (member.status) {
    case 'active':
      return 'Active'
    case 'disabled':
      return 'Disabled'
    case 'invited': {
      const left = invitedTimeLeft(member, now)
      if (left <= 0) {
        return 'Invited · expired'
      }
      const days = Math.ceil(left / dayMs)
      return `Invited · expires in ${days} ${days === 1 ? 'day' : 'days'}`
    }
  }
}

const invitedTimeLeft = (member: Member, now: Date) =>
  member.invite_expires_at === null ? 0 : new Date(member.invite_expires_at).getTime() - now.getTime()

export const inviteExpired = (member: Member, now: Date) => member.status === 'invited' && invitedTimeLeft(member, now) <= 0

export function Everyone({ members, now = new Date() }: { members: UseQueryResult<Member[]>; now?: Date }) {
  if (members.error) {
    return <p role="alert">{errorMessage(members.error)}</p>
  }
  if (!members.data) {
    return null
  }
  return (
    <section aria-label="Everyone with access" className={styles.everyone}>
      <ul className={styles.people}>
        {members.data.map((member) => (
          <Person key={member.id} member={member} now={now} />
        ))}
      </ul>
      <span className={styles.note}>Sign-in emails are only shown to admins.</span>
    </section>
  )
}

function badgeTint(member: Member, now: Date): string {
  if (member.status === 'active') {
    return styles.badgeActive!
  }
  if (member.status === 'invited') {
    return (inviteExpired(member, now) ? styles.badgeExpired : styles.badgeInvited)!
  }
  return ''
}

function Person({ member, now }: { member: Member; now: Date }) {
  const role = member.role === 'admin' ? 'Admin' : 'Member'
  return (
    <li className={styles.person}>
      <span aria-hidden="true" className={styles.personAvatar}>
        {member.person ? initials(member.person) : '?'}
      </span>
      <span className={member.person ? styles.personName : `${styles.personName} ${styles.unlinked}`}>
        {member.person ? fullNameAndNickname(member.person) : 'Not linked to anyone yet'}
      </span>
      <span className={styles.email} title={member.email}>
        {member.email}
      </span>
      <span className={`${styles.badge} ${badgeTint(member, now)}`}>
        {member.status === 'active' ? role : member.role === 'admin' ? `Admin · ${memberStatus(member, now)}` : memberStatus(member, now)}
      </span>
      <LinkButton member={member} />
    </li>
  )
}

// Sends a password reset to someone signed up, or the invitation again to someone who hasn't.
export function LinkButton({ member, label }: { member: Member; label?: string }) {
  const queryClient = useQueryClient()
  // Reread after, even on a failed mail: the server renews the invite before sending, so the expiry moves either way.
  // Keyed by login and status, so a resend shows in both places it can be made, but not once they've signed up.
  const key = [...adminKeys.members, 'send-link', member.id, member.status]
  const [shownSince] = useState(() => Date.now())
  const send = useMutation({
    mutationKey: key,
    mutationFn: () => sendLink(member.id),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: adminKeys.members }),
  })
  // A finished send from an earlier visit shouldn't hide the button; one still going should still block it.
  const recent = useMutationState({
    filters: {
      mutationKey: key,
      exact: true,
      predicate: (m) => m.state.status === 'pending' || m.state.submittedAt >= shownSince,
    },
    select: (m) => ({ status: m.state.status, error: m.state.error }),
  })
  const sending = recent.some((m) => m.status === 'pending')
  const last = recent.at(-1)
  const sent = last?.status === 'success'
  const failed = last?.status === 'error' ? last.error : null
  const action = member.status === 'active' ? 'Send password reset' : member.status === 'invited' ? 'Resend invitation' : null
  if (!action) {
    return null
  }
  const who = member.person ? fullName(member.person) : member.email
  return (
    <span className={styles.linkAction}>
      {sent ? (
        <span role="status" className={styles.sent}>
          Email sent
        </span>
      ) : (
        <button
          type="button"
          className={`pill ${styles.rowButton}`}
          aria-disabled={sending}
          aria-label={`${action} to ${who}`}
          onClick={() => {
            if (!sending) {
              send.mutate()
            }
          }}
        >
          {label ?? action}
        </button>
      )}
      {failed && (
        <span role="alert" className={styles.rowError}>
          {sendErrorMessage(failed)}
        </span>
      )}
    </span>
  )
}

function sendErrorMessage(error: Error): string {
  if (error instanceof ApiError && error.code === 'mail_failed') {
    return 'The email couldn’t be sent. Try again.'
  }
  if (error instanceof ApiError && error.status === 404) {
    return 'This login is disabled or gone. Reload the page.'
  }
  return errorMessage(error)
}
