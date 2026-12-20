import * as Dialog from '@radix-ui/react-dialog'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, Fragment, type ReactNode, useState } from 'react'
import { Link } from 'react-router'

import { onSessionEnded, sameSession, sessionGeneration } from '../../api/auth'
import { type Person, personKeys, updateOwnProfile, updatePerson } from '../../api/persons'
import { treeKeys } from '../../api/tree'
import { bornOn } from '../../lib/dates'
import { refusedMessage } from '../../lib/errorMessage'
import { Picture } from '../../components/Picture/Picture'
import { PhotoDialog } from '../../components/PhotoDialog/PhotoDialog'
import dialog from '../../components/PhotoDialog/PhotoDialog.module.css'
import { completeName, initials, maidenOrMiddle, maxNameLength } from '../../lib/names'
import { refreshPersonViews } from '../../lib/personViews'
import { useSignedIn } from '../../lib/useSignedIn'
import { ContactDetails } from './ContactDetails'
import { EmailsCard } from './EmailsCard'
import styles from './MyProfile.module.css'

// design-notes §4.8. Photo uploads arrive in Phase 5.
export function MyProfile() {
  const { user, person, personSettled } = useSignedIn()
  if (!user) {
    return null
  }

  return (
    <main className={styles.page}>
      <h1 className={styles.title}>My profile</h1>
      {/* Three columns (owner's pick A, 2026-12-18): you and your story, how to reach you, then emails. */}
      <div className={styles.columns}>
        {person ? (
          // Keyed by person: if an admin relinks the login, nothing typed for one person may be saved to another.
          <Fragment key={person.id}>
            <div className={styles.column}>
              <StoryCard person={person} mine label="Headline" details={<Details person={person} />} />
            </div>
            <div className={styles.column}>
              <ContactDetails owner={{ personId: person.id, mine: true }} hint="Nothing is shared until you turn it on." />
            </div>
          </Fragment>
        ) : (
          <div className={styles.column}>
            {!personSettled ? (
              // Briefly, after an admin relinks the login: who it's linked to now is still loading.
              <p className={styles.card}>Loading…</p>
            ) : user.person_id ? (
              <p role="alert" className={styles.card}>
                Your profile didn’t load. Refresh the page to try again.
              </p>
            ) : (
              <p className={styles.card}>
                Your login isn’t linked to you in the tree yet, so there’s no profile to fill in. An admin can link it.
              </p>
            )}
          </div>
        )}
        {/* Requests, sign-in and Suggest a relative live in the account menu (owner's call, 2026-11-21; kept 2026-12-18). */}
        <aside className={styles.column}>
          <EmailsCard />
          {person && (
            <Link to="/tree" className={`pill ${styles.seeMe}`}>
              See me in the tree
            </Link>
          )}
        </aside>
      </div>
    </main>
  )
}

// Your own (mine), or anyone's on an admin's Manage profile.
export function StoryCard({ person, mine, label, details }: { person: Person; mine: boolean; label: string; details: ReactNode }) {
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<string | null>(null)
  const [justSaved, setJustSaved] = useState(false)
  const saved = (person.bio ?? '').trim()
  const text = draft ?? person.bio ?? ''
  const changed = draft !== null && draft.trim() !== saved
  const save = useMutation({
    mutationFn: () => (mine ? updateOwnProfile : updatePerson)(person.id, { bio: text.trim() || null }),
    onMutate: sessionGeneration,
    onSuccess: (updated, _, since) => {
      if (!sameSession(since)) {
        return
      }
      // Only the story: a details save answering out of order mustn't be undone by this one.
      queryClient.setQueryData<Person>(personKeys.one(person.id), (old) => old && { ...old, bio: updated.bio })
      // Where a story shows: profiles and the tree's excerpt. A read that left before this save mustn't land after it.
      for (const queryKey of [['persons'], treeKeys.all]) {
        void queryClient.invalidateQueries({ queryKey })
      }
      setDraft(null)
      setJustSaved(true)
    },
    onError: onSessionEnded(queryClient),
  })

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (changed && !save.isPending) {
      save.mutate()
    }
  }

  return (
    <section aria-label="Photo and story" className={styles.card}>
      {details}
      <form className={styles.story} onSubmit={onSubmit}>
        <label htmlFor="mp-bio" className={styles.label}>
          {label}
        </label>
        <textarea
          id="mp-bio"
          rows={3}
          // Held still while it saves, so nothing typed meanwhile is lost when the saved text comes back.
          readOnly={save.isPending}
          value={text}
          onChange={(e) => {
            setDraft(e.target.value)
            setJustSaved(false)
            save.reset()
          }}
          className={`${styles.input} ${styles.bio}`}
        />
        <div className={styles.actions}>
          <button
            type="submit"
            aria-disabled={!changed || save.isPending || undefined}
            className={`pill ${styles.save}`}
          >
            Save
          </button>
          {changed && (
            <button
              type="button"
              onClick={() => {
                if (!save.isPending) {
                  setDraft(null)
                  save.reset()
                }
              }}
              aria-disabled={save.isPending || undefined}
              className={`pill ${styles.cancel}`}
            >
              Cancel
            </button>
          )}
        </div>
        <span role="status" className={styles.small}>
          {justSaved && 'Saved.'}
        </span>
        {save.isError && (
          <p role="alert" className={styles.formError}>
            {refusedMessage(save.error)}
          </p>
        )}
      </form>
    </section>
  )
}

