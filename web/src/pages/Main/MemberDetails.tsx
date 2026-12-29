import { useQuery } from '@tanstack/react-query'
import { useMemo, useRef } from 'react'
import { Link } from 'react-router'
import { getPerson, personKeys } from '../../api/persons'
import { publishedStoriesQuery } from '../../api/stories'
import type { Tree, TreePerson } from '../../api/tree'
import { Picture } from '../../components/Picture/Picture'
import { Hibiscus } from '../../components/PortMargot/Hibiscus'
import { bornOn } from '../../lib/dates'
import type { FamilyLinks } from '../../lib/familyLinks'
import type { FocusView } from '../../lib/familyView'
import { completeName, fullName, initials } from '../../lib/names'
import { relationsTo } from '../../lib/relation'
import { useSignedIn } from '../../lib/useSignedIn'
import { OwnDetailsButton } from '../MyProfile/MyProfile'
import { AddRelativeButton, SuggestRelativeLink } from '../PersonProfile/AddRelativeButton'
import { EditInfoButton } from '../PersonProfile/EditDetails'
import styles from './MemberDetails.module.css'

type Props = {
  open: boolean
  person: TreePerson
  people: Map<string, TreePerson>
  view: FocusView
  tree: Tree
  family: FamilyLinks
  relation: string | undefined
  onSelect: (id: string) => void
  onClose: () => void
  expanded: boolean
  onExpand: (expanded: boolean) => void
}

export function MemberDetails({ open, person, people, view, tree, family, relation, onSelect, onClose, expanded, onExpand }: Props) {
  const { user } = useSignedIn()
  const mine = user?.person_id === person.id
  const admin = user?.role === 'admin'
  const profile = useQuery({
    queryKey: personKeys.one(person.id),
    queryFn: ({ signal }) => getPerson(person.id, { signal }),
    enabled: open,
  })
  const stories = useQuery({ ...publishedStoriesQuery, enabled: open })
  const tagged = stories.data?.filter((story) => story.people.some((p) => p.id === person.id))
  const details = profile.data
  const nickname = details ? details.nickname : person.nickname
  const birth = details && bornOn(details.birth_date, details.birth_date_precision)
  const death = details?.is_deceased && bornOn(details.death_date, details.death_date_precision)
  const relatives = new Set([
    ...view.parents, ...view.partners, ...view.formerPartners,
    ...view.siblings.map((s) => s.id), ...view.children.flatMap((group) => group.ids),
  ])
  const labels = useMemo(() => relationsTo(tree, person.id, family), [tree, person.id, family])
  const start = useRef<number | null>(null)
  const swiped = useRef(false)

  return (
    <aside className={styles.sheet} aria-label="Member details">
      <button type="button" className={styles.handle} aria-label={expanded ? 'Collapse details' : 'Expand details'}
        aria-expanded={expanded}
        onPointerDown={(event) => {
          start.current = event.clientY
          swiped.current = false
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerCancel={() => { start.current = null }}
        onPointerUp={(event) => {
          if (start.current === null) return
          const distance = event.clientY - start.current
          start.current = null
          if (Math.abs(distance) < 32) return
          swiped.current = true
          if (distance > 0 && !expanded) onClose()
          else onExpand(distance < 0)
        }}
        onClick={(event) => {
          if (!event.detail || !swiped.current) onExpand(!expanded)
        }}
      />
      <button type="button" className={styles.close} aria-label="Close member details" onClick={onClose}>×</button>
      <div className={styles.scroll}>
        <div className={styles.intro}>
          <div className={styles.print}>
            <Picture mediaID={person.avatar_media_id} initials={initials(person)} className={styles.photo} />
          </div>
          <div>
            <h2>{details ? completeName(details) : fullName(person)}</h2>
            {nickname && <span className={styles.nickname}>“{nickname}”</span>}
            {relation && <em>{mine ? 'You' : `Your ${relation.toLowerCase()}`}</em>}
            {(birth || details?.birth_place) && <p>Born {[birth, details?.birth_place].filter(Boolean).join(' · ')}</p>}
            {death && <p>Died {death}</p>}
          </div>
          <Hibiscus className={styles.flower} />
        </div>
        <Link className={styles.profile} to={mine ? '/profile' : `/people/${person.id}`}>View full profile</Link>
        {profile.isLoading && <p role="status">Loading profile…</p>}
        {profile.isError && <p role="alert">Couldn’t load profile details. <button onClick={() => void profile.refetch()}>Retry</button></p>}
        {relatives.size > 0 && <section>
          <h3>Immediate family</h3>
          {[...relatives].map((id) => {
            const p = people.get(id)
            return p && (
              <button type="button" key={id} className={styles.entry} onClick={() => onSelect(id)}
                aria-label={`Show ${fullName(p)}${p.nickname ? ` “${p.nickname}”` : ''}, ${labels.get(id) ?? 'relative'}`}>
                <Picture className={styles.small} mediaID={p.avatar_media_id} initials={initials(p)} />
                <strong>
                  {p.first_name}
                  {p.nickname && <span className={styles.nickname}> “{p.nickname}”</span>}
                </strong>
                <i>{labels.get(id)}</i>
              </button>
            )
          })}
        </section>}
        {!!tagged?.length && <section>
          <h3>Stories with {person.first_name}</h3>
          {tagged.map(({ id, title, teller }) => (
            <Link key={id} className={styles.entry} to={`/stories/${id}`}>
              {teller?.avatar_media_id && <Picture className={styles.thumbnail} mediaID={teller.avatar_media_id} initials={initials(teller)} />}
              <strong>{title}</strong>
            </Link>
          ))}
        </section>}
        {stories.isError && <p>Couldn’t load stories. <button onClick={() => void stories.refetch()}>Retry</button></p>}
        <div className={styles.actions}>
          {details && (admin ? <EditInfoButton person={details} mine={mine} /> : mine && <OwnDetailsButton person={details} />)}
          {admin ? details && <AddRelativeButton person={details} /> : user?.person_id && <SuggestRelativeLink personId={person.id} />}
        </div>
      </div>
    </aside>
  )
}
