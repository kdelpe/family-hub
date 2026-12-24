import * as Dialog from '@radix-ui/react-dialog'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, Fragment, type ReactNode, useState } from 'react'

import { onSessionEnded, sameSession, sessionGeneration } from '../../api/auth'
import { maxBioLength, type Person, personKeys, updateOwnProfile } from '../../api/persons'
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
import { AddRelativeButton, SuggestRelativeLink } from '../PersonProfile/AddRelativeButton'
import { EditInfoButton } from '../PersonProfile/EditDetails'
import styles from './MyProfile.module.css'

// design-notes §4.8. Photo uploads arrive in Phase 5.
export function MyProfile() {
  const { user, person, personSettled } = useSignedIn()
  if (!user) {
    return null
  }

  return (
    <main className={styles.page}>
      {person ? (
        // Keyed by person: if an admin relinks the login, nothing typed for one person may be saved to another.
        <Fragment key={person.id}>
          {/* Not a heading: the header's name is the page's h1. */}
          <p className={styles.title}>My profile</p>
          {/* One card, the header across its top and contacts under it, with emails beside (owner's pick A1 sunset,
              2026-12-20). */}
          <div className={styles.withEmails}>
            <div className={styles.profileCard}>
              <MyHeader person={person} isAdmin={user.role === 'admin'} />
              <ContactDetails owner={{ personId: person.id, mine: true }} hint="Nothing is shared until you turn it on, and your address never is." />
            </div>
            {/* Requests, sign-in and Suggest a relative live in the account menu (owner's call, 2026-11-21; kept 2026-12-18). */}
            <EmailsCard />
          </div>
        </Fragment>
      ) : (
        <>
          <h1 className={styles.title}>My profile</h1>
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
          <EmailsCard />
        </>
      )}
    </main>
  )
}

// No "See me in the tree": the Family tree tab opens on you. Your own page sends you here, so this is where an admin
// adds their own relatives, and a member suggests one (owner, 2026-12-20).
function MyHeader({ person, isAdmin }: { person: Person; isAdmin: boolean }) {
  const [photo, setPhoto] = useState(false)
  const born = bornOn(person.birth_date, person.birth_date_precision)
  return (
    <>
      <ProfileHeader
        person={person}
        facts={[born ? `Born ${born}` : 'No birthday yet', person.birth_place]}
        onPhoto={() => setPhoto(true)}
        photoLabel="Change your photo"
      >
        {/* An admin's own page is this one, so they get the full dialog: birthplace, sex, death date, date precision. */}
        {isAdmin ? <EditInfoButton person={person} mine /> : <OwnDetailsButton person={person} />}
        {isAdmin ? <AddRelativeButton person={person} /> : <SuggestRelativeLink />}
      </ProfileHeader>
      <PhotoDialog person={person} mine open={photo} onClose={() => setPhoto(false)} />
    </>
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

// The top of a profile's card (owner's pick A1 sunset, 2026-12-20): the photo, who they are to you (kicker), the name,
// their Headline as a quote, then the actions (children). onPhoto makes the photo a button that opens its own flow.
export function ProfileHeader({
  person,
  kicker,
  facts,
  onPhoto,
  photoLabel,
  children,
}: {
  person: Person
  kicker?: string
  facts: (string | null | undefined)[]
  onPhoto?: () => void
  photoLabel?: string
  children: ReactNode
}) {
  const picture = <Picture mediaID={person.avatar_media_id} initials={initials(person)} className={styles.avatar} />
  const line = facts.filter(Boolean).join(' · ')
  return (
    <section aria-labelledby="profile-name" className={styles.header}>
      {onPhoto ? (
        <button type="button" onClick={onPhoto} aria-label={photoLabel} className={styles.avatarButton}>
          {picture}
          <span className={styles.camera}>{cameraIcon}</span>
        </button>
      ) : (
        picture
      )}
      <div className={styles.headerInfo}>
        {kicker && <span className={styles.kicker}>{kicker}</span>}
        <h1 id="profile-name" className={styles.headerName}>
          {completeName(person)}
        </h1>
        {person.nickname && <span className={styles.nickname}>“{person.nickname}”</span>}
        {line && <span className={styles.headerMeta}>{line}</span>}
        {person.bio && <p className={styles.quote}>“{person.bio}”</p>}
      </div>
      <div className={styles.headerActions}>{children}</div>
    </section>
  )
}

// Only a full date fills the field: a masked one ("--06-06") would show empty, and saving would then clear it.
const exactDateOf = (p: Person) =>
  p.birth_date_precision === 'day' && /^\d{4}-\d{2}-\d{2}$/.test(p.birth_date ?? '') ? p.birth_date! : ''

// Name and birthday are each person's to fix: admins can't know every birthday (architecture §4).
export function OwnDetailsButton({ person }: { person: Person }) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [first, setFirst] = useState('')
  const [middle, setMiddle] = useState('')
  const [last, setLast] = useState('')
  const [nickname, setNickname] = useState('')
  const [bio, setBio] = useState('')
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
    ...(optional(bio) !== opened.bio && { bio: optional(bio) }),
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
      const { first_name, middle_name, maiden_name, last_name, nickname, bio, birth_date, birth_date_precision } = updated
      queryClient.setQueryData<Person>(
        personKeys.one(person.id),
        (old) => old && { ...old, first_name, middle_name, maiden_name, last_name, nickname, bio, birth_date, birth_date_precision },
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
    setBio(person.bio ?? '')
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
      {/* In a dialog, like the photo (owner, 2026-12-19): the header behind stays as it is. Edit is its Trigger, so
          closing it hands focus back there. */}
      <Dialog.Root open={editing} onOpenChange={(next) => (next ? open() : close())}>
        <Dialog.Trigger asChild>
          <button type="button" className={`pill ${styles.editInfo}`}>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24">
              <path d="M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4" />
            </svg>
            Edit info
          </button>
        </Dialog.Trigger>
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
          <label htmlFor="mp-headline" className={styles.label}>
            Headline <span className={styles.optional}>(optional)</span>
          </label>
          <textarea
            id="mp-headline"
            rows={2}
            maxLength={maxBioLength}
            readOnly={save.isPending}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            className={`${styles.input} ${styles.textarea}`}
          />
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
