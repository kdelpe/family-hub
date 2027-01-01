import * as Dialog from '@radix-ui/react-dialog'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'

import { onSessionEnded, sameSession, sessionGeneration } from '../../api/auth'
import { type AlbumItem, deleteMedia, mediaKeys, type TaggedPerson, updateMedia } from '../../api/media'
import { treeQuery } from '../../api/tree'
import { ConfirmDialog } from '../../components/ConfirmDialog/ConfirmDialog'
import { useToast } from '../../components/Toaster/Toaster'
import { errorMessage, refusedMessage } from '../../lib/errorMessage'
import { fullName, fullNameAndNickname, personMatches } from '../../lib/names'
import styles from './Viewer.module.css'

// A swipe shorter than this is a tap, or a hand that wobbled.
const swipeDistance = 60
const maxCaptionLength = 2000
const suggestions = 6

// Opening a photo puts it in the address, so Back closes the viewer and a link opens that photo (owner, 2026-12-17).
export function useOpenPhoto() {
  const navigate = useNavigate()
  return (id: string) => navigate({ search: `?photo=${encodeURIComponent(id)}` }, { state: { fromAlbum: true } })
}

// The full-screen viewer (design notes §4.5a): the photo on dark, ‹ › and swipe and ← →, its caption and people,
// thumbnails; admins edit in a light side panel (owner's pick B, 2026-12-17).
export function Viewer({
  eventID,
  title,
  items,
  loaded,
  admin,
  onBroken,
}: {
  eventID: string
  title: string
  items: AlbumItem[]
  loaded: boolean
  admin: boolean
  onBroken: () => void
}) {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  // Kept by photo, so Back, a link or moving along never leaves a panel open on another one.
  const [editingID, setEditingID] = useState<string | null>(null)
  const swipeFrom = useRef<number | null>(null)
  const photoID = params.get('photo')
  const at = items.findIndex((item) => item.id === photoID)
  const item = items[at]
  // However it closed (Back too), the same photo opened again isn't still being edited.
  if (item === undefined && editingID !== null) {
    setEditingID(null)
  }
  const editing = item !== undefined && editingID === item.id

  // A photo gone from the album (a link to one deleted, or another admin deleting the one shown) leaves the address
  // and says so; one deleted here is skipped, since the viewer is already moving off it. The album is read again
  // first, since the one at hand may be from before the photo was added; a failed read keeps the link.
  const shown = useRef(new Set<string>())
  const deletedHere = useRef(new Set<string>())
  useEffect(() => {
    if (item) {
      shown.current.add(item.id)
      return
    }
    if (!loaded || photoID === null || deletedHere.current.has(photoID)) {
      return
    }
    // Left behind (another photo, another event, or gone) by the time the read is back: nothing to say.
    let current = true
    const albumKey = mediaKeys.album(eventID)
    void queryClient.refetchQueries({ queryKey: albumKey, exact: true }).then(() => {
      const album = queryClient.getQueryState<AlbumItem[]>(albumKey)
      if (!current || album?.status !== 'success' || album.data?.some((i) => i.id === photoID)) {
        return
      }
      setParams({}, { replace: true })
      toast({ text: shown.current.has(photoID) ? 'That photo was just deleted.' : 'That photo isn’t in this album any more.' })
    })
    return () => {
      current = false
    }
  }, [item, loaded, photoID, eventID, queryClient, setParams, toast])

  // Back to the button that opened the panel once it closes, while the photo stays.
  const editButton = useRef<HTMLButtonElement>(null)
  const wasEditing = useRef(false)
  useEffect(() => {
    if (wasEditing.current && !editing) {
      editButton.current?.focus()
    }
    wasEditing.current = editing
  }, [editing])

  const close = async () => {
    // Opened from the album: Back is the same as closing. Opened from a link: there's nothing to go back to.
    if ((location.state as { fromAlbum?: boolean } | null)?.fromAlbum) {
      await navigate(-1)
    } else {
      await navigate({ search: '' }, { replace: true })
    }
  }
  // Moving along replaces the address, so Back still closes the viewer instead of stepping through the photos.
  const show = (index: number) => {
    const next = items[(index + items.length) % items.length]
    if (next) {
      setParams({ photo: next.id }, { replace: true, state: location.state })
    }
  }
  // A video's own controls take arrow keys and drags; the panel's fields take keys, and its edits aren't dropped by a move.
  const isMedia = (target: EventTarget) => target instanceof HTMLMediaElement
  const onKeyDown = (event: KeyboardEvent) => {
    if (editing || isMedia(event.target) || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return
    }
    if (event.key === 'ArrowLeft') {
      show(at - 1)
    } else if (event.key === 'ArrowRight') {
      show(at + 1)
    }
  }
  const onPointerUp = (event: PointerEvent) => {
    const from = swipeFrom.current
    swipeFrom.current = null
    if (from === null || items.length < 2) {
      return
    }
    const moved = event.clientX - from
    if (Math.abs(moved) >= swipeDistance) {
      show(moved < 0 ? at + 1 : at - 1)
    }
  }
  const canMove = items.length > 1 && !editing
  const shownID = useRef<string | null>(null)
  useEffect(() => {
    if (item) {
      shownID.current = item.id
    }
  }, [item])

  return (
    <Dialog.Root open={item !== undefined} onOpenChange={(open) => !open && void close()}>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content
          className={styles.viewer}
          aria-describedby={undefined}
          onKeyDown={onKeyDown}
          // Esc while editing closes the panel only, keeping the viewer.
          onEscapeKeyDown={(event) => {
            if (editing) {
              event.preventDefault()
              setEditingID(null)
            }
          }}
          // Radix returns focus only to its own Trigger: back to the print of the photo last shown, if the album shows it.
          onCloseAutoFocus={(event) => {
            const print = shownID.current && document.querySelector<HTMLElement>(`[data-photo="${CSS.escape(shownID.current)}"]`)
            if (print) {
              event.preventDefault()
              print.focus()
            }
          }}
        >
          {item && (
            <>
              {/* While editing, the panel alone takes input: on a phone it covers all this. */}
              <div className={styles.main} inert={editing}>
                <div className={styles.bar}>
                  <Dialog.Title className={styles.count}>
                    <span className="visually-hidden">{`${title}: photo`}</span> {`${at + 1} of ${items.length}`}
                  </Dialog.Title>
                  <Dialog.Close aria-label="Close" className={styles.round}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </Dialog.Close>
                </div>
                <div
                  className={styles.stage}
                  onPointerDown={(event) => {
                    swipeFrom.current = canMove && !isMedia(event.target) ? event.clientX : null
                  }}
                  onPointerUp={onPointerUp}
                  onPointerCancel={() => {
                    swipeFrom.current = null
                  }}
                >
                  {canMove && (
                    <button type="button" aria-label="Previous photo" onClick={() => show(at - 1)} className={`${styles.round} ${styles.arrow}`}>
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <path d="M15 5l-7 7 7 7" />
                      </svg>
                    </button>
                  )}
                  {item.kind === 'video' ? (
                    <video key={item.id} src={item.url} aria-label={item.caption ?? `A video from ${title}`} controls onError={onBroken} className={styles.photo} />
                  ) : (
                    <img key={item.id} src={item.url} alt={item.caption ?? `A photo from ${title}`} draggable={false} onError={onBroken} className={styles.photo} />
                  )}
                  {canMove && (
                    <button type="button" aria-label="Next photo" onClick={() => show(at + 1)} className={`${styles.round} ${styles.arrow}`}>
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <path d="M9 5l7 7-7 7" />
                      </svg>
                    </button>
                  )}
                </div>
                <div className={styles.under}>
                  {item.caption && <p className={styles.caption}>{item.caption}</p>}
                  <With people={item.people} />
                  {admin && !editing && (
                    <button ref={editButton} type="button" onClick={() => setEditingID(item.id)} className={styles.edit}>
                      Edit caption and people
                    </button>
                  )}
                  {canMove && (
                    <ul className={styles.thumbs} aria-label="All photos">
                      {items.map((thumb, i) => (
                        <li key={thumb.id}>
                          <button
                            type="button"
                            aria-label={`Photo ${i + 1}`}
                            aria-current={i === at || undefined}
                            onClick={() => show(i)}
                            className={styles.thumb}
                          >
                            {thumb.kind === 'video' ? <span className={styles.videoThumb} /> : <img src={thumb.url} alt="" draggable={false} onError={onBroken} />}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
              {admin && editing && (
                <EditPanel
                  key={item.id}
                  eventID={eventID}
                  item={item}
                  // Only this photo's panel: a slow save mustn't close one opened since on another.
                  onClose={() => setEditingID((id) => (id === item.id ? null : id))}
                  // Moves off the photo before the album drops it, so it never reads as a link to a missing one.
                  onDeleted={async () => {
                    deletedHere.current.add(item.id)
                    const rest = items.filter((i) => i.id !== item.id)
                    const next = rest[Math.min(at, rest.length - 1)]
                    if (next) {
                      await navigate({ search: `?photo=${encodeURIComponent(next.id)}` }, { replace: true, state: location.state })
                    } else {
                      await close()
                    }
                  }}
                />
              )}
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function With({ people }: { people: TaggedPerson[] }) {
  if (people.length === 0) {
    return null
  }
  return (
    <p className={styles.with}>
      With{' '}
      {people.map((p, i) => (
        <span key={p.id}>
          {i > 0 && (i === people.length - 1 ? ' and ' : ', ')}
          <Link to={`/people/${p.id}`}>{fullName(p)}</Link>
        </span>
      ))}
    </p>
  )
}

function EditPanel({ eventID, item, onClose, onDeleted }: { eventID: string; item: AlbumItem; onClose: () => void; onDeleted: () => Promise<void> }) {
  const queryClient = useQueryClient()
  const [caption, setCaption] = useState(item.caption ?? '')
  const [people, setPeople] = useState<TaggedPerson[]>(item.people)
  const [asking, setAsking] = useState(false)
  const albumKey = mediaKeys.album(eventID)
  // A save or delete can finish after the panel is gone (Back, or reopened afresh): the album still learns of it,
  // but the screen is left as it now is.
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])

  const captionField = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    captionField.current?.focus()
  }, [])

  // Only what this admin changed since opening is sent, so another admin's change to the other field stays, even
  // once a refresh of the album brings it in.
  const [opened] = useState(() => ({ caption: item.caption, ids: item.people.map((p) => p.id).join() }))
  const changes = () => {
    const body: { caption?: string | null; person_ids?: string[] } = {}
    const newCaption = caption.trim() || null
    if (newCaption !== opened.caption) {
      body.caption = newCaption
    }
    const ids = people.map((p) => p.id)
    if (ids.join() !== opened.ids) {
      body.person_ids = ids
    }
    return body
  }
  const save = useMutation({
    mutationFn: (body: ReturnType<typeof changes>) => updateMedia(item.id, body),
    onMutate: sessionGeneration,
    onError: onSessionEnded(queryClient),
    onSuccess: async (saved, _, since) => {
      // Someone else's session may be reading this album by now; it's theirs to keep.
      if (!sameSession(since)) {
        return
      }
      // A read of the album already under way may hold the old words; it's dropped, not let to overwrite these, and
      // read again below, since it may have been fetching fresh links for expired ones.
      const reading = queryClient.isFetching({ queryKey: albumKey, exact: true }) > 0
      await queryClient.cancelQueries({ queryKey: albumKey, exact: true })
      if (!sameSession(since)) {
        return
      }
      // The links are as old as before, so their age stays the album's, for the refresh when one expires.
      queryClient.setQueryData<AlbumItem[]>(
        albumKey,
        (old) => old?.map((i) => (i.id === item.id ? { ...i, caption: saved.caption, people: saved.people } : i)),
        { updatedAt: queryClient.getQueryState(albumKey)?.dataUpdatedAt },
      )
      if (reading) {
        void queryClient.invalidateQueries({ queryKey: albumKey, exact: true })
      }
      void queryClient.invalidateQueries({ queryKey: mediaKeys.covers })
      if (live.current) {
        onClose()
      }
    },
  })
  const remove = useMutation({
    mutationFn: () => deleteMedia(item.id),
    onMutate: sessionGeneration,
    onError: onSessionEnded(queryClient),
    onSuccess: async (_, __, since) => {
      if (!sameSession(since)) {
        return
      }
      if (live.current) {
        setAsking(false)
        await onDeleted()
      }
      queryClient.setQueryData<AlbumItem[]>(albumKey, (old) => old?.filter((i) => i.id !== item.id))
      void queryClient.invalidateQueries({ queryKey: albumKey })
      void queryClient.invalidateQueries({ queryKey: mediaKeys.covers })
    },
  })
  const busy = save.isPending || remove.isPending

  return (
    <aside aria-labelledby="edit-photo" className={styles.panel}>
      <div className={styles.panelHead}>
        <h2 id="edit-photo">Edit photo</h2>
        <button type="button" aria-label="Close editing" onClick={onClose} className={styles.panelClose}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          const body = changes()
          if (Object.keys(body).length === 0) {
            onClose()
          } else {
            save.mutate(body)
          }
        }}
        className={styles.form}
      >
        {/* Held while saving: a change made then would be lost when the panel closes. */}
        <fieldset disabled={busy} className={styles.fields}>
          <div className={styles.field}>
            <label htmlFor="photo-caption">Caption</label>
            <textarea
              ref={captionField}
              id="photo-caption"
              rows={3}
              maxLength={maxCaptionLength}
              value={caption}
              onChange={(event) => setCaption(event.target.value)}
              className={styles.input}
            />
          </div>
          <PeopleField people={people} setPeople={setPeople} />
        </fieldset>
        {save.error && (
          <p role="alert" className={styles.error}>
            {refusedMessage(save.error)}
          </p>
        )}
        <div className={styles.actions}>
          <button type="submit" disabled={busy} className={`pill ${styles.save}`}>
            {save.isPending ? 'Saving…' : 'Save'}
          </button>
          <button type="button" disabled={busy} onClick={onClose} className={`pill ${styles.cancel}`}>
            Cancel
          </button>
        </div>
      </form>
      <div className={styles.danger}>
        <button type="button" disabled={busy} onClick={() => setAsking(true)}>
          Delete this photo
        </button>
        <p>It leaves the album for everyone, at once.</p>
      </div>
      <ConfirmDialog
        open={asking}
        question="Delete this photo?"
        note="It leaves the album for everyone."
        yes="Yes, delete"
        no="Cancel"
        busy={remove.isPending}
        error={remove.error ? errorMessage(remove.error) : undefined}
        onYes={() => remove.mutate()}
        onCancel={() => {
          remove.reset()
          setAsking(false)
        }}
      />
    </aside>
  )
}

function PeopleField({ people, setPeople }: { people: TaggedPerson[]; setPeople: (people: TaggedPerson[]) => void }) {
  const [find, setFind] = useState('')
  const tree = useQuery({ ...treeQuery, staleTime: 60_000 })
  const typed = find.trim()
  const matches = useMemo(() => {
    const tagged = new Set(people.map((p) => p.id))
    return typed ? (tree.data?.persons ?? []).filter((p) => !tagged.has(p.id) && personMatches(p, typed)).slice(0, suggestions) : []
  }, [tree.data, typed, people])
  return (
    <div className={styles.field}>
      <label htmlFor="photo-person">Who’s in this photo</label>
      {people.length > 0 && (
        <ul className={styles.chips} aria-label="Tagged in this photo">
          {people.map((p) => (
            <li key={p.id} className={styles.chip}>
              {fullNameAndNickname(p)}
              <button type="button" aria-label={`Remove ${fullName(p)}`} onClick={() => setPeople(people.filter((x) => x.id !== p.id))}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        id="photo-person"
        type="search"
        autoComplete="off"
        placeholder="Add someone: type their name"
        maxLength={200}
        value={find}
        onChange={(event) => setFind(event.target.value)}
        className={styles.input}
      />
      {typed && (
        <ul className={styles.matches} aria-label="Add to this photo">
          {matches.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => {
                  setPeople([...people, { id: p.id, first_name: p.first_name, last_name: p.last_name, nickname: p.nickname }])
                  setFind('')
                }}
              >
                {fullNameAndNickname(p)}
              </button>
            </li>
          ))}
          {tree.data && matches.length === 0 && <li className={styles.none}>No one in the tree by that name.</li>}
        </ul>
      )}
    </div>
  )
}
