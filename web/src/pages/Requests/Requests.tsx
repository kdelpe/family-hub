import { useQuery } from '@tanstack/react-query'
import * as Tabs from '@radix-ui/react-tabs'
import { m } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { type ContactRequest, myRequestsQuery, NotYoursError, RelinkedError } from '../../api/contacts'
import { treeQuery } from '../../api/tree'
import { addedOn } from '../../lib/dates'
import { errorMessage } from '../../lib/errorMessage'
import { relationsTo } from '../../lib/relation'
import { useSignedIn } from '../../lib/useSignedIn'
import { type Answer, AnsweredRow, type Asker, firstName, RequestRow, SharedRow, yourDetail } from './RequestRows'
import styles from './Requests.module.css'

type Tab = 'waiting' | 'answered' | 'shared'

// design-notes §4.8a: requests for your details, on their own page, in the Open house look (owner's pick B, 2026-12-21).
export function Requests() {
  const { user } = useSignedIn()
  const personId = user?.person_id ?? null
  return (
    <main className={styles.page}>
      <title>Requests — Pluviose Family Hub</title>
      <span aria-hidden="true" className={styles.watermark}>
        Requests
      </span>
      <div className={styles.heading}>
        <span className={styles.eyebrow}>Your details</span>
        <h1 className={styles.title}>Requests</h1>
      </div>
      {personId ? (
        // Keyed by person: answers given for one person never stay for another after a relink.
        <RequestTabs key={personId} personId={personId} />
      ) : (
        <p className={styles.unlinked}>Your login isn’t linked to you in the tree yet, so nobody can ask for your details.</p>
      )}
    </main>
  )
}

