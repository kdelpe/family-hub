import { useQuery } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { Navigate } from 'react-router'

import { type AccessRequestItem, adminKeys, listAccessRequests, membersQuery } from '../../api/admin'
import { useSignedIn } from '../../lib/useSignedIn'
import { Everyone, inviteExpired } from './Everyone'
import { type Approval, InviteForm } from './InviteForm'
import styles from './ManageAccess.module.css'
import { requestedWhen, Requests } from './Requests'

type Tab = 'requests' | 'invite' | 'everyone'

type Card = { id: Tab; number?: string; label: string; hint: string; icon: ReactNode }

const either = (n: number, one: string, many: string) => (n === 1 ? one : many)
const plural = (n: number, one: string, many: string) => `${n} ${either(n, one, many)}`

// Members & invites (design-notes §4.10).
export function ManageAccess({ now = new Date() }: { now?: Date }) {
  const { user } = useSignedIn()
  const [tab, setTab] = useState<Tab>('requests')
  const [approval, setApproval] = useState<Approval | null>(null)
  const members = useQuery({ ...membersQuery, enabled: user?.role === 'admin' })
  const requests = useQuery({
    queryKey: adminKeys.requests,
    queryFn: ({ signal }) => listAccessRequests({ signal }),
    enabled: user?.role === 'admin',
  })

  if (user && user.role !== 'admin') {
    return <Navigate to="/" replace />
  }

  const pending = requests.data?.filter((r) => r.status === 'pending')
  const oldest = pending?.reduce<AccessRequestItem | undefined>((a, r) => (!a || Date.parse(r.created_at) < Date.parse(a.created_at) ? r : a), undefined)
  const toResend = members.data?.filter((m) => inviteExpired(m, now)).length
  // Only logins that can sign in count as on the hub; the cards below still list everyone.
  const signedUp = members.data?.filter((m) => m.status === 'active')
  const admins = signedUp?.filter((m) => m.role === 'admin').length ?? 0

  const approve = (request: AccessRequestItem, personId?: string) => {
    setApproval((current) => ({ request, personId, n: (current?.n ?? 0) + 1 }))
    setTab('invite')
    // The focused button is about to be hidden; keyboard users carry on from the card they're taken to.
    document.getElementById('ma-tab-invite')?.focus()
  }

  const cards: Card[] = [
    {
      id: 'requests',
      ...(pending
        ? {
            number: String(pending.length),
            label: 'waiting for you',
            // Suggestions read as requested too, as the card is about how long they've waited.
            hint: oldest ? `Oldest: ${requestedWhen({ ...oldest, source: 'self' }, now).toLowerCase()}` : 'Nobody waiting',
          }
        : { label: 'Requests', hint: requests.error ? 'Couldn’t load the requests' : 'Loading…' }),
      icon: (
        <svg viewBox="0 0 24 24">
          <path d="M3 11l9-7 9 7" />
          <path d="M5 10v10h14V10" />
          <path d="M10 20v-5h4v5" />
        </svg>
      ),
    },
    {
      id: 'invite',
      ...(toResend
        ? { number: String(toResend), label: either(toResend, 'invite to resend', 'invites to resend'), hint: 'Or invite someone new' }
        : { label: 'Invite someone new', hint: 'Send an invitation' }),
      icon: (
        <svg viewBox="0 0 24 24">
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="M3 7l9 6 9-6" />
        </svg>
      ),
    },
    {
      id: 'everyone',
      ...(signedUp
        ? {
            number: String(signedUp.length),
            label: 'on the hub',
            hint: `${plural(admins, 'admin', 'admins')} · ${plural(signedUp.length - admins, 'member', 'members')}`,
          }
        : { label: 'Everyone', hint: members.error ? 'Couldn’t load the logins' : 'Loading…' }),
      icon: (
        <svg viewBox="0 0 24 24">
          <circle cx="9" cy="8" r="3.5" />
          <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
          <circle cx="17" cy="9" r="2.5" />
          <path d="M16 14.5a5 5 0 0 1 5.5 5.5" />
        </svg>
      ),
    },
  ]

  return (
    <main className={styles.page}>
      <title>Members & invites — Pluviose Family Hub</title>
      <h1 className="visually-hidden">Members &amp; invites</h1>

      <div role="tablist" aria-label="Sections" className={styles.cards}>
        {cards.map(({ id, number, label, hint, icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`ma-tab-${id}`}
            aria-label={number === undefined ? label : `${number} ${label}`}
            aria-describedby={`ma-hint-${id}`}
            aria-selected={tab === id}
            aria-controls={`ma-panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            onKeyDown={(event) => {
              const next = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
              if (next !== 0) {
                const to = cards[(cards.findIndex((c) => c.id === tab) + next + cards.length) % cards.length]!.id
                setTab(to)
                document.getElementById(`ma-tab-${to}`)?.focus()
              }
            }}
            className={[styles.card, styles[`card_${id}`], tab === id && styles.cardOn].filter(Boolean).join(' ')}
            onClick={() => setTab(id)}
          >
            <span aria-hidden="true" className={styles.cardIcon}>
              {icon}
            </span>
            <span className={styles.cardWords}>
              {number !== undefined && (
                <span aria-hidden="true" className={styles.cardNumber}>
                  {number}
                </span>
              )}
              <span aria-hidden="true" className={styles.cardLabel}>
                {label}
              </span>
              <span id={`ma-hint-${id}`} className={styles.cardHint}>
                {hint}
              </span>
            </span>
          </button>
        ))}
      </div>

      {/* All stay mounted, so an invite or resend still sending isn't lost by switching cards. */}
      <div role="tabpanel" id="ma-panel-requests" aria-labelledby="ma-tab-requests" hidden={tab !== 'requests'}>
        <Requests requests={requests} members={members} onApprove={approve} now={now} />
      </div>
      <div role="tabpanel" id="ma-panel-invite" aria-labelledby="ma-tab-invite" hidden={tab !== 'invite'}>
        <InviteForm members={members} approval={approval} now={now} />
      </div>
      <div role="tabpanel" id="ma-panel-everyone" aria-labelledby="ma-tab-everyone" hidden={tab !== 'everyone'}>
        <Everyone members={members} now={now} />
      </div>
    </main>
  )
}
