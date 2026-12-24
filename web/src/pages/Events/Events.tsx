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
import { monthAndDay, year } from '../../lib/dates'
import { errorMessage } from '../../lib/errorMessage'
import { useMotionPaused, useReducedMotion } from '../../lib/motion'
import { useSignedIn } from '../../lib/useSignedIn'
import { InThesePhotos, useAlbum, useRefreshOnError } from './Album'
import styles from './Events.module.css'
import { NewEvent } from './NewEvent'
import { hideEvent, unhideEvent, usePendingRemovals } from './pendingRemovals'
import { whenItHappened } from './whenItHappened'

// Beside the year down the side: "Nov 26", "Jul", or nothing when only the year is known.
const shortDate = (event: FamilyEvent) => {
  if (event.date_precision !== 'day' && event.date_precision !== 'month') {
    return ''
  }
  const { month, day } = monthAndDay(event.date!)
  return event.date_precision === 'day' ? `${month} ${day}` : month
}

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
  // The event shown is in the address, so Back from its page returns to it; replaced, so Back still leaves Events.
  const [params, setParams] = useSearchParams()
  const found = list.findIndex((e) => e.id === params.get('event'))
  const at = found === -1 ? 0 : found
  const event = list[at]
  const show = (e: FamilyEvent | undefined) => e && setParams({ event: e.id }, { replace: true })
  // The newest, when none is named, goes in the address too, so Back from its page returns to it.
  useEffect(() => {
    if (found === -1 && event && events.isSuccess && !events.isFetching) {
      setParams({ event: event.id }, { replace: true })
    }
  }, [found, event, events.isSuccess, events.isFetching, setParams])
  // Undo may run after leaving Events; it then only puts the event back.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  // Newer and Older go with the chapter they're in, so focus follows into the next one.
  const focusChapterRef = useRef(false)
  const yearsList = useRef<HTMLOListElement>(null)
  useEffect(() => {
    yearsList.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    // Again when the list comes back after a failed reread replaced it.
  }, [event?.id, events.isError])

  // It leaves Events at once; the server is only told once Undo has run out.
  const remove = (gone: FamilyEvent) => {
    // Signed out or in as someone else during Undo: nothing is sent, and no answer is shown to them.
    const since = sessionGeneration()
    show(list[at + 1] ?? list[at - 1])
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
      <PageHead title="Events" line="Every gathering, year by year.">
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
      ) : !event ? (
        <p className={styles.muted}>No events yet.</p>
      ) : (
        <div className={styles.chapters}>
          <nav aria-label="Years" className={styles.years}>
            <ol ref={yearsList}>
              {list.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    aria-current={e.id === event.id ? 'true' : undefined}
                    onClick={() => show(e)}
                    className={styles.yearRow}
                  >
                    <span className={styles.yearNum}>{year(e.date, e.date_precision) ?? 'Undated'}</span>{' '}
                    <span className={styles.yearShort}>{shortDate(e)}</span>
                    <span className="visually-hidden">, {e.title}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          <AnimatePresence mode="wait" initial={false}>
            <Chapter
              key={event.id}
              event={event}
              place={`${at + 1} of ${list.length}`}
              newer={list[at - 1]}
              older={list[at + 1]}
              onShow={(e) => {
                focusChapterRef.current = true
                show(e)
              }}
              focusRef={focusChapterRef}
              onRemove={
                admin
                  ? () => {
                      removed.current = false
                      setRemoving(event)
                      setAsking(true)
                    }
                  : undefined
              }
            />
          </AnimatePresence>
        </div>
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

function Chapter({
  event,
  place,
  newer,
  older,
  onShow,
  focusRef,
  onRemove,
}: {
  event: FamilyEvent
  place: string
  newer?: FamilyEvent
  older?: FamilyEvent
  onShow: (e: FamilyEvent) => void
  focusRef: { current: boolean }
  onRemove?: () => void
}) {
  const album = useAlbum(event.id)
  const self = useRef<HTMLElement>(null)
  useEffect(() => {
    if (focusRef.current) {
      focusRef.current = false
      self.current?.focus()
    }
  }, [focusRef])
  const onError = useRefreshOnError(album, event.id)
  const cover = album.data?.[0]
  const count = album.data?.length ?? 0
  const y = year(event.date, event.date_precision)
  const when = whenItHappened(event)
  const page = `/events/${event.id}`
  return (
    <m.article
      ref={self}
      tabIndex={-1}
      aria-label={event.title}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: 0.12 } }}
      transition={{ type: 'spring', stiffness: 300, damping: 32 }}
      className={styles.chapter}
    >
      {y && (
        <span aria-hidden="true" className={styles.bigYear}>
          {y.replace('c. ', '')}
        </span>
      )}
      <div className={styles.spread}>
        <Link to={page} tabIndex={-1} aria-hidden="true" className={styles.print}>
          {cover ? (
            cover.kind === 'video' ? (
              <video src={cover.url} preload="metadata" muted onError={onError} />
            ) : (
              <img src={cover.url} alt="" draggable={false} onError={onError} />
            )
          ) : (
            album.data && <span className={styles.noPhotos}>No photos or videos yet</span>
          )}
        </Link>
        <div className={styles.words}>
          <p className={styles.kicker}>
            {place}
            {y && <span className={styles.kickerYear}> · {y}</span>}
          </p>
          <h2 className={styles.chapterTitle}>
            <Link to={page}>{event.title}</Link>
          </h2>
          {(when || event.location) && <p className={styles.when}>{[when, event.location].filter(Boolean).join(' · ')}</p>}
          {event.description && <p className={styles.story}>{event.description}</p>}
          {album.isError && !album.data && <p role="alert">The photos couldn’t be loaded. {errorMessage(album.error)}</p>}
          <InThesePhotos album={album} />
          <div className={styles.chapterActions}>
            <Link to={page} className={`pill ${styles.seeAll}`}>
              {count > 0 ? `See all ${count} ${count === 1 ? 'photo' : 'photos'} ›` : 'Open the event ›'}
            </Link>
            {onRemove && (
              <button type="button" aria-label={`Remove “${event.title}”`} onClick={onRemove} className={styles.removeEvent}>
                Remove
              </button>
            )}
          </div>
        </div>
      </div>
      {(newer || older) && (
        <div className={styles.neighbors}>
          <Neighbor event={newer} label="‹ Newer" onShow={onShow} />
          <Neighbor event={older} label="Older ›" onShow={onShow} older />
        </div>
      )}
    </m.article>
  )
}

function Neighbor({ event, label, onShow, older = false }: { event?: FamilyEvent; label: string; onShow: (e: FamilyEvent) => void; older?: boolean }) {
  if (!event) {
    return <span />
  }
  const y = year(event.date, event.date_precision)
  return (
    <button type="button" onClick={() => onShow(event)} className={older ? `${styles.neighbor} ${styles.older}` : styles.neighbor}>
      <small>{label}</small>
      <span>{y ? `${event.title} · ${y}` : event.title}</span>
    </button>
  )
}
