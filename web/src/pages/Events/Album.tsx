import { type UseQueryResult, useQuery, useQueryClient } from '@tanstack/react-query'
import { type ChangeEvent, type CSSProperties, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'

import { type AlbumItem, getAlbum, mediaKeys, uploadEventPhoto } from '../../api/media'
import { useToast } from '../../components/Toaster/Toaster'
import { errorMessage, refusedMessage } from '../../lib/errorMessage'
import { fullName } from '../../lib/names'
import { preparePhoto } from '../../lib/preparePhoto'
import styles from './EventPage.module.css'

// Before the links' hour runs out, so an open page never shows photos with stale ones.
const linksFresh = 50 * 60_000
// A photo that fails once its links are this old may have outlived them: the album is asked for again.
const linksRetryAfter = 5 * 60_000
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

// Asks for fresh links when a photo fails to load and the ones it has may have run out.
function useRefreshOnError(album: Album, eventID: string) {
  const queryClient = useQueryClient()
  return () => {
    if (Date.now() - album.dataUpdatedAt > linksRetryAfter) {
      // Not cancelling one under way: every expired photo fails at once, and one fresh read serves them all.
      void queryClient.invalidateQueries({ queryKey: mediaKeys.album(eventID) }, { cancelRefetch: false })
    }
  }
}

// The event's first photo; a dashed frame until there is one.
export function AlbumCover({ album, title, eventID }: { album: Album; title: string; eventID: string }) {
  const cover = album.data?.[0]
  const onError = useRefreshOnError(album, eventID)
  // A failed read is said under the story; the cover doesn't claim there are no photos.
  if (album.isPending || album.isError) {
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

// A video plays where it is; before the worker (Phase 6) there are none, but the album may meet one.
function Shown({ item, alt, onError, className }: { item: AlbumItem; alt: string; onError: () => void; className?: string }) {
  if (item.kind === 'video') {
    return <video src={item.url} aria-label={alt} controls preload="metadata" onError={onError} className={className} />
  }
  return <img src={item.url} alt={alt} draggable={false} onError={onError} className={className} />
}

// Everyone tagged in the album, A–Z, linked to their profiles.
export function InThesePhotos({ album }: { album: Album }) {
  const people = new Map<string, AlbumItem['people'][number]>()
  for (const item of album.data ?? []) {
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
  if (album.isError) {
    return (
      <p role="alert" className={styles.photosNote}>
        The photos couldn’t be loaded. {errorMessage(album.error)}
      </p>
    )
  }
  if (album.isPending || (items.length === 0 && !admin)) {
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
          {admin && <AddPhotos eventID={eventID} onDone={setStatus} />}
        </ul>
      </div>
    </section>
  )
}

// A dashed print that picks photos, then puts them in one after another, so "Adding… 3 of 5" counts real progress.
function AddPhotos({ eventID, onDone }: { eventID: string; onDone: (status: string) => void }) {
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
  const tell = (text: string) => (mounted.current ? onDone(text) : toast({ text }))

  async function onPick(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])]
    event.target.value = ''
    if (files.length === 0) {
      return
    }
    onDone('')
    let failed = 0
    let reason = ''
    for (const [i, file] of files.entries()) {
      if (mounted.current) {
        setAdding({ done: i, total: files.length })
      }
      let prepared
      try {
        prepared = await preparePhoto(file)
      } catch {
        failed++
        reason = 'It couldn’t be opened. Try a JPEG or PNG.'
        continue
      }
      try {
        await uploadEventPhoto(eventID, prepared)
      } catch (error) {
        failed++
        reason = error instanceof Error ? refusedMessage(error) : errorMessage(new Error())
      }
    }
    if (mounted.current) {
      setAdding(null)
    }
    await queryClient.invalidateQueries({ queryKey: mediaKeys.album(eventID) })
    const added = files.length - failed
    if (failed === 0) {
      tell(added === 1 ? 'Photo added.' : `${added} photos added.`)
    } else {
      tell(`${failed === 1 ? 'One photo wasn’t' : `${failed} photos weren’t`} added. ${reason}`)
    }
  }

  return (
    <li className={styles.addPrint}>
      <input ref={input} type="file" accept={photoTypes} multiple hidden onChange={onPick} />
      <button type="button" disabled={adding !== null} onClick={() => input.current?.click()}>
        {adding ? (
          <>
            <progress value={adding.done} max={adding.total} className={styles.bar} />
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
