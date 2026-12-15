import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link, Navigate } from 'react-router'

import { onSessionEnded, sameSession, sessionGeneration } from '../../api/auth'
import { ApiError } from '../../api/client'
import { myContactsQuery, NotYoursError, RelinkedError } from '../../api/contacts'
import { type Person, personKeys, updateOwnProfile } from '../../api/persons'
import { ContactSwitch, contactSwitchKey } from '../../components/ContactSwitch/ContactSwitch'
import { byType, typeName } from '../../lib/contactTypes'
import { errorMessage, refusedMessage } from '../../lib/errorMessage'
import { initials } from '../../lib/names'
import { useSignedIn } from '../../lib/useSignedIn'
import page from '../../styles/sunsetPage.module.css'
import styles from './FirstSetup.module.css'

const steps = 2

// design-notes §3.4: right after an invite's password is set, for the person the login is linked to.
export function FirstSetup() {
  const { user, person, personSettled, error } = useSignedIn()

  if (error instanceof ApiError && error.status === 401) {
    return <Navigate to="/auth/login" replace state={{ from: '/setup' }} />
  }
  if (user && !user.person_id) {
    return <Navigate to="/" replace />
  }

  return (
    <>
      <title>Getting started — Pluviose Family Hub</title>
      <main className={page.main}>
        <div className={page.steps}>
          {person ? (
            // Keyed by person: if an admin relinks the login, nothing typed for one person goes to another.
            <Steps key={person.id} person={person} />
          ) : error ? (
            <p role="alert" className={page.error}>
              {errorMessage(error)}
            </p>
          ) : user && personSettled ? (
            <p role="alert" className={page.error}>
              Your profile didn’t load. Refresh the page to try again.
            </p>
          ) : (
            <p className={page.sub}>Loading…</p>
          )}
        </div>
      </main>
    </>
  )
}

