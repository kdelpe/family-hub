import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router'

import { membersQuery } from '../../api/admin'
import { ApiError } from '../../api/client'
import { getPerson, type Person, personKeys } from '../../api/persons'
import { errorMessage } from '../../lib/errorMessage'
import { fullName } from '../../lib/names'
import { gendered } from '../../lib/relation'
import { useSignedIn } from '../../lib/useSignedIn'
import { ContactDetails } from '../MyProfile/ContactDetails'
import { StoryCard, Who } from '../MyProfile/MyProfile'
import myProfile from '../MyProfile/MyProfile.module.css'
import { PhotoDialog } from '../../components/PhotoDialog/PhotoDialog'
import { EditDetails } from '../PersonProfile/EditDetails'
import styles from './ManageProfile.module.css'

// My profile's page, opened by an admin for anyone in the tree (design-notes §4.9).
export function ManageProfile() {
  const { id = '' } = useParams()
  const { user } = useSignedIn()
  const isAdmin = user?.role === 'admin'
  const person = useQuery({ queryKey: personKeys.one(id), queryFn: ({ signal }) => getPerson(id, { signal }), enabled: isAdmin })
  // Only to word the note: someone who has passed away needs no login.
  const members = useQuery({ ...membersQuery, enabled: isAdmin && person.data?.is_deceased === false })

  if (!user) {
    return null
  }
  if (!isAdmin) {
    return <Navigate to={`/people/${encodeURIComponent(id)}`} replace />
  }
  if (user.person_id === id) {
    return <Navigate to="/profile" replace />
  }
  const notFound = person.error instanceof ApiError && person.error.status === 404
  // A failed refresh mustn't take away what's being typed, unless they've been taken off the tree meanwhile.
  if (person.error && (!person.data || notFound)) {
    return (
      <main className={myProfile.page}>
        <title>{`${notFound ? 'Not found' : 'Manage profile'} — Pluviose Family Hub`}</title>
        <div className={myProfile.column}>
          {notFound ? (
            <p className={myProfile.card}>
              We couldn’t find that person. <Link to="/members">See everyone in Members</Link>
            </p>
          ) : (
            <p role="alert" className={myProfile.card}>
              {errorMessage(person.error)}
            </p>
          )}
        </div>
      </main>
    )
  }
  if (!person.data) {
    return null
  }
  const p = person.data
  const login = members.data?.find((m) => m.person?.id === p.id)?.status
  const they = (he: string, she: string, other: string) => gendered(p.gender, he, she, other)
  const note = p.is_deceased
    ? `Admins keep ${p.first_name}’s profile up to date.`
    : !members.data
      ? members.isError
        ? `We couldn’t check whether ${p.first_name} has a login.`
        : null
      : login === 'active'
          ? they('He can change this too, on his own My profile.', 'She can change this too, on her own My profile.', 'They can change this too, on their own My profile.')
          : login === 'disabled'
            ? `${p.first_name}’s login is turned off, so admins keep it up to date.`
            : `${p.first_name} has no login yet, so admins keep it up to date. ` +
              they(
                'If he joins, he’ll see what you filled in here on his own My profile.',
                'If she joins, she’ll see what you filled in here on her own My profile.',
                'If they join, they’ll see what you filled in here on their own My profile.',
              )

  return (
    <main className={myProfile.page}>
      <title>{`${fullName(p)} — Pluviose Family Hub`}</title>
      <div className={myProfile.column}>
        <h1 className={myProfile.title}>{p.first_name}’s profile</h1>
        <div role="note" className={styles.banner}>
          <strong className={styles.bannerTitle}>You’re managing this profile as an admin</strong>
          {note}
        </div>
        {/* Keyed by person, so nothing typed for one is saved to the next. */}
        <StoryCard key={p.id} person={p} mine={false} label="Headline" details={<WhoWithEdit person={p} />} />
        <ContactDetails
          key={`contacts-${p.id}`}
          owner={{ personId: p.id, mine: false, askable: !p.is_deceased && (members.data ? login === 'active' : undefined) }}
          hint={p.is_deceased ? 'What you add starts hidden.' : `What you add starts hidden. Turn it on only once ${p.first_name} says it’s OK.`}
        />
      </div>
      <aside className={myProfile.aside}>
        <Link to={`/tree?person=${encodeURIComponent(p.id)}`} className={`pill ${myProfile.seeMe}`}>
          See {p.first_name} in the tree
        </Link>
        <Link to={`/people/${encodeURIComponent(p.id)}`} className={styles.back}>
          ← Back to {p.first_name}’s profile
        </Link>
      </aside>
    </main>
  )
}

function WhoWithEdit({ person }: { person: Person }) {
  const [editing, setEditing] = useState(false)
  const [photo, setPhoto] = useState(false)
  const editButton = useRef<HTMLButtonElement>(null)
  // After the sheet's cleanup has lifted inert from the page, or the focus call would be ignored.
  const sheetClosed = useRef(false)
  useEffect(() => {
    if (!editing && sheetClosed.current) {
      sheetClosed.current = false
      editButton.current?.focus()
    }
  }, [editing])

  return (
    <>
      <Who
        person={person}
        onEdit={() => setEditing(true)}
        onPhoto={() => setPhoto(true)}
        photoLabel={`Change ${person.first_name}’s photo`}
        nickname
      >
        <button ref={editButton} type="button" onClick={() => setEditing(true)} className={`pill ${myProfile.editInfo}`}>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24">
            <path d="M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4" />
          </svg>
          Edit details
        </button>
      </Who>
      <PhotoDialog person={person} mine={false} open={photo} onClose={() => setPhoto(false)} />
      {editing && (
        <EditDetails
          person={person}
          onClose={() => {
            sheetClosed.current = true
            setEditing(false)
          }}
        />
      )}
    </>
  )
}
