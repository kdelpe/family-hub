import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'

import type { Person } from '../../api/persons'
import { type AddedRelative, type Relation, undoRelative } from '../../api/relatives'
import { treeKeys, treeQuery } from '../../api/tree'
import { errorMessage } from '../../lib/errorMessage'
import { familyLinks } from '../../lib/familyLinks'
import { AddRelative } from './AddRelative'
import styles from './AddRelativeButton.module.css'

type Added = { added: AddedRelative; isNew: boolean; text: string }

const relationChoices: { relation: Relation; label: string }[] = [
  { relation: 'parent', label: 'A parent' },
  { relation: 'partner', label: 'A partner' },
  { relation: 'child', label: 'A child' },
  { relation: 'sibling', label: 'A brother or sister' },
]

// Admins only (owner, 2026-12-20): one button where the profile's family list and its Add cards used to be, on
// anyone's profile and an admin's own My profile. It asks who first, then opens the add sheet; Undo follows each add.
export function AddRelativeButton({ person }: { person: Person }) {
  const tree = useQuery(treeQuery)
  const links = useMemo(() => tree.data && familyLinks(tree.data), [tree.data])
  const byId = useMemo(() => new Map(tree.data?.persons.map((t) => [t.id, t])), [tree.data])
  const [choosing, setChoosing] = useState(false)
  const [adding, setAdding] = useState<Relation | null>(null)
  const [added, setAdded] = useState<Added | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const opened = useRef(false)
  // After the sheet's cleanup has lifted inert from the page, or the focus call would be ignored.
  useEffect(() => {
    if (!adding && opened.current) {
      button.current?.focus()
    }
  }, [adding])
  const queryClient = useQueryClient()
  const undo = useMutation({
    mutationFn: ({ added, isNew }: Added) => undoRelative(added, isNew),
    // Every person read too: a page on screen may show the one just taken off.
    onSettled: () => Promise.all([treeKeys.all, ['persons']].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
    // Only that add's toast: another add may have come in while this Undo ran.
    onSuccess: (_, undone) => setAdded((current) => (current === undone ? null : current)),
  })

  // Only with no tree at all: a failed refresh after an add mustn't take away the open sheet or the Undo.
  if (tree.error && !tree.data) {
    return <p role="alert">{errorMessage(tree.error)}</p>
  }
  if (!tree.data || !links) {
    return null
  }
  const close = () => setAdding(null)
  return (
    <div className={styles.addRelative}>
      <button
        ref={button}
        type="button"
        aria-expanded={choosing}
        onClick={() => setChoosing((open) => !open)}
        className={`pill ${styles.addButton}`}
      >
        <span aria-hidden="true">+</span> Add a relative
      </button>
      {choosing && (
        <ul aria-label={`Add to ${person.first_name}’s family`} className={styles.choices}>
          {relationChoices.map(({ relation, label }) => (
            <li key={relation}>
              <button
                type="button"
                onClick={() => {
                  opened.current = true
                  setChoosing(false)
                  setAdding(relation)
                }}
                className={styles.choice}
              >
                {label}
              </button>
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <AddRelative
          key={adding}
          tree={tree.data}
          byId={byId}
          links={links}
          person={person}
          relation={adding}
          onRelation={setAdding}
          onClose={close}
          onAdded={(relative, isNew, word) => {
            close()
            undo.reset()
            setAdded({ added: relative, isNew, text: `${relative.person.first_name} added as ${person.first_name}’s ${word}.` })
          }}
        />
      )}
      {added && (
        <div role="status" className={styles.toast}>
          <span>{undo.error ? errorMessage(undo.error) : added.text}</span>
          <span className={styles.toastActions}>
            <button type="button" onClick={() => undo.mutate(added)} disabled={undo.isPending}>
              {undo.isPending ? 'Undoing…' : 'Undo'}
            </button>
            <button type="button" onClick={() => setAdded(null)}>
              Done
            </button>
          </span>
        </div>
      )}
    </div>
  )
}

// Members' side of the same spot (owner, 2026-12-20): they suggest a relative for an admin to review, "of" this
// person when it's opened from someone's profile.
export function SuggestRelativeLink({ personId }: { personId?: string }) {
  return (
    <Link to={personId ? `/suggest?of=${encodeURIComponent(personId)}` : '/suggest'} className={`pill ${styles.addButton}`}>
      <span aria-hidden="true">+</span> Suggest a relative
    </Link>
  )
}
