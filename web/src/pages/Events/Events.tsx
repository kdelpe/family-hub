import { useIsMutating, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, m } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'

import { onSessionEnded, sameSession, sessionGeneration } from '../../api/auth'
import { ApiError } from '../../api/client'
import { createEventKey, deleteEvent, eventKeys, eventsQuery, type FamilyEvent } from '../../api/events'
import { ConfirmDialog } from '../../components/ConfirmDialog/ConfirmDialog'
import { useToast } from '../../components/Toaster/Toaster'
import { PageHead } from '../../components/PageHead/PageHead'
import { errorMessage } from '../../lib/errorMessage'
import { useMotionPaused, useReducedMotion } from '../../lib/motion'
import { useSignedIn } from '../../lib/useSignedIn'
import { coversQuery, type EventCover, linksRetryAfter, mediaKeys } from '../../api/media'
import { InThesePhotos } from './Album'
import styles from './Events.module.css'
import { NewEvent } from './NewEvent'
import { hideEvent, unhideEvent, usePendingRemovals } from './pendingRemovals'
import { whenItHappened } from './whenItHappened'

// Events (design-notes §4.5): every event as a print in a family scrapbook (owner's redesign, 2026-12-30).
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
  // Every cover in one read, not an album per event (design-notes §4.5).
  const covers = useQuery(coversQuery)
  const coverOf = useMemo(() => new Map((covers.data ?? []).map((c) => [c.event_id, c])), [covers.data])
  // An expired link fails every cover at once; one fresh read serves them all.
  const refreshCovers = () => {
    if (Date.now() - covers.dataUpdatedAt > linksRetryAfter) {
      void queryClient.invalidateQueries({ queryKey: mediaKeys.covers }, { cancelRefetch: false })
    }
  }
  // Back from an event lands on its print, focused so it's in view, not at the top of a long scrapbook.
  const cameFrom = (useLocation().state as { print?: string } | null)?.print
  // A failed read hides the prints; focus waits for them to come back.
  const shown = events.isSuccess && list.length > 0
  useEffect(() => {
    if (cameFrom && shown) {
      document.querySelector<HTMLElement>(`#event-${CSS.escape(cameFrom)} a`)?.focus()
    }
  }, [cameFrom, shown])
  // It leaves Events at once; the server is only told once Undo has run out.
  const remove = (gone: FamilyEvent) => {
    // Signed out or in as someone else during Undo: nothing is sent, and no answer is shown to them.
    const since = sessionGeneration()
    hideEvent(gone.id)
    toast({
      text: `Removed “${gone.title}”.`,
      undo: () => unhideEvent(gone.id),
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
    <main data-still={motionPaused || undefined} className={styles.page}>
      <title>Events — Pluviose Family Hub</title>
      <PageHead title="Events" quiet>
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
        <>
          {covers.isError && !covers.data && <p role="alert">The photos couldn’t be loaded. {errorMessage(covers.error)}</p>}
          <section aria-label="Family events" className={styles.scrapbook}>
            {list.map((item) => (
              <EventPrint
                key={item.id}
                event={item}
                cover={coverOf.get(item.id)}
                loaded={covers.data !== undefined}
                onCoverError={refreshCovers}
                onRemove={
                  admin
                    ? () => {
                        removed.current = false
                        setRemoving(item)
                        setAsking(true)
                      }
                    : undefined
                }
              />
            ))}
          </section>
        </>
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

function EventPrint({
  event,
  cover,
  loaded,
  onCoverError,
  onRemove,
}: {
  event: FamilyEvent
  cover: EventCover | undefined
  loaded: boolean
  onCoverError: () => void
  onRemove?: () => void
}) {
  const when = whenItHappened(event)
  const page = `/events/${event.id}`
  return (
    <article className={styles.eventPrint} aria-labelledby={`event-${event.id}`}>
      {/* The title is the one link a keyboard or screen reader meets; the photo and the foot are for the mouse. */}
      <Link to={page} tabIndex={-1} aria-hidden="true" className={styles.eventPhoto}>
        {cover ? (
          cover.kind === 'video' ? (
            <video src={cover.url} preload="metadata" muted onError={onCoverError} />
          ) : (
            <img src={cover.url} alt="" draggable={false} onError={onCoverError} />
          )
        ) : (
          loaded && <span>A moment to remember</span>
        )}
      </Link>
      <div className={styles.eventWords}>
        <p className={styles.kicker}>
          {when || 'Family gathering'}
          {event.location && ` · ${event.location}`}
        </p>
        <h2 id={`event-${event.id}`}>
          <Link to={page}>{event.title}</Link>
        </h2>
        {event.description && <p className={styles.story}>{event.description}</p>}
        {cover && <InThesePhotos people={cover.people} />}
        <div className={styles.eventFoot}>
          <span>{loaded && (cover ? albumSize(cover) : 'Open the album')}</span>
          <Link to={page} tabIndex={-1} aria-hidden="true">
            View event →
          </Link>
        </div>
        {onRemove && (
          <button type="button" aria-label={`Remove “${event.title}”`} onClick={onRemove} className={styles.removeEvent}>
            Remove
          </button>
        )}
      </div>
    </article>
  )
}

const albumSize = ({ photos, videos }: EventCover) =>
  [photos && `${photos} ${photos === 1 ? 'photo' : 'photos'}`, videos && `${videos} ${videos === 1 ? 'video' : 'videos'}`].filter(Boolean).join(' · ')