function RequestTabs({ personId, now = new Date() }: { personId: string; now?: Date }) {
  const requests = useQuery(myRequestsQuery(personId))
  const tree = useQuery(treeQuery)
  const relations = useMemo(() => (tree.data ? relationsTo(tree.data, personId) : null), [tree.data, personId])
  const photos = useMemo(() => new Map(tree.data?.persons.map((p) => [p.id, p.avatar_media_id])), [tree.data])
  const asker = (r: ContactRequest): Asker => ({ relation: relations?.get(r.from.person_id), mediaID: photos.get(r.from.person_id) })
  const when = (r: ContactRequest) => addedOn(r.created_at, now)
  const [tab, setTab] = useState<Tab>('waiting')
  // Answered on this visit: each stays in Waiting, saying what happened, until the page is left.
  const [answered, setAnswered] = useState<{ request: ContactRequest; answer: Answer }[]>([])
  const [stopped, setStopped] = useState<ContactRequest | null>(null)
  // The shared row it was on is gone, so keyboard focus lands on what happened.
  const stoppedRef = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (stopped) {
      stoppedRef.current?.focus()
    }
  }, [stopped])
  const rows = requests.error instanceof NotYoursError ? [] : (requests.data ?? [])
  const justAnswered = (r: ContactRequest) => answered.find((a) => a.request.id === r.id)
  // Kept from this visit's answers, not the list, so a reread that fails or drops one doesn't take it away.
  const waiting = [...rows.filter((r) => r.status === 'pending' && !justAnswered(r)), ...answered.map((a) => a.request)].sort(
    (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at),
  )
  // Newest answer first.
  const decided = (r: ContactRequest) => Date.parse(r.decided_at ?? r.created_at)
  const past = rows.filter((r) => r.status !== 'pending' && !justAnswered(r)).sort((a, b) => decided(b) - decided(a))
  const shared = rows.filter((r) => r.status === 'shared')
  const count = rows.filter((r) => r.status === 'pending').length

  const tabs: { id: Tab; label: string; count: number; aria?: string }[] = [
    { id: 'waiting', label: 'Waiting', count, aria: `Waiting, ${count} ${count === 1 ? 'request' : 'requests'}` },
    { id: 'answered', label: 'Answered', count: 0 },
    { id: 'shared', label: 'Shared with', count: shared.length, aria: `Shared with, ${shared.length}` },
  ]

  let body
  // Rows kept from before a relink are someone else's: nothing shows, this visit's answers included, until it's settled.
  const notYours = requests.error instanceof NotYoursError || requests.error instanceof RelinkedError
  if (requests.isPending || requests.error instanceof RelinkedError) {
    body = <p className={styles.empty}>Loading…</p>
  } else if (requests.error instanceof NotYoursError) {
    body = (
      <p role="alert" className={styles.empty}>
        {errorMessage(requests.error)}
      </p>
    )
  } else if (requests.isError && !requests.data) {
    // A failed reread keeps the list it had.
    body = (
      <p role="alert" className={styles.empty}>
        {errorMessage(requests.error)}
      </p>
    )
  } else if (tab === 'waiting') {
    body = waiting.length ? (
      <ul className={styles.list}>
        {waiting.map((request) => (
          <RequestRow
            key={request.id}
            personId={personId}
            request={request}
            asker={asker(request)}
            when={when(request)}
            answer={justAnswered(request)?.answer}
            onAnswered={(a) => setAnswered((list) => [...list, { request, answer: a }])}
          />
        ))}
      </ul>
    ) : (
      <p className={styles.empty}>No requests right now.</p>
    )
  } else if (tab === 'answered') {
    body = past.length ? (
      <ul className={styles.list}>
        {past.map((request) => (
          <AnsweredRow key={request.id} request={request} asker={asker(request)} when={when(request)} />
        ))}
      </ul>
    ) : (
      <p className={styles.empty}>Nothing answered yet.</p>
    )
  } else {
    body = shared.length ? (
      <ul className={styles.list}>
        {shared.map((request) => (
          <SharedRow
            key={request.id}
            personId={personId}
            request={request}
            asker={asker(request)}
            onStopped={() => {
              setStopped(request)
              // A share given on this visit and then taken back no longer says "Shared with".
              setAnswered((list) => list.filter((a) => a.request.id !== request.id))
            }}
          />
        ))}
      </ul>
    ) : (
      <p className={styles.empty}>You haven’t shared your details with anyone.</p>
    )
  }

  return (
    <>
      <Tabs.Root value={tab} onValueChange={(v) => setTab(v as Tab)}>
        <Tabs.List aria-label="Requests" className={styles.tabs}>
          {tabs.map((t) => (
            <Tabs.Trigger
              key={t.id}
              value={t.id}
              // One panel serves all three tabs, so each points at it rather than at a panel per tab.
              aria-controls="requests-panel"
              aria-label={t.count > 0 ? t.aria : undefined}
              className={styles.tab}
            >
              {tab === t.id && <m.span layoutId="requests-tab-pill" className={styles.tabPill} transition={{ type: 'spring', stiffness: 380, damping: 32 }} />}
              {t.label}
              {t.count > 0 && (
                <span aria-hidden="true" className={t.id === 'waiting' ? `${styles.count} ${styles.countWaiting}` : styles.count}>
                  {t.count}
                </span>
              )}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value={tab} id="requests-panel">
          {/* A failed reread keeps the rows it had, saying so. */}
          {requests.isError && requests.data && !notYours && (
            <p role="alert" className={styles.reread}>
              {errorMessage(requests.error)}
            </p>
          )}
          <div className={styles.card}>{body}</div>
          <span ref={stoppedRef} tabIndex={-1} role="status" className={styles.stopped}>
            {stopped && !notYours && `Stopped sharing your ${yourDetail[stopped.kind]} with ${firstName(stopped.from.name)}.`}
          </span>
        </Tabs.Content>
      </Tabs.Root>
      <p className={styles.note}>
        Sharing shows that one person every detail of that kind you’ve set to “Family can ask”, including ones you add
        later. You can stop sharing any time.
      </p>
    </>
  )
}
