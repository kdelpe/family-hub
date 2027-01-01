import { type UseQueryResult, useQuery, useQueryClient } from '@tanstack/react-query'
import { type ChangeEvent, type CSSProperties, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'

import { onSessionEnded, sameSession, sessionGeneration } from '../../api/auth'
import { type AlbumItem, getAlbum, linksFresh, linksRetryAfter, mediaKeys, SessionChanged, type TaggedPerson, uploadEventPhoto } from '../../api/media'
import { useToast } from '../../components/Toaster/Toaster'
import { errorMessage, refusedMessage } from '../../lib/errorMessage'
import { fullName } from '../../lib/names'
import { preparePhoto } from '../../lib/preparePhoto'
import styles from './EventPage.module.css'
import { useOpenPhoto } from './Viewer'

// One row of prints at first (owner's pick, 2026-12-17); Show all opens the rest in place.
const firstRow = 4
const namesShown = 4
// Set askew like the timeline's prints, each its own way.
const tilts = ['-1.1deg', '0.8deg', '-0.5deg', '1deg', '-0.8deg', '0.4deg']
// What the server stores as is; an iPhone hands over a JPEG when HEIC isn't asked for.
const photoTypes = 'image/jpeg,image/png,image/webp'

type Album = UseQueryResult<AlbumItem[]>

export function useAlbum(eventID: string | null) {
  return useQuery({
    queryKey: mediaKeys.album(eventID ?? ''),
    queryFn: ({ signal }) => getAlbum(eventID!, { signal }),
    enabled: eventID !== null,
    staleTime: linksFresh,
    gcTime: linksFresh,
  })
}

export function useRefreshOnError(album: Album, eventID: string) {
  const queryClient = useQueryClient()
  return () => {
    if (Date.now() - album.dataUpdatedAt > linksRetryAfter) {
      // Not cancelling one under way: every expired photo fails at once, and one fresh read serves them all.
      void queryClient.invalidateQueries({ queryKey: mediaKeys.album(eventID) }, { cancelRefetch: false })
    }
  }
}

export function AlbumCover({ album, title, eventID }: { album: Album; title: string; eventID: string }) {
  const cover = album.data?.[0]
  const onError = useRefreshOnError(album, eventID)
  // A failed first read is said under the story; the cover doesn't claim there are no photos.
  if (album.data === undefined) {
    return <div className={styles.cover} />
  }
  if (!cover) {
    return (
      <div className={`${styles.cover} ${styles.coverEmpty}`}>
        <p className={styles.coverNote}>
          <b>No photos or videos yet</b>
          The first photo added becomes the cover.
        </p>
      </div>
    )
  }
  return (
    <div className={styles.cover}>
      <Shown item={cover} alt={cover.caption ?? `The cover of ${title}`} onError={onError} className={styles.coverPhoto} />
    </div>
  )
}

// Each opens in the viewer, which plays a video; before the worker (Phase 6) there are none, but the album may meet one.
function Shown({ item, alt, onError, className }: { item: AlbumItem; alt: string; onError: () => void; className?: string }) {
  const open = useOpenPhoto()
  return (
    <button type="button" data-photo={item.id} onClick={() => open(item.id)} className={`${styles.opens} ${className ?? ''}`}>
      {item.kind === 'video' ? (
        <>
          <video src={item.url} aria-label={alt} preload="metadata" onError={onError} />
          <span className={styles.plays} aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 5v14l11-7z" />
            </svg>
          </span>
        </>
      ) : (
        <img src={item.url} alt={alt} draggable={false} onError={onError} />
      )}
    </button>
  )
}

export function InThesePhotos({ album, people: given }: { album?: Album; people?: TaggedPerson[] }) {
  const people = new Map<string, TaggedPerson>((given ?? []).map((p) => [p.id, p]))
  for (const item of album?.data ?? []) {
    for (const p of item.people) {
      people.set(p.id, p)
    }
  }
  const sorted = [...people.values()].sort((a, b) => fullName(a).localeCompare(fullName(b)))
  if (sorted.length === 0) {
    return null
  }
  const shown = sorted.slice(0, namesShown)
  const more = sorted.length - shown.length
  return (
    <p className={styles.inThese}>
      In these photos:{' '}
      {shown.map((p, i) => (
        <span key={p.id}>
          {i > 0 && (i === shown.length - 1 && more === 0 ? ' and ' : ', ')}
          <Link to={`/people/${p.id}`}>{fullName(p)}</Link>
        </span>
      ))}
      {more > 0 && ` and ${more} more`}
    </p>
  )
}

// The prints after the cover. For admins the row ends with a dashed print that adds more (owner, 2026-12-17).
export function Album({ eventID, title, album, admin }: { eventID: string; title: string; album: Album; admin: boolean }) {
  const [all, setAll] = useState(false)
  const [status, setStatus] = useState('')
  const items = album.data ?? []
  const rest = items.slice(1)
  // The Add print takes the row's last place, so the row stays one row.
  const inFirstRow = admin ? firstRow - 1 : firstRow
  const shown = all ? rest : rest.slice(0, inFirstRow)
  const onError = useRefreshOnError(album, eventID)
  // A failed refresh keeps the photos already shown.
  if (album.data === undefined && album.isError) {
    return (
      <p role="alert" className={styles.photosNote}>
        The photos couldn’t be loaded. {errorMessage(album.error)}
      </p>
    )
  }
  // A member with only a cover has nothing more to see here.
  if (album.isPending || (rest.length === 0 && !admin)) {
    return null
  }
  return (
    <section aria-labelledby="album-heading" className={styles.photos}>
      <div className={styles.photosLabel}>
        <h2 id="album-heading" className={styles.photosTitle}>
          Photos and videos · {items.length}
        </h2>
        {/* Beside the count rather than under the row, so the page fits one screen (owner, 2026-12-17). */}
        {!all && rest.length > inFirstRow && (
          <button type="button" onClick={() => setAll(true)} className={styles.showAll}>
            Show all {items.length} photos
          </button>
        )}
        <span role="status" className={styles.addStatus}>
          {status}
        </span>
      </div>
      <div className={styles.printsBox}>
        <ul className={styles.prints}>
          {shown.map((item, i) => (
            <li key={item.id} className={styles.print} style={{ '--tilt': tilts[i % tilts.length] } as CSSProperties}>
              <figure>
                <Shown item={item} alt={item.caption ?? `A photo from ${title}`} onError={onError} />
                {(item.caption || item.people.length > 0) && (
                  <figcaption>
                    {item.caption}
                    {item.people.length > 0 && <small>{item.people.map((p) => p.nickname ?? p.first_name).join(', ')}</small>}
                  </figcaption>
                )}
              </figure>
            </li>
          ))}
          {admin && (
            <AddPhotos
              eventID={eventID}
              onDone={(text, added) => {
                setStatus(text)
                // New photos go last; opened, the row shows them instead of hiding them behind Show all.
                if (added > 0) {
                  setAll(true)
                }
              }}
            />
          )}
        </ul>
      </div>
    </section>
  )
}

// A dashed print that picks photos, then puts them in one after another, so "Adding… 3 of 5" counts real progress.
function AddPhotos({ eventID, onDone }: { eventID: string; onDone: (status: string, added: number) => void }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [adding, setAdding] = useState<{ done: number; total: number } | null>(null)
  // Adding outlives the page (Back, another event): the result then goes to a toast.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const tell = (text: string, added: number) => (mounted.current ? onDone(text, added) : toast({ text }))

  async function onPick(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])]
    event.target.value = ''
    if (files.length === 0) {
      return
    }
    // Another tab may sign someone else in meanwhile: what's left then stops, and nobody is told of it.
    const since = sessionGeneration()
    onDone('', 0)
    // Busy until the result is told, the album's refresh included, so a second batch can't start meanwhile and have
    // this one's result replace its own.
    try {
      let failed = 0
      const reasons = new Set<string>()
      for (const [i, file] of files.entries()) {
        if (!sameSession(since)) {
          break
        }
        if (mounted.current) {
          setAdding({ done: i, total: files.length })
        }
        let prepared
        try {
          prepared = await preparePhoto(file)
        } catch {
          failed++
          reasons.add('One couldn’t be opened: try a JPEG or PNG.')
          continue
        }
        try {
          await uploadEventPhoto(eventID, prepared, since)
        } catch (error) {
          if (error instanceof SessionChanged) {
            break
          }
          // Signed out (a 401): sends them to sign in, and the session change below ends the batch.
          if (error instanceof Error) {
            onSessionEnded(queryClient)(error, undefined, since)
            if (!sameSession(since)) {
              break
            }
          }
          failed++
          reasons.add(error instanceof Error ? refusedMessage(error) : errorMessage(new Error()))
        }
      }
      if (!sameSession(since)) {
        return
      }
      void queryClient.invalidateQueries({ queryKey: mediaKeys.covers })
      await queryClient.invalidateQueries({ queryKey: mediaKeys.album(eventID) })
      // Someone else may have signed in while the album was read again.
      if (!sameSession(since)) {
        return
      }
      const added = files.length - failed
      if (failed === 0) {
        tell(added === 1 ? 'Photo added.' : `${added} photos added.`, added)
      } else {
        tell(`${failed === 1 ? 'One photo wasn’t' : `${failed} photos weren’t`} added. ${[...reasons].join(' ')}`, added)
      }
    } finally {
      if (mounted.current) {
        setAdding(null)
      }
    }
  }

  return (
    <li className={styles.addPrint}>
      <input ref={input} type="file" accept={photoTypes} multiple hidden onChange={onPick} />
      <button type="button" disabled={adding !== null} onClick={() => input.current?.click()}>
        {adding ? (
          <>
            <progress value={adding.done} max={adding.total} aria-label="Photos added so far" className={styles.bar} />
            Adding… {adding.done + 1} of {adding.total}
          </>
        ) : (
          <>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            Add photos or videos
          </>
        )}
      </button>
    </li>
  )
}
