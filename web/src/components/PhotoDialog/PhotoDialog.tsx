import * as Dialog from '@radix-ui/react-dialog'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, m } from 'motion/react'
import { type ChangeEvent, type CSSProperties, type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react'

import { onSessionEnded, sameSession, sessionGeneration } from '../../api/auth'
import { removeAvatar, uploadAvatar } from '../../api/media'
import { type Person, personKeys } from '../../api/persons'
import { errorMessage } from '../../lib/errorMessage'
import { initials } from '../../lib/names'
import { refreshPersonViews } from '../../lib/personViews'
import { useSmallScreen } from '../../lib/useNarrow'
import { photoSize, type Placement, squarePhoto } from '../../lib/squarePhoto'
import { Picture } from '../Picture/Picture'
import { useToast } from '../Toaster/Toaster'
import styles from './PhotoDialog.module.css'

const maxZoom = 3
// An arrow key moves the photo this share of the circle; with Shift, five times as far.
const step = 0.02

type Picked = { file: File; url: string; width: number; height: number }

// The photo's own flow in a dialog (owner, 2026-12-19): choose, drag and zoom it in the circle, then Use this photo;
// Remove lives here too. The page behind never changes. mine words it for the person's own profile; onSaved
// hears the new picture, for a page holding a person that won't be read again (an open sheet).
export function PhotoDialog({
  person,
  mine,
  open,
  onClose,
  onSaved,
}: {
  person: Person
  mine: boolean
  open: boolean
  onClose: () => void
  onSaved?: (avatar: string | null) => void
}) {
  const queryClient = useQueryClient()
  const toast = useToast()
  // The circle's width: smaller on a phone so it fits a 320px screen, and on a short one so the buttons stay near.
  const view = useSmallScreen() ? 248 : 312
  const mainButton = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [place, setPlace] = useState<Placement>({ zoom: 1, x: 0, y: 0 })
  const [problem, setProblem] = useState('')
  const [asking, setAsking] = useState(false)
  const drag = useRef<{ id: number; x: number; y: number; from: Placement } | null>(null)
  // Only the latest pick counts: an older photo that takes longer to open mustn't replace it.
  const picks = useRef(0)
  // A save can outlive the dialog (the page may be left meanwhile), so its failure then goes to a toast.
  const shown = useRef(open)
  useEffect(() => {
    shown.current = open
  }, [open])
  // Left behind (the page changed): failures go to a toast, and a photo still opening is dropped.
  useEffect(
    () => () => {
      shown.current = false
      picks.current++
    },
    [],
  )
  // Radix only hands focus back to its own Trigger; this dialog opens from plain buttons. Safari doesn't focus a
  // clicked button, so the opener is what the last press acted on: the button under the pointer, or what had focus.
  const opener = useRef<HTMLElement | null>(null)
  const lastPressed = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const onPointer = (e: globalThis.PointerEvent) => {
      lastPressed.current = e.target instanceof Element ? e.target.closest<HTMLElement>('button, a') : null
    }
    const onKey = () => {
      lastPressed.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    }
    document.addEventListener('pointerdown', onPointer, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onPointer, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [])
  useEffect(() => () => void (picked && URL.revokeObjectURL(picked.url)), [picked])

  const show = (avatar: string | null) => {
    onSaved?.(avatar)
    queryClient.setQueryData<Person>(personKeys.one(person.id), (old) => old && { ...old, avatar_media_id: avatar })
    refreshPersonViews(queryClient)
  }
  const close = () => {
    picks.current++
    setPicked(null)
    setPlace({ zoom: 1, x: 0, y: 0 })
    setProblem('')
    setAsking(false)
    onClose()
  }
  const save = useMutation({
    mutationFn: async ({ file, place }: { file: File; place: Placement }) => {
      const { picture, side } = await squarePhoto(file, place)
      return uploadAvatar(person.id, picture, side)
    },
    onMutate: sessionGeneration,
    onSuccess: (mediaID, _, since) => {
      if (sameSession(since)) {
        show(mediaID)
        toast({ text: 'Photo saved.' })
        close()
      }
    },
    onError: (error, vars, since) => {
      if (sameSession(since)) {
        onSessionEnded(queryClient)(error, vars, since)
        const text = `The photo wasn’t saved. ${errorMessage(error)}`
        if (shown.current) {
          setProblem(text)
        } else {
          toast({ text })
        }
      }
    },
  })
  const remove = useMutation({
    mutationFn: () => removeAvatar(person.id),
    onMutate: sessionGeneration,
    onSuccess: (_, __, since) => {
      if (sameSession(since)) {
        show(null)
        toast({ text: 'Photo removed.' })
        close()
      }
    },
    onError: (error, vars, since) => {
      if (sameSession(since)) {
        onSessionEnded(queryClient)(error, vars, since)
        if (shown.current) {
          setProblem(errorMessage(error))
        } else {
          toast({ text: `The photo wasn’t removed. ${errorMessage(error)}` })
        }
      }
    },
  })
  const busy = save.isPending || remove.isPending

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    // So picking the same file again still fires a change.
    event.target.value = ''
    if (!file) {
      return
    }
    setProblem('')
    setAsking(false)
    // Gone at once, so Use this photo can't save the last one while this one opens.
    setPicked(null)
    const pick = ++picks.current
    photoSize(file).then(
      (size) => {
        if (pick === picks.current) {
          setPlace({ zoom: 1, x: 0, y: 0 })
          setPicked({ file, url: URL.createObjectURL(file), ...size })
        }
      },
      () => pick === picks.current && setProblem('That photo couldn’t be opened. Try a JPEG or PNG.'),
    )
  }

  // Moves any way at any zoom (owner, 2026-12-19), until its centre reaches the circle's edge; what it leaves
  // uncovered is saved white.
  const placed = (next: Placement): Placement => {
    if (!picked) {
      return next
    }
    const zoom = Math.min(maxZoom, Math.max(1, next.zoom))
    const short = Math.min(picked.width, picked.height)
    const room = (side: number) => (side * zoom) / short / 2
    const limit = (v: number, r: number) => Math.min(r, Math.max(-r, v))
    return { zoom, x: limit(next.x, room(picked.width)), y: limit(next.y, room(picked.height)) }
  }
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!picked || busy) {
      return
    }
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: place }
  }
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (d && d.id === e.pointerId) {
      // Placement is in circle widths, so a drag of the circle's width moves it by 1.
      setPlace(placed({ zoom: d.from.zoom, x: d.from.x + (e.clientX - d.x) / view, y: d.from.y + (e.clientY - d.y) / view }))
    }
  }
  const onUp = () => {
    drag.current = null
  }
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    const move = moves[e.key]
    if (!picked || busy || !move) {
      return
    }
    e.preventDefault()
    const by = e.shiftKey ? step * 5 : step
    setPlace(placed({ ...place, x: place.x + move[0] * by, y: place.y + move[1] * by }))
  }

  const short = picked ? Math.min(picked.width, picked.height) : 1
  const size = picked && { width: (picked.width / short) * view * place.zoom, height: (picked.height / short) * view * place.zoom }
  const whose = mine ? 'your' : `${person.first_name}’s`
  const has = person.avatar_media_id !== null

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && !busy && close()}>
      <input ref={input} type="file" accept="image/*" hidden onChange={onPick} data-testid="photo-file" />
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <m.div className={styles.scrim} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
            </Dialog.Overlay>
            <Dialog.Content
              asChild
              forceMount
              aria-describedby={undefined}
              onOpenAutoFocus={(e) => {
                const focused = document.activeElement
                opener.current = lastPressed.current ?? (focused instanceof HTMLElement && focused !== document.body ? focused : null)
                // The green button, not Remove beside it: Enter on opening mustn't start removing the photo.
                e.preventDefault()
                mainButton.current?.focus()
              }}
              onCloseAutoFocus={(e) => {
                e.preventDefault()
                opener.current?.focus()
              }}
            >
              <m.div
                className={styles.dialog}
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.18 }}
              >
                {/* No title on show (owner, 2026-12-23): it opens from that person's picture; screen readers still hear it. */}
                <Dialog.Title className="visually-hidden">{mine ? 'Your photo' : `${person.first_name}’s photo`}</Dialog.Title>
                {picked ? (
                  <div
                    className={styles.stage}
                    style={{ '--view': `${view}px` } as CSSProperties}
                    tabIndex={0}
                    role="group"
                    aria-label="Photo position: move it with the arrow keys"
                    onKeyDown={onKey}
                    onPointerDown={onDown}
                    onPointerMove={onMove}
                    onPointerUp={onUp}
                    onPointerCancel={onUp}
                    onWheel={(e) => !busy && setPlace(placed({ ...place, zoom: place.zoom - e.deltaY / 400 }))}
                  >
                    <div className={styles.frame}>
                      {size && (
                        <img
                          src={picked.url}
                          alt={mine ? 'Your new photo' : `${person.first_name}’s new photo`}
                          draggable={false}
                          className={styles.photo}
                          style={{
                            width: size.width,
                            height: size.height,
                            transform: `translate(-50%, -50%) translate(${place.x * view}px, ${place.y * view}px)`,
                          }}
                        />
                      )}
                      <span aria-hidden="true" className={styles.ring} />
                    </div>
                    <span aria-hidden="true" className={styles.dragHint}>
                      Drag to move it
                    </span>
                  </div>
                ) : (
                  <div className={styles.portrait}>
                    <Picture mediaID={person.avatar_media_id} initials={initials(person)} className={styles.current} />
                    {!has && (
                      <span aria-hidden="true" className={styles.camera}>
                        <svg width="24" height="24" viewBox="0 0 24 24">
                          <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
                          <circle cx="12" cy="13" r="3.5" />
                        </svg>
                      </span>
                    )}
                  </div>
                )}

                {picked && (
                  <label className={styles.zoom}>
                    <span className="visually-hidden">Zoom</span>
                    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
                      <circle cx="11" cy="11" r="7" />
                      <path d="M8 11h6M16.5 16.5L21 21" />
                    </svg>
                    <input
                      type="range"
                      min={1}
                      max={maxZoom}
                      step={0.01}
                      value={place.zoom}
                      disabled={busy}
                      onChange={(e) => setPlace(placed({ ...place, zoom: Number(e.target.value) }))}
                    />
                    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24">
                      <circle cx="11" cy="11" r="7" />
                      <path d="M8 11h6M11 8v6M16.5 16.5L21 21" />
                    </svg>
                  </label>
                )}

                {problem && (
                  <p role="alert" className={styles.problem}>
                    {problem}
                  </p>
                )}

                {asking ? (
                  <div className={styles.confirm}>
                    <p>Remove {whose} photo? The initials show again in its place.</p>
                    <div className={styles.buttons}>
                      <button type="button" disabled={busy} onClick={() => setAsking(false)} className={`pill ${styles.secondary}`}>
                        Keep it
                      </button>
                      <button type="button" disabled={busy} onClick={() => shown.current && !busy && remove.mutate()} className={`pill ${styles.danger}`}>
                        {remove.isPending ? 'Removing…' : 'Yes, remove'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className={styles.buttons}>
                    {picked && (
                      <button type="button" disabled={busy} onClick={() => input.current?.click()} className={`pill ${styles.secondary}`}>
                        Choose another
                      </button>
                    )}
                    {!picked && has && (
                      <button type="button" disabled={busy} onClick={() => setAsking(true)} className={`pill ${styles.secondary}`}>
                        Remove
                      </button>
                    )}
                    {picked ? (
                      <button
                        type="button"
                        disabled={busy}
                        // The fading copy keeps its handlers, so a press after closing checks shown.
                        ref={mainButton}
                        onClick={() => shown.current && !busy && save.mutate({ file: picked.file, place })}
                        className={`pill ${styles.primary}`}
                      >
                        {save.isPending ? 'Saving…' : 'Use this photo'}
                      </button>
                    ) : (
                      <button type="button" ref={mainButton} disabled={busy} onClick={() => input.current?.click()} className={`pill ${styles.primary}`}>
                        {has ? 'Choose a new photo' : 'Choose a photo'}
                      </button>
                    )}
                  </div>
                )}
                {/* Last for Tab; shown first and pinned at the top (CSS), so a short window can't scroll it away. */}
                <button type="button" aria-label="Close" disabled={busy} onClick={close} className={styles.close}>
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </m.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  )
}