// The viewer's own date, not UTC's, which is already tomorrow on a US evening.
const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const cameraIcon = (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24">
    <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
    <circle cx="12" cy="13" r="3.5" />
  </svg>
)

// The photo, name and birthday at the top of a profile card; children is its edit control. onPhoto: the photo
// opens its own flow, apart from the details (owner, 2026-12-19); nickname: shown in quotes under the name.
export function Who({
  person,
  onEdit,
  onPhoto,
  photoLabel = 'Change your photo',
  nickname = false,
  children,
}: {
  person: Person
  onEdit: () => void
  onPhoto?: () => void
  photoLabel?: string
  nickname?: boolean
  children: ReactNode
}) {
  const born = bornOn(person.birth_date, person.birth_date_precision)
  return (
    <div className={styles.who}>
      {onPhoto ? (
        <button type="button" onClick={onPhoto} aria-label={photoLabel} className={styles.avatarButton}>
          <Picture mediaID={person.avatar_media_id} initials={initials(person)} className={styles.avatar} />
          <span className={styles.camera}>{cameraIcon}</span>
        </button>
      ) : (
        // A pointer shortcut to the edit control, so keyboards and screen readers meet one control, not two.
        <button type="button" onClick={onEdit} tabIndex={-1} aria-hidden="true" className={styles.avatarButton}>
          <Picture mediaID={person.avatar_media_id} initials={initials(person)} className={styles.avatar} />
        </button>
      )}
      <div className={styles.whoWords}>
        <span className={styles.name}>{completeName(person)}</span>
        {nickname && person.nickname && <span className={styles.nickname}>“{person.nickname}”</span>}
        <span className={styles.muted}>{born ? `Born ${born}` : 'No birthday yet'}</span>
        {children}
      </div>
    </div>
  )
}

// Only a full date fills the field: a masked one ("--06-06") would show empty, and saving would then clear it.
const exactDateOf = (p: Person) =>
  p.birth_date_precision === 'day' && /^\d{4}-\d{2}-\d{2}$/.test(p.birth_date ?? '') ? p.birth_date! : ''

