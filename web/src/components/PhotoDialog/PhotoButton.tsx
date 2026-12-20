import { useState } from 'react'

import type { Person } from '../../api/persons'
import { initials } from '../../lib/names'
import { Picture } from '../Picture/Picture'
import { PhotoDialog } from './PhotoDialog'
import styles from './PhotoDialog.module.css'

// The picture with a camera badge, opening the photo dialog; circle sizes it. For forms that hold the person they
// opened with, it shows what was just saved.
export function PhotoButton({ person, mine, circle }: { person: Person; mine: boolean; circle?: string }) {
  const [open, setOpen] = useState(false)
  const [saved, setSaved] = useState<{ was: string | null; now: string | null } | null>(null)
  // Once the person read back differs from what the save replaced, it has caught up (or changed since): it wins.
  if (saved && saved.was !== person.avatar_media_id) {
    setSaved(null)
  }
  const avatar = saved ? saved.now : person.avatar_media_id
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={mine ? 'Change your photo' : `Change ${person.first_name}’s photo`}
        className={styles.button}
      >
        <Picture mediaID={avatar} initials={initials(person)} className={circle} />
        <span aria-hidden="true" className={styles.camera}>
          <svg width="16" height="16" viewBox="0 0 24 24">
            <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
            <circle cx="12" cy="13" r="3.5" />
          </svg>
        </span>
      </button>
      <PhotoDialog
        person={{ ...person, avatar_media_id: avatar }}
        mine={mine}
        open={open}
        onClose={() => setOpen(false)}
        onSaved={(now) => setSaved({ was: person.avatar_media_id, now })}
      />
    </>
  )
}