function Steps({ person }: { person: Person }) {
  const queryClient = useQueryClient()
  const [step, setStep] = useState(0)
  // Only what they've typed: until then it follows the story on file, which may be refreshed meanwhile.
  const [draft, setDraft] = useState<string | null>(null)
  const bio = draft ?? person.bio ?? ''
  const changed = draft !== null && draft.trim() !== (person.bio ?? '').trim()
  const heading = useRef<HTMLHeadingElement>(null)
  const moved = useRef(false)

  // The buttons stay put while the step above them changes, so focus moves to the new heading for screen readers.
  useEffect(() => {
    if (moved.current) {
      heading.current?.focus()
    }
  }, [step])

  // Held while a save runs: leaving its step would hide its failure, and with it a change that never saved.
  const switching = useIsMutating({ mutationKey: contactSwitchKey() }) > 0
  const goTo = (next: number) => {
    moved.current = true
    setStep(next)
  }
  const last = step === steps - 1

  const saveBio = useMutation({
    mutationFn: () => updateOwnProfile(person.id, { bio: bio.trim() || null }),
    onMutate: sessionGeneration,
    onSuccess: (updated, _, since) => {
      if (!sameSession(since)) {
        return
      }
      queryClient.setQueryData<Person>(personKeys.one(person.id), (old) => old && { ...old, bio: updated.bio })
      void queryClient.invalidateQueries({ queryKey: personKeys.one(person.id) })
      setDraft(null)
      goTo(1)
    },
    onError: onSessionEnded(queryClient),
  })

  const busy = saveBio.isPending || switching
  const onContinue = () => {
    if (busy) {
      return
    }
    if (changed) {
      saveBio.mutate()
    } else {
      goTo(1)
    }
  }

  return (
    <>
      <div
        role="progressbar"
        aria-label="Getting started"
        aria-valuemin={1}
        aria-valuemax={steps}
        aria-valuenow={step + 1}
        aria-valuetext={`Step ${step + 1} of ${steps}`}
        className={page.progress}
      >
        <span style={{ width: `${((step + 1) / steps) * 100}%` }} />
      </div>
      <p aria-hidden="true" className={page.count}>
        {step + 1} of {steps}
      </p>

      {step === 0 && (
        <section key="about" aria-labelledby="fs-h0" className={page.step}>
          <h1 ref={heading} id="fs-h0" tabIndex={-1} className={page.title}>
            Let the family see who you are
          </h1>
          <div className={styles.about}>
            <div className={styles.photo}>
              <span aria-hidden="true" className={styles.avatar}>
                {initials(person)}
              </span>
              {/* Photos arrive with uploads in Phase 5. */}
              <button type="button" aria-disabled="true" className={`pill ${page.ghost} ${styles.photoButton}`}>
                Add a photo
              </button>
            </div>
            <div className={styles.bioField}>
              <label htmlFor="fs-bio" className={page.label}>
                A line or two about you
              </label>
              <textarea
                id="fs-bio"
                rows={4}
                // Held still while it saves, so nothing typed meanwhile is lost.
                readOnly={saveBio.isPending}
                value={bio}
                onChange={(event) => {
                  setDraft(event.target.value)
                  saveBio.reset()
                }}
                className={`${page.textarea} ${styles.bio}`}
              />
            </div>
          </div>
          {saveBio.isError && (
            <p role="alert" className={page.error}>
              {refusedMessage(saveBio.error)}
            </p>
          )}
        </section>
      )}

      {step === 1 && (
        <section key="reach" aria-labelledby="fs-h1" className={page.step}>
          <h1 ref={heading} id="fs-h1" tabIndex={-1} className={page.title}>
            How can family reach you?
          </h1>
          <Contacts personId={person.id} />
        </section>
      )}

      <div className={styles.actions}>
        {step > 0 && (
          <button type="button" onClick={() => !busy && goTo(step - 1)} aria-disabled={busy || undefined} className={`pill ${page.ghost}`}>
            Back
          </button>
        )}
        {!last && (
          <button
            type="button"
            onClick={() => {
              if (!busy) {
                saveBio.reset()
                goTo(step + 1)
              }
            }}
            aria-disabled={busy || undefined}
            className={styles.skip}
          >
            Skip for now
          </button>
        )}
        {last ? (
          // The tree opens centered on whoever is signed in.
          <Link
            to="/tree"
            onClick={(event) => busy && event.preventDefault()}
            aria-disabled={busy || undefined}
            className={`pill ${page.go} ${styles.toTree}`}
          >
            See my family tree
          </Link>
        ) : (
          <button type="button" onClick={onContinue} aria-disabled={busy || undefined} className={`pill ${page.go}`}>
            Continue
          </button>
        )}
      </div>
    </>
  )
}

function Contacts({ personId }: { personId: string }) {
  const contacts = useQuery(myContactsQuery(personId))

  // A relink means the page is about to reload as the new person.
  if (contacts.isPending || contacts.error instanceof RelinkedError) {
    return <p className={page.sub}>Loading…</p>
  }
  // Rows read before a failed reload stay, as on My profile, unless they turned out to be someone else's.
  if (!contacts.data || contacts.error instanceof NotYoursError) {
    return (
      <p role="alert" className={page.error}>
        {errorMessage(contacts.error!)}
      </p>
    )
  }
  if (contacts.data.length === 0) {
    return <p className={page.sub}>Nothing here yet. You can add a phone, email or address on My profile.</p>
  }
  return (
    <div className={styles.contacts}>
      {[...contacts.data].sort(byType).map((contact) => (
        <div key={contact.id} className={styles.contact}>
          <div className={styles.contactText}>
            <span id={`fs-${contact.id}`} className={styles.contactLabel}>
              {contact.label ?? typeName(contact)}
            </span>
            <span>{contact.value}</span>
          </div>
          <ContactSwitch owner={{ personId, mine: true }} contact={contact} labelledBy={`fs-${contact.id}`} size="small" />
        </div>
      ))}
    </div>
  )
}