// Name and birthday are each person's to fix: admins can't know every birthday (architecture §4).
function Details({ person }: { person: Person }) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [photo, setPhoto] = useState(false)
  const [first, setFirst] = useState('')
  const [middle, setMiddle] = useState('')
  const [last, setLast] = useState('')
  const [nickname, setNickname] = useState('')
  const [date, setDate] = useState('')
  const [noFirst, setNoFirst] = useState(false)
  const [future, setFuture] = useState(false)
  // As it was when the form opened: a save sends only what changed since, so a refresh can't turn into an undo.
  const [opened, setOpened] = useState(person)
  const exactDate = exactDateOf(opened)
  const born = bornOn(person.birth_date, person.birth_date_precision)

  // Only what changed: a partial date on file ("1978") stays unless a full one is picked.
  const optional = (value: string) => value.trim() || null
  const shownMiddle = maidenOrMiddle(opened)
  // Only when the box is changed: a save of other fields mustn't write back a name someone else fixed meanwhile.
  const movesMaiden = opened.middle_name === null && shownMiddle !== null && optional(middle) !== shownMiddle
  const changes = {
    ...(first.trim() !== opened.first_name && { first_name: first.trim() }),
    // One box for either (owner's call, 2026-12-19): a maiden name on its own moves into the middle name.
    ...(optional(middle) !== shownMiddle && { middle_name: optional(middle), ...(movesMaiden && { maiden_name: null }) }),
    ...(optional(last) !== opened.last_name && { last_name: optional(last) }),
    ...(optional(nickname) !== opened.nickname && { nickname: optional(nickname) }),
    ...(date !== exactDate && date !== '' && { birth_date: date, birth_date_precision: 'day' as const }),
    // Emptying the field clears the date; a partial one shows empty, so it's kept.
    ...(date === '' && exactDate !== '' && { birth_date: null, birth_date_precision: null }),
  }

  const save = useMutation({
    mutationFn: () => updateOwnProfile(person.id, changes),
    onMutate: sessionGeneration,
    onSuccess: (updated, _, since) => {
      if (!sameSession(since)) {
        return
      }
      const { first_name, middle_name, maiden_name, last_name, nickname, birth_date, birth_date_precision } = updated
      queryClient.setQueryData<Person>(
        personKeys.one(person.id),
        (old) => old && { ...old, first_name, middle_name, maiden_name, last_name, nickname, birth_date, birth_date_precision },
      )
      refreshPersonViews(queryClient)
      setEditing(false)
    },
    onError: onSessionEnded(queryClient),
  })

  const open = () => {
    setOpened(person)
    setFirst(person.first_name)
    setMiddle(maidenOrMiddle(person) ?? '')
    setLast(person.last_name ?? '')
    setNickname(person.nickname ?? '')
    setDate(exactDateOf(person))
    setNoFirst(false)
    setFuture(false)
    save.reset()
    setEditing(true)
  }

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (save.isPending) {
      return
    }
    // Checked here: the form is noValidate, so the field's max alone doesn't stop a typed future date.
    const inFuture = date > today()
    setNoFirst(first.trim() === '')
    setFuture(inFuture)
    if (first.trim() === '' || inFuture) {
      return
    }
    if (Object.keys(changes).length === 0) {
      setEditing(false)
      return
    }
    save.mutate()
  }

  const close = () => !save.isPending && setEditing(false)
  return (
    <>
      <PhotoDialog person={person} mine open={photo} onClose={() => setPhoto(false)} />
      {/* In a dialog, like the photo (owner, 2026-12-19): the card behind stays as it is. Edit is its Trigger, so
          closing it hands focus back there. */}
      <Dialog.Root open={editing} onOpenChange={(next) => (next ? open() : close())}>
        <Who person={person} onEdit={open} onPhoto={() => setPhoto(true)} nickname>
          <Dialog.Trigger asChild>
            <button type="button" className={`pill ${styles.editInfo}`}>
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24">
                <path d="M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4" />
              </svg>
              Edit info
            </button>
          </Dialog.Trigger>
        </Who>
        <Dialog.Portal>
          <Dialog.Overlay className={dialog.scrim} />
          <Dialog.Content aria-describedby={undefined} className={`${dialog.dialog} ${styles.formDialog}`}>
            <Dialog.Title className={dialog.title}>Your details</Dialog.Title>
    <form noValidate onSubmit={onSubmit} aria-label="Your details" className={styles.detailsFields}>
      <div className={styles.detailsFields}>
        <div className={styles.nameFields}>
          <div className={styles.field}>
            <label htmlFor="mp-first" className={styles.label}>
              First Name
            </label>
            <input
              id="mp-first"
              maxLength={maxNameLength}
              autoComplete="given-name"
              readOnly={save.isPending}
              value={first}
              onChange={(e) => setFirst(e.target.value)}
              aria-invalid={noFirst || undefined}
              aria-describedby={noFirst ? 'mp-first-error' : undefined}
              className={styles.input}
            />
            {noFirst && (
              <span id="mp-first-error" role="alert" className={styles.fieldError}>
                Enter your first name.
              </span>
            )}
          </div>
          <div className={styles.field}>
            <label htmlFor="mp-middle" className={styles.label}>
              Maiden or Middle Name <span className={styles.optional}>(optional)</span>
            </label>
            <input
              id="mp-middle"
              maxLength={maxNameLength}
              autoComplete="additional-name"
              readOnly={save.isPending}
              value={middle}
              onChange={(e) => setMiddle(e.target.value)}
              className={styles.input}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="mp-last" className={styles.label}>
              Last Name
            </label>
            <input
              id="mp-last"
              maxLength={maxNameLength}
              autoComplete="family-name"
              readOnly={save.isPending}
              value={last}
              onChange={(e) => setLast(e.target.value)}
              className={styles.input}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="mp-nickname" className={styles.label}>
              Nickname <span className={styles.optional}>(optional)</span>
            </label>
            <input
              id="mp-nickname"
              maxLength={maxNameLength}
              autoComplete="nickname"
              readOnly={save.isPending}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              className={styles.input}
            />
          </div>
        </div>
        <div className={styles.field}>
          <label htmlFor="mp-birthday" className={styles.label}>
            Birthday
          </label>
          <input
            id="mp-birthday"
            type="date"
            readOnly={save.isPending}
            value={date}
            max={today()}
            aria-invalid={future || undefined}
            aria-describedby={future ? 'mp-birthday-error' : born && !exactDate ? 'mp-birthday-hint' : undefined}
            onChange={(e) => setDate(e.target.value)}
            className={`${styles.input} ${styles.date}`}
          />
          {future && (
            <span id="mp-birthday-error" role="alert" className={styles.fieldError}>
              Pick a date that isn’t in the future.
            </span>
          )}
          {born && !exactDate && (
            <span id="mp-birthday-hint" className={styles.small}>
              On file: {born}. Pick the full date to change it.
            </span>
          )}
        </div>
        {save.isError && (
          <p role="alert" className={styles.formError}>
            {refusedMessage(save.error)}
          </p>
        )}
        <div className={styles.actions}>
          <button type="submit" aria-disabled={save.isPending || undefined} className={`pill ${styles.save}`}>
            Save
          </button>
          <button type="button" onClick={close} aria-disabled={save.isPending || undefined} className={`pill ${styles.cancel}`}>
            Cancel
          </button>
        </div>
      </div>
    </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  )
}
