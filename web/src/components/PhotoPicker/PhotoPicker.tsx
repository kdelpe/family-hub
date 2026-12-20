import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type ChangeEvent, useEffect, useRef, useState } from 'react'
import { onSessionEnded, sameSession, sessionGeneration } from '../../api/auth'
import { removeAvatar, uploadAvatar } from '../../api/media'
import { type Person, personKeys } from '../../api/persons'
import { errorMessage } from '../../lib/errorMessage'
import { initials } from '../../lib/names'
import { refreshPersonViews } from '../../lib/personViews'
import { squarePhoto } from '../../lib/squarePhoto'
import { ConfirmDialog } from '../ConfirmDialog/ConfirmDialog'
import { Picture } from '../Picture/Picture'
import { useToast } from '../Toaster/Toaster'
import styles from './PhotoPicker.module.css'

type Picked = { picture: Blob; side: number; preview: string }

// Pick a photo, see its centre square in the circle, then keep it or choose another (owner's pick, 2026-12-16).
// circle sizes the picture; mine words it for the person's own profile. openAtOnce: straight to the file chooser,
// still inside the click that opened the picker; onDone: after a save or removal.
export function PhotoPicker({
  person,
  mine,
  circle,
  openAtOnce = false,
  onDone,
}: {
  person: Person
  mine: boolean
  circle?: string
  openAtOnce?: boolean
  onDone?: () => void
}) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const chooseButton = useRef<HTMLButtonElement>(null)
  // Only the latest pick counts: an older photo that takes longer to open mustn't replace it.
  const picks = useRef(0)
  // A save can outlive the picker (Continue, Cancel or closing the sheet), so its result then goes to a toast.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const tell = (text: string) => (mounted.current ? setStatus(text) : toast({ text }))
  // At once, so a page that closes the picker right after (Cancel, Save) doesn't show the old picture meanwhile.
  const show = (avatar: string | null) => {
    setSaved({ was: person.avatar_media_id, now: avatar })
    queryClient.setQueryData<Person>(personKeys.one(person.id), (old) => old && { ...old, avatar_media_id: avatar })
    refreshPersonViews(queryClient)
  }
  // Only after a removal: Remove photo is gone then, while on Cancel it's still there to go back to.
  const removed = useRef(false)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [status, setStatus] = useState('')
  const [asking, setAsking] = useState(false)
  // What this picker last saved, until a fresh read of the person catches up (or forever, in a sheet that keeps
  // the person it opened with), so the circle never flicks back to the old picture.
  const [saved, setSaved] = useState<{ was: string | null; now: string | null } | null>(null)
  // Once a read shows the save, it's no longer needed; kept, a later change made elsewhere would bring it back.
  if (saved && saved.was !== saved.now && person.avatar_media_id === saved.now) {
    setSaved(null)
  }
  const avatarID = saved && saved.was === person.avatar_media_id ? saved.now : person.avatar_media_id
  useEffect(() => () => void (picked && URL.revokeObjectURL(picked.preview)), [picked])
  useEffect(() => {
    if (openAtOnce) {
      input.current?.click()
    }
  }, [openAtOnce])

  const save = useMutation({
    mutationFn: (p: Picked) => uploadAvatar(person.id, p.picture, p.side),
    onMutate: sessionGeneration,
    onSuccess: (mediaID, _, since) => {
      if (!sameSession(since)) {
        return
      }
      show(mediaID)
      setPicked(null)
      tell('Photo saved.')
      onDone?.()
    },
    onError: (error, picked, since) => {
      // Someone else may be signed in by now; the note is only for the one who saved.
      if (!sameSession(since)) {
        return
      }
      onSessionEnded(queryClient)(error, picked, since)
      tell(`The photo wasn’t saved. ${errorMessage(error)}`)
    },
  })
  const remove = useMutation({
    mutationFn: () => removeAvatar(person.id),
    onMutate: sessionGeneration,
    onError: onSessionEnded(queryClient),
    onSuccess: (_, __, since) => {
      if (!sameSession(since)) {
        return
      }
      show(null)
      removed.current = true
      setAsking(false)
      tell('Photo removed.')
      onDone?.()
    },
  })
  const busy = save.isPending || remove.isPending

  async function onPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    // So picking the same file again still fires a change.
    event.target.value = ''
    if (!file) {
      return
    }
    const pick = ++picks.current
    // So the old crop can't be saved while the new one opens.
    setPicked(null)
    setStatus('')
    try {
      const square = await squarePhoto(file)
      // Closed meanwhile: a preview made now would never be released.
      if (pick === picks.current && mounted.current) {
        setPicked({ ...square, preview: URL.createObjectURL(square.picture) })
      }
    } catch {
      if (pick === picks.current) {
        setStatus('That photo couldn’t be opened. Try a JPEG or PNG.')
      }
    }
  }

  const choose = () => input.current?.click()
  const has = avatarID !== null
  return (
    <div className={styles.picker}>
      {picked ? (
        <img src={picked.preview} alt={mine ? 'Your new photo' : `${person.first_name}’s new photo`} className={`${circle ?? ''} ${styles.preview}`} />
      ) : (
        <Picture mediaID={avatarID} initials={initials(person)} className={circle} />
      )}
      <input ref={input} type="file" accept="image/*" hidden onChange={onPick} />
      {picked ? (
        <>
          <button type="button" disabled={busy} onClick={() => save.mutate(picked)} className={`pill ${styles.use}`}>
            {save.isPending ? 'Saving…' : 'Use this photo'}
          </button>
          <button type="button" disabled={busy} onClick={choose} className={styles.link}>
            Choose another
          </button>
        </>
      ) : (
        <>
          <button ref={chooseButton} type="button" disabled={busy} onClick={choose} className={styles.link}>
            {has ? 'Change photo' : 'Add a photo'}
          </button>
          {has && (
            <button type="button" disabled={busy} onClick={() => setAsking(true)} className={styles.link}>
              Remove photo
            </button>
          )}
        </>
      )}
      <span role="status" className={styles.status}>
        {status}
      </span>
      <ConfirmDialog
        open={asking}
        question={mine ? 'Remove your photo?' : `Remove ${person.first_name}’s photo?`}
        note="The initials show again in its place."
        yes="Yes, remove"
        no="Cancel"
        busy={remove.isPending}
        error={remove.error ? errorMessage(remove.error) : undefined}
        onYes={() => {
          removed.current = false
          remove.mutate()
        }}
        focusAfterClose={() => (removed.current ? chooseButton.current : null)}
        onCancel={() => {
          remove.reset()
          setAsking(false)
        }}
      />
    </div>
  )
}
