import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router'

import { adminKeys, listMembers } from '../../api/admin'
import { ApiError } from '../../api/client'
import { getPerson, type Person, personKeys } from '../../api/persons'
import { bornOn } from '../../lib/dates'
import { errorMessage } from '../../lib/errorMessage'
import { fullName, initials } from '../../lib/names'
import { gendered } from '../../lib/relation'
import { useSignedIn } from '../../lib/useSignedIn'
import { ContactDetails } from '../MyProfile/ContactDetails'
import { cameraIcon, StoryCard } from '../MyProfile/MyProfile'
import myProfile from '../MyProfile/MyProfile.module.css'
import { EditDetails } from '../PersonProfile/EditDetails'
import styles from './ManageProfile.module.css'

// My profile's page, opened by an admin for anyone in the tree (design-notes §4.9).
export function ManageProfile() {
  const { id = '' } = useParams()
  const { user } = useSignedIn()
  const isAdmin = user?.role === 'admin'
  const person = useQuery({ queryKey: personKeys.one(id), queryFn: ({ signal }) => getPerson(id, { signal }), enabled: isAdmin })
  const members = useQuery({ queryKey: adminKeys.members, queryFn: listMembers, enabled: isAdmin })

  if (!user) {
    return null
  }
  if (!isAdmin) {
    return <Navigate to={`/people/${encodeURIComponent(id)}`} replace />
  }
  if (user.person_id === id) {
    return <Navigate to="/profile" replace />
  }
  if (person.error) {
    const notFound = person.error instanceof ApiError && person.error.status === 404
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
  // Set up and enabled: an invited login that never set a password can't sign in yet.
  const canSignIn = members.data?.some((m) => m.person?.id === p.id && m.status === 'active')

  return (
    <main className={myProfile.page}>
      <title>{`${fullName(p)} — Pluviose Family Hub`}</title>
      <div className={myProfile.column}>
        <h1 className={myProfile.title}>{p.first_name}’s profile</h1>
        <div role="note" className={styles.banner}>
          <strong className={styles.bannerTitle}>You’re managing this profile as an admin</strong>
          {!p.is_deceased && canSignIn === true && gendered(p.gender, 'He', 'She', 'They') + ' can change this too, on ' + gendered(p.gender, 'his', 'her', 'their') + ' own My profile.'}
          {p.is_deceased && `Admins keep ${p.first_name}’s profile up to date.`}
          {!p.is_deceased && canSignIn === false &&
            `${p.first_name} has no login yet, so admins keep it up to date. ` +
              gendered(
                p.gender,
                'If he joins, he’ll see what you filled in here on his own My profile.',
                'If she joins, she’ll see what you filled in here on her own My profile.',
                'If they join, they’ll see what you filled in here on their own My profile.',
              )}
        </div>
        {/* Keyed by person, so nothing typed for one is saved to the next. */}
        <StoryCard key={p.id} person={p} mine={false} label={`${p.first_name}’s story`} details={<Who person={p} />} />
        <ContactDetails key={`contacts-${p.id}`} owner={{ personId: p.id, mine: false }} firstName={p.first_name} />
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

function Who({ person }: { person: Person }) {
  const [editing, setEditing] = useState(false)
  const editButton = useRef<HTMLButtonElement>(null)
  // After the sheet's cleanup has lifted inert from the page, or the focus call would be ignored.
  const sheetClosed = useRef(false)
  useEffect(() => {
    if (!editing && sheetClosed.current) {
      sheetClosed.current = false
      editButton.current?.focus()
    }
  }, [editing])
  const born = bornOn(person.birth_date, person.birth_date_precision)

  return (
    <div className={myProfile.who}>
      {/* A pointer shortcut to Edit details, so keyboards and screen readers meet one control, not two. */}
      <button type="button" onClick={() => setEditing(true)} tabIndex={-1} aria-hidden="true" className={myProfile.avatarButton}>
        <span className={myProfile.avatar}>{initials(person)}</span>
        <span className={myProfile.camera}>{cameraIcon}</span>
      </button>
      <div className={myProfile.whoWords}>
        <span className={myProfile.name}>{fullName(person)}</span>
        {person.nickname && <span className={styles.nickname}>“{person.nickname}”</span>}
        <span className={myProfile.muted}>{born ? `Born ${born}` : 'No birthday yet'}</span>
        <button ref={editButton} type="button" onClick={() => setEditing(true)} className={myProfile.edit}>
          Edit details
        </button>
      </div>
      {editing && (
        <EditDetails
          person={person}
          onClose={() => {
            sheetClosed.current = true
            setEditing(false)
          }}
        />
      )}
    </div>
  )
}
