import { useQuery } from '@tanstack/react-query'
import { type RefObject, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router'

import { membersQuery } from '../../api/admin'
import { ApiError } from '../../api/client'
import { type Contact, type ContactMethod, contactsQuery, isRequestable, kindWords, type RequestKind, requestKinds } from '../../api/contacts'
import { getPerson, type Person, personKeys } from '../../api/persons'
import { treeQuery } from '../../api/tree'
import { AskButton } from '../../components/AskButton/AskButton'
import { birthday, lifespan } from '../../lib/dates'
import { mailtoLink } from '../../lib/email'
import { errorMessage } from '../../lib/errorMessage'
import { familyLinks } from '../../lib/familyLinks'
import { PhotoDialog } from '../../components/PhotoDialog/PhotoDialog'
import { byType, typeName } from '../../lib/contactTypes'
import { fullName } from '../../lib/names'
import { relationsTo } from '../../lib/relation'
import { useSignedIn } from '../../lib/useSignedIn'
import { ContactDetails, ContactIcon, iconTone } from '../MyProfile/ContactDetails'
import { ProfileHeader } from '../MyProfile/MyProfile'
import { AddRelativeButton, SuggestRelativeLink } from './AddRelativeButton'
import { EditInfoButton } from './EditDetails'
import mine from '../MyProfile/MyProfile.module.css'
import styles from './PersonProfile.module.css'

// A full profile (design-notes §4.9). Photos and moments join it with media and events (Phase 5).
export function PersonProfile() {
  const { id = '' } = useParams()
  const { user } = useSignedIn()
  const viewerId = user?.person_id ?? null
  const isAdmin = user?.role === 'admin'
  const person = useQuery({ queryKey: personKeys.one(id), queryFn: ({ signal }) => getPerson(id, { signal }) })
  const tree = useQuery(treeQuery)
  const reachTitle = useRef<HTMLHeadingElement>(null)
  // Admins edit the rows in place, through their own query; the read-only rows are for members.
  const contacts = useQuery({ ...contactsQuery(id), enabled: !isAdmin })
  // Only to know whether they can be asked: someone who has passed away needs no login.
  const members = useQuery({ ...membersQuery, enabled: isAdmin && person.data?.is_deceased === false })
  const links = useMemo(() => tree.data && familyLinks(tree.data), [tree.data])
  const relations = useMemo(
    () => (tree.data && links && viewerId ? relationsTo(tree.data, viewerId, links) : new Map<string, string>()),
    [tree.data, links, viewerId],
  )

  // Your own page is My profile, where you can edit it (owner, 2026-12-20).
  if (viewerId === id) {
    return <Navigate to="/profile" replace />
  }

  const notFound = person.error instanceof ApiError && person.error.status === 404
  // A failed refresh keeps the page shown, unless they were taken off the tree.
  if (person.error && (!person.data || notFound)) {
    return (
      <main className={styles.page}>
        <title>{`${notFound ? 'Not found' : 'Profile'} — Pluviose Family Hub`}</title>
        {notFound ? (
          <p>
            We couldn’t find that person. <Link to="/members">See everyone in Members</Link>
          </p>
        ) : (
          <p role="alert">{errorMessage(person.error)}</p>
        )}
      </main>
    )
  }
  if (!person.data) {
    return null
  }
  const p = person.data
  const name = fullName(p)
  const login = members.data?.find((m) => m.person?.id === p.id)?.status
  const relation = relations.get(p.id)
  const facts = [
    p.is_deceased ? lifespan(p) : birthday(p.birth_date) && `Birthday ${birthday(p.birth_date)}`,
    p.birth_place,
  ]

  return (
    <main className={styles.page}>
      <title>{`${name} — Pluviose Family Hub`}</title>
      {/* Back to the tree centred on them, not on you (owner, 2026-12-20). */}
      <Link to={`/tree?person=${encodeURIComponent(p.id)}`} className={styles.back}>
        ← Back to the family tree
      </Link>

      {/* My profile's card (owner's pick A1 sunset, 2026-12-20): who they are across the top, how to reach them below.
          Admins edit in place; keyed by person, so nothing typed for one is saved to the next. */}
      <div className={`${mine.profileCard} ${mine.pairs}`}>
        {isAdmin ? (
          <AdminHeader key={p.id} person={p} kicker={relation} facts={facts} />
        ) : (
          <ProfileHeader person={p} kicker={relation} facts={facts}>
            {viewerId && <SuggestRelativeLink personId={p.id} />}
          </ProfileHeader>
        )}
        {isAdmin ? (
          <ContactDetails
            key={`contacts-${p.id}`}
            owner={{ personId: p.id, mine: false, askable: !p.is_deceased && (members.data ? login === 'active' : undefined) }}
          />
        ) : (
          <section aria-labelledby="pp-reach" className={mine.contactsSection}>
            <h2 id="pp-reach" ref={reachTitle} tabIndex={-1} className={`${mine.cardTitle} ${mine.contactsHead}`}>
              Contact info
            </h2>
            {/* Only after a fetch that worked: a failed refresh mustn't keep showing a share taken back since. */}
            {contacts.isSuccess && (
              <ContactRows
                // Fresh buttons per person, so an ask on one profile doesn't show on the next.
                key={p.id}
                personId={p.id}
                firstName={p.first_name}
                contacts={contacts.data}
                returnFocus={reachTitle}
                // Not while a refresh (or its retries) runs, since the share may have been taken back.
                showShared={!contacts.isFetching}
              />
            )}
            {contacts.error && <p role="alert">{errorMessage(contacts.error)}</p>}
          </section>
        )}
      </div>
    </main>
  )
}

// The header with the photo and details editable by an admin, and Add a relative.
function AdminHeader({ person, kicker, facts }: { person: Person; kicker?: string; facts: (string | null | undefined)[] }) {
  const [photo, setPhoto] = useState(false)
  return (
    <>
      <ProfileHeader person={person} kicker={kicker} facts={facts} onPhoto={() => setPhoto(true)} photoLabel={`Change ${person.first_name}’s photo`}>
        <EditInfoButton person={person} />
        <AddRelativeButton person={person} />
      </ProfileHeader>
      <PhotoDialog person={person} mine={false} open={photo} onClose={() => setPhoto(false)} />
    </>
  )
}

const stubIcon = (kind: RequestKind): Pick<ContactMethod, 'kind' | 'platform'> =>
  kind === 'whatsapp' ? { kind: 'social', platform: 'whatsapp' } : { kind, platform: null }

// My profile's rows (owner, 2026-12-20): what's shared with the family or with you, then what you can ask for.
function ContactRows({
  personId,
  firstName,
  contacts,
  showShared,
  returnFocus,
}: {
  personId: string
  firstName: string
  contacts: Contact[]
  showShared: boolean
  returnFocus: RefObject<HTMLElement | null>
}) {
  const shown = contacts
    .filter((c): c is ContactMethod => !isRequestable(c) && (c.visibility === 'family' || (showShared && c.shared_with_you)))
    .sort(byType)
  const asks = contacts.filter(isRequestable).sort((a, b) => requestKinds.indexOf(a.kind) - requestKinds.indexOf(b.kind))
  if (shown.length === 0 && asks.length === 0) {
    return <p className={mine.muted}>Nothing shared with you yet.</p>
  }
  return (
    <div className={mine.contactList}>
      {shown.map((c) => {
        const link = c.kind === 'email' ? mailtoLink(c.value) : (c.href ?? undefined)
        return (
          <div key={c.id} className={mine.contact}>
            <span aria-hidden="true" data-tone={iconTone(c)} className={mine.contactIcon}>
              <ContactIcon contact={c} />
            </span>
            <div className={mine.contactText}>
              {link ? (
                <a
                  href={link}
                  {...(c.kind !== 'email' && { target: '_blank', rel: 'noopener noreferrer' })}
                  className={`${mine.contactValue} ${styles.valueLink}`}
                >
                  {c.value}
                </a>
              ) : (
                <span className={mine.contactValue}>{c.value}</span>
              )}
              <span className={mine.contactLabel}>
                {c.label ?? typeName(c)}
                {c.shared_with_you && c.visibility !== 'family' && ' · shared with you'}
              </span>
            </div>
          </div>
        )
      })}
      {asks.map((c) => (
        <div key={c.kind} className={mine.contact}>
          <span aria-hidden="true" data-tone={iconTone(stubIcon(c.kind))} className={mine.contactIcon}>
            <ContactIcon contact={stubIcon(c.kind)} />
          </span>
          <div className={mine.contactText}>
            <span className={mine.contactValue}>{kindWords[c.kind]}</span>
            <span className={mine.contactLabel}>Ask, and they decide</span>
          </div>
          <AskButton
            personId={personId}
            firstName={firstName}
            kind={c.kind}
            asked={c.my_request_status === 'requested'}
            size="small"
            returnFocus={returnFocus}
          />
        </div>
      ))}
    </div>
  )
}
