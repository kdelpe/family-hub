import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type ChangeEvent, useEffect, useRef, useState } from 'react'
import { removeAvatar, uploadAvatar } from '../../api/media'
import type { Person } from '../../api/persons'
import { errorMessage } from '../../lib/errorMessage'
import { initials } from '../../lib/names'
import { refreshPersonViews } from '../../lib/personViews'
import { squarePhoto } from '../../lib/squarePhoto'
import { ConfirmDialog } from '../ConfirmDialog/ConfirmDialog'
import { Picture } from '../Picture/Picture'
import styles from './PhotoPicker.module.css'

type Picked = { picture: Blob; side: number; preview: string }

// Pick a photo, see its centre square in the circle, then keep it or choose another (owner's pick, 2026-12-16).
// circle sizes the picture; mine words it for the person's own profile.
export function PhotoPicker({ person, mine, circle }: { person: Person; mine: boolean; circle?: string }) {
  const queryClient = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [status, setStatus] = useState('')
  const [asking, setAsking] = useState(false)
  // What this picker last saved, until a fresh read of the person catches up (or forever, in a sheet that keeps
  // the person it opened with), so the circle never flicks back to the old picture.
  const [saved, setSaved] = useState<{ was: string | null; now: string | null } | null>(null)
  const avatarID = saved && saved.was === person.avatar_media_id ? saved.now : person.avatar_media_id
  useEffect(() => () => void (picked && URL.revokeObjectURL(picked.preview)), [picked])

  const save = useMutation({
    mutationFn: (p: Picked) => uploadAvatar(person.id, p.picture, p.side),
    onSuccess: (mediaID) => {
      setSaved({ was: person.avatar_media_id, now: mediaID })
      refreshPersonViews(queryClient)
      setPicked(null)
      setStatus('Photo saved.')
    },
    onError: (error) => setStatus(`The photo wasn’t saved. ${errorMessage(error)}`),
  })
  const remove = useMutation({
    mutationFn: () => removeAvatar(person.id),
    onSuccess: () => {
      setSaved({ was: person.avatar_media_id, now: null })
      refreshPersonViews(queryClient)
      setAsking(false)
      setStatus('Photo removed.')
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
    setStatus('')
    try {
      const square = await squarePhoto(file)
      setPicked({ ...square, preview: URL.createObjectURL(square.picture) })
    } catch {
      setStatus('That photo couldn’t be opened. Try a JPEG or PNG.')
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
          <button type="button" disabled={busy} onClick={choose} className={styles.link}>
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
        onYes={() => remove.mutate()}
        onCancel={() => {
          remove.reset()
          setAsking(false)
        }}
      />
    </div>
  )
}
