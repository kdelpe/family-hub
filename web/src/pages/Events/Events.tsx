import { useIsMutating, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, m } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { onSessionEnded, sameSession, sessionGeneration } from '../../api/auth'
import { ApiError } from '../../api/client'
import { createEventKey, deleteEvent, eventKeys, eventsQuery, type FamilyEvent } from '../../api/events'
import { ConfirmDialog } from '../../components/ConfirmDialog/ConfirmDialog'
import { useToast } from '../../components/Toaster/Toaster'
import { PageHead } from '../../components/PageHead/PageHead'
import { errorMessage } from '../../lib/errorMessage'
import { useMotionPaused, useReducedMotion } from '../../lib/motion'
import { useSignedIn } from '../../lib/useSignedIn'
import { useAlbum } from './Album'
import styles from './Events.module.css'
import { NewEvent } from './NewEvent'
import { hideEvent, unhideEvent, usePendingRemovals } from './pendingRemovals'
import { whenItHappened } from './whenItHappened'

// Events (design-notes §4.5): one event at a time, the years down the side (owner's pick, 2026-12-18).
export function Events() {
  const events = useQuery(eventsQuery)
  const { user } = useSignedIn()
  const admin = user?.role === 'admin'
  const [adding, setAdding] = useState(false)
  // A fresh panel each time: reopened while the last one is still closing, it must not bring that one back.
  const [opened, setOpened] = useState(0)
  const saving = useIsMutating({ mutationKey: createEventKey }) > 0
  const [saved, setSaved] = useState<string | null>(null)
  const newButton = useRef<HTMLButtonElement>(null)
  const close = () => {
    setAdding(false)
    requestAnimationFrame(() => newButton.current?.focus())
  }

  const queryClient = useQueryClient()
  const toast = useToast()
  const [removing, setRemoving] = useState<FamilyEvent | null>(null)
  const [asking, setAsking] = useState(false)
  // Its × is gone once removed, so focus goes to + New event instead.
  const removed = useRef(false)
  const hidden = usePendingRemovals()
  const list = useMemo(() => (events.data ?? []).filter((e) => !hidden.has(e.id)), [events.data, hidden])
  const [, setParams] = useSearchParams()
  const show = (e: FamilyEvent) => setParams({ event: e.id }, { replace: true })
  // Undo may run after leaving Events; it then only puts the event back.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  // It leaves Events at once; the server is only told once Undo has run out.
  const remove = (gone: FamilyEvent) => {
    // Signed out or in as someone else during Undo: nothing is sent, and no answer is shown to them.
    const since = sessionGeneration()
    hideEvent(gone.id)
    toast({
      text: `Removed “${gone.title}”.`,
      undo: () => {
        unhideEvent(gone.id)
        if (mounted.current) {
          show(gone)
        }
      },
      onDone: () => {
        if (!sameSession(since)) {
          unhideEvent(gone.id)
          return
        }
        void deleteEvent(gone.id)
          .then(
            () => true,
            (error: unknown) => {
              if (error instanceof ApiError && error.status === 404) {
                return true
              }
              // A 401 means the session ended on the server: what was fetched as them goes, as for any save.
              if (error instanceof Error) {
                onSessionEnded(queryClient)(error, undefined, since)
              }
              if (!sameSession(since)) {
                return false
              }
              toast({ text: `Couldn’t remove “${gone.title}”. ${error instanceof Error ? errorMessage(error) : ''}`.trimEnd() })
              return false
            },
          )
          .then((done) => {
            if (done) {
              queryClient.setQueryData<FamilyEvent[]>(eventKeys.all, (all) => all?.filter((e) => e.id !== gone.id))
            }
            unhideEvent(gone.id)
            if (sameSession(since)) {
              void queryClient.invalidateQueries({ queryKey: eventKeys.all })
            }
          })
      },
    })
  }

  const reduced = useReducedMotion()
  const [motionPaused] = useMotionPaused()

  return (
    <main className={styles.page}>
      <title>Events — Pluviose Family Hub</title>
      <PageHead title="Gathered together" line="The moments we keep close.">
        {admin && (
          <button
            ref={newButton}
            type="button"
            aria-expanded={adding}
            disabled={saving}
            onClick={() => {
              setSaved(null)
              setOpened((n) => (adding ? n : n + 1))
              setAdding((open) => !open)
            }}
          >
            + New event
          </button>
        )}
      </PageHead>
      {/* One panel at a time: the next mounts once the last has gone, so their field ids never meet. */}
      <AnimatePresence mode="wait" initial={false}>
        {adding && (
          <m.div
            key={opened}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            // A height change isn't a transform, so MotionConfig doesn't skip it for reduced motion or Pause.
            transition={reduced || motionPaused ? { duration: 0 } : { type: 'spring', stiffness: 300, damping: 32 }}
            className={styles.panelOpening}
          >
            <NewEvent
              onClose={close}
              onSaved={(added) => {
                setSaved(added.title)
                show(added)
                close()
              }}
            />
          </m.div>
        )}
      </AnimatePresence>
      <p role="status" className={saved ? styles.saved : 'visually-hidden'}>
        {saved && `Saved “${saved}”.`}
      </p>
      {events.isPending ? (
        <p className={styles.muted}>Loading…</p>
      ) : events.isError ? (
        <p role="alert">{errorMessage(events.error)}</p>
      ) : !list.length ? (
        <p className={styles.muted}>No events yet.</p>
      ) : (
        <section aria-label="Family events" className={styles.scrapbook}>
          {list.map((item) => (
            <EventPrint key={item.id} event={item} onRemove={admin ? () => { removed.current = false; setRemoving(item); setAsking(true) } : undefined} />
          ))}
        </section>
      )}
      <ConfirmDialog
        open={asking}
        question={`Remove “${removing?.title ?? ''}”?`}
        note="It leaves Events for everyone. You’ll have a few seconds to undo."
        yes="Remove"
        no="Keep it"
        busy={false}
        onYes={() => {
          removed.current = true
          remove(removing!)
          setAsking(false)
        }}
        onCancel={() => setAsking(false)}
        focusAfterClose={() => (removed.current ? newButton.current : null)}
      />
    </main>
  )
}

function EventPrint({ event, onRemove }: { event: FamilyEvent; onRemove?: () => void }) {
  const album = useAlbum(event.id)
  const cover = album.data?.[0]
  const when = whenItHappened(event)
  const count = album.data?.length ?? 0
  return (
    <article className={styles.eventPrint}>
      <Link to={`/events/${event.id}`} className={styles.eventPhoto} aria-label={`Open ${event.title}`}>
        {cover ? (cover.kind === 'video' ? <video src={cover.url} preload="metadata" muted /> : <img src={cover.url} alt="" draggable={false} />) : <span>{album.isError ? 'Photos unavailable' : count ? '' : 'A moment to remember'}</span>}
      </Link>
      <div className={styles.eventWords}>
        <p className={styles.kicker}>{when || 'Family gathering'}{event.location && ` · ${event.location}`}</p>
        <h2><Link to={`/events/${event.id}`}>{event.title}</Link></h2>
        {event.description && <p>{event.description}</p>}
        <div className={styles.eventFoot}><span>{count ? `${count} ${count === 1 ? 'photo' : 'photos'}` : 'Open the album'}</span><Link to={`/events/${event.id}`}>View event →</Link></div>
        {onRemove && <button type="button" aria-label={`Remove “${event.title}”`} onClick={onRemove} className={styles.removeEvent}>Remove</button>}
      </div>
    </article>
  )
}
