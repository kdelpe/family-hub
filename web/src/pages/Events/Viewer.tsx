import * as Dialog from '@radix-ui/react-dialog'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type KeyboardEvent, type PointerEvent, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'

import { onSessionEnded, sameSession, sessionGeneration } from '../../api/auth'
import { type AlbumItem, deleteMedia, mediaKeys, type TaggedPerson, updateMedia } from '../../api/media'
import { treeQuery } from '../../api/tree'
import { ConfirmDialog } from '../../components/ConfirmDialog/ConfirmDialog'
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
export function Viewer({ eventID, title, items, admin }: { eventID: string; title: string; items: AlbumItem[]; admin: boolean }) {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const swipeFrom = useRef<number | null>(null)
  const photoID = params.get('photo')
  const at = items.findIndex((item) => item.id === photoID)
  const item = items[at]

  const close = () => {
    setEditing(false)
    // Opened from the album: Back is the same as closing. Opened from a link: there's nothing to go back to.
    if ((location.state as { fromAlbum?: boolean } | null)?.fromAlbum) {
      void navigate(-1)
    } else {
      setParams({}, { replace: true })
    }
  }
  // Moving along replaces the address, so Back still closes the viewer instead of stepping through the photos.
  const show = (index: number) => {
    const next = items[(index + items.length) % items.length]
    if (next) {
      setEditing(false)
      setParams({ photo: next.id }, { replace: true, state: location.state })
    }
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (editing || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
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

  return (
    <Dialog.Root open={item !== undefined} onOpenChange={(open) => !open && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={styles.viewer} aria-describedby={undefined} onKeyDown={onKeyDown}>
          {item && (
            <>
              <div className={styles.main}>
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
                    swipeFrom.current = event.clientX
                  }}
                  onPointerUp={onPointerUp}
                  onPointerCancel={() => {
                    swipeFrom.current = null
                  }}
                >
                  {items.length > 1 && (
                    <button type="button" aria-label="Previous photo" onClick={() => show(at - 1)} className={`${styles.round} ${styles.arrow}`}>
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <path d="M15 5l-7 7 7 7" />
                      </svg>
                    </button>
                  )}
                  {item.kind === 'video' ? (
                    <video key={item.id} src={item.url} aria-label={item.caption ?? `A video from ${title}`} controls className={styles.photo} />
                  ) : (
                    <img key={item.id} src={item.url} alt={item.caption ?? `A photo from ${title}`} draggable={false} className={styles.photo} />
                  )}
                  {items.length > 1 && (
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
                    <button type="button" onClick={() => setEditing(true)} className={styles.edit}>
                      Edit caption and people
                    </button>
                  )}
                  {items.length > 1 && (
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
                            {thumb.kind === 'video' ? <span className={styles.videoThumb} /> : <img src={thumb.url} alt="" draggable={false} />}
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
                  onClose={() => setEditing(false)}
                  onDeleted={() => {
                    setEditing(false)
                    const rest = items.filter((i) => i.id !== item.id)
                    if (rest.length === 0) {
                      close()
                    } else {
                      setParams({ photo: rest[Math.min(at, rest.length - 1)]!.id }, { replace: true, state: location.state })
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

function EditPanel({ eventID, item, onClose, onDeleted }: { eventID: string; item: AlbumItem; onClose: () => void; onDeleted: () => void }) {
  const queryClient = useQueryClient()
  const [caption, setCaption] = useState(item.caption ?? '')
  const [people, setPeople] = useState<TaggedPerson[]>(item.people)
  const [asking, setAsking] = useState(false)
  const albumKey = mediaKeys.album(eventID)

  const save = useMutation({
    mutationFn: () => updateMedia(item.id, { caption: caption.trim() || null, person_ids: people.map((p) => p.id) }),
    onMutate: sessionGeneration,
    onError: onSessionEnded(queryClient),
    onSuccess: (saved, _, since) => {
      if (!sameSession(since)) {
        return
      }
      queryClient.setQueryData<AlbumItem[]>(albumKey, (old) =>
        old?.map((i) => (i.id === item.id ? { ...i, caption: saved.caption, people: saved.people } : i)),
      )
      onClose()
    },
  })
  const remove = useMutation({
    mutationFn: () => deleteMedia(item.id),
    onMutate: sessionGeneration,
    onError: onSessionEnded(queryClient),
    onSuccess: (_, __, since) => {
      if (!sameSession(since)) {
        return
      }
      queryClient.setQueryData<AlbumItem[]>(albumKey, (old) => old?.filter((i) => i.id !== item.id))
      void queryClient.invalidateQueries({ queryKey: albumKey })
      setAsking(false)
      onDeleted()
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
          save.mutate()
        }}
        className={styles.form}
      >
        <div className={styles.field}>
          <label htmlFor="photo-caption">Caption</label>
          <textarea
            id="photo-caption"
            rows={3}
            maxLength={maxCaptionLength}
            value={caption}
            onChange={(event) => setCaption(event.target.value)}
            className={styles.input}
          />
        </div>
        <PeopleField people={people} setPeople={setPeople} />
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
