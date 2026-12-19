import { useQuery } from '@tanstack/react-query'
import { useLayoutEffect, useRef } from 'react'
import { createSearchParams, Link, useParams } from 'react-router'

import { eventsQuery, type FamilyEvent } from '../../api/events'
import { year } from '../../lib/dates'
import { errorMessage } from '../../lib/errorMessage'
import { useSignedIn } from '../../lib/useSignedIn'
import { Album, AlbumCover, InThesePhotos, useAlbum, useRefreshOnError } from './Album'
import { Viewer } from './Viewer'
import { usePendingRemovals } from './pendingRemovals'
import { whenItHappened } from './whenItHappened'
import styles from './EventPage.module.css'

// One event's own page (design-notes §4.5a, owner's pick 2026-12-17): the cover beside the story, then the album.
export function EventPage() {
  const { id = '' } = useParams()
  const admin = useSignedIn().user?.role === 'admin'
  const pageRef = useRef<HTMLElement>(null)
  // The timeline's list: usually already loaded, and it gives the events either side.
  const events = useQuery(eventsQuery)
  // As on the timeline: one being removed (its Undo still showing) is already gone.
  const hidden = usePendingRemovals()
  const list = (events.data ?? []).filter((e) => !hidden.has(e.id))
  const at = list.findIndex((e) => e.id === id)
  const event = list[at]
  const newer = list[at - 1]
  const older = list[at + 1]
  // At once with the events, not after: the album answers 404 for one that isn't there.
  const album = useAlbum(id || null)
  const y = event && year(event.date, event.date_precision)
  const refreshAlbum = useRefreshOnError(album, id)

  // Newer and Older sit at the bottom; the next event starts at its top, and so does Tab from a followed link,
  // including one that's gone because the next event is at an end of the timeline (focus then falls to the body).
  useLayoutEffect(() => {
    if (document.scrollingElement) {
      document.scrollingElement.scrollTop = 0
    }
    const page = pageRef.current
    const focused = document.activeElement
    if (page && page !== focused && (focused === document.body || page.contains(focused))) {
      page.focus({ preventScroll: true })
    }
  }, [id])

  return (
    <main ref={pageRef} tabIndex={-1} className={styles.page}>
      <title>{`${event?.title ?? 'Event'} — Pluviose Family Hub`}</title>
      <Link to={`/events?${createSearchParams({ event: id })}`} className={styles.back}>
        ‹ Events
      </Link>
      {events.isPending ? (
        <p className={styles.muted}>Loading…</p>
      ) : events.isError ? (
        <p role="alert">{errorMessage(events.error)}</p>
      ) : !event ? (
        <p className={styles.muted}>This event isn’t in the album. It may have been removed.</p>
      ) : (
        <>
          <article className={styles.album}>
            {y && (
              <span aria-hidden="true" className={styles.bigYear}>
                {y.replace('c. ', '')}
              </span>
            )}
            <div className={styles.top}>
              <AlbumCover album={album} title={event.title} eventID={event.id} />
              <div className={styles.body}>
                <p className={styles.kicker}>
                  {[y, album.data?.length && `${album.data.length} ${album.data.length === 1 ? 'PHOTO' : 'PHOTOS'}`].filter(Boolean).join(' · ')}
                </p>
                <h1 className={styles.title}>{event.title}</h1>
                <When event={event} />
                {event.description && <p className={styles.story}>{event.description}</p>}
                <InThesePhotos album={album} />
              </div>
            </div>
            <Album key={event.id} eventID={event.id} title={event.title} album={album} admin={admin} />
          </article>
          <Viewer
            eventID={event.id}
            title={event.title}
            items={album.data ?? []}
            loaded={album.data !== undefined}
            admin={admin}
            onBroken={refreshAlbum}
          />
          {(newer || older) && (
            <nav aria-label="Other events" className={styles.nav}>
              <Neighbor event={newer} label="‹ Newer" />
              <Neighbor event={older} label="Older ›" older />
            </nav>
          )}
        </>
      )}
    </main>
  )
}

function When({ event }: { event: FamilyEvent }) {
  const when = whenItHappened(event)
  return (when || event.location) && <p className={styles.when}>{[when, event.location].filter(Boolean).join(' · ')}</p>
}

function Neighbor({ event, label, older = false }: { event?: FamilyEvent; label: string; older?: boolean }) {
  if (!event) {
    return <span />
  }
  const y = year(event.date, event.date_precision)
  return (
    <Link to={`/events/${event.id}`} className={older ? `${styles.neighbor} ${styles.older}` : styles.neighbor}>
      <small>{label}</small>
      <span>{y ? `${event.title} · ${y}` : event.title}</span>
    </Link>
  )
}
