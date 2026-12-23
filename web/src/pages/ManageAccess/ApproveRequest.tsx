import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'

import { type AccessRequestItem, adminKeys, invite, type Member } from '../../api/admin'
import type { Person } from '../../api/persons'
import type { Relation } from '../../api/relatives'
import { type Tree, type TreePerson, treeQuery } from '../../api/tree'
import { dateDraft } from '../../components/DateWithPrecision/dateDraft'
import { errorMessage } from '../../lib/errorMessage'
import { type FamilyLinks, familyLinks } from '../../lib/familyLinks'
import { foldName, fullName, personMatches } from '../../lib/names'
import { placeInTree } from '../../lib/placeInTree'
import { useSignedIn } from '../../lib/useSignedIn'
import { AddRelative, type Prefill } from '../PersonProfile/AddRelative'
import { inviteErrorMessage, requestName, sameNameInTree, sendersFor } from './InviteForm'
import styles from './ManageAccess.module.css'

type Mode = { at: 'idle' } | { at: 'placing' } | { at: 'confirm'; personId: string; line: string }

// How the request's pick-list relationship goes into the tree: one link to the person they named, or, for a
// relative further out, a child of someone near them (design D, 2026-12-23).
type Placement = { relation: Relation; sex?: Person['gender'] } | { via: 'children' | 'siblings' | 'auntsAndUncles' }

const placements: Record<string, Placement> = {
  daughter: { relation: 'child', sex: 'female' },
  son: { relation: 'child', sex: 'male' },
  sister: { relation: 'sibling', sex: 'female' },
  brother: { relation: 'sibling', sex: 'male' },
  'mother or father': { relation: 'parent' },
  'wife, husband or partner': { relation: 'partner' },
  grandchild: { via: 'children' },
  'niece or nephew': { via: 'siblings' },
  cousin: { via: 'auntsAndUncles' },
}

const nearWords = { children: 'children', siblings: 'brothers or sisters', auntsAndUncles: 'aunts or uncles' }

const relationChoices: { relation: Relation; word: string }[] = [
  { relation: 'child', word: 'child' },
  { relation: 'sibling', word: 'brother or sister' },
  { relation: 'parent', word: 'parent' },
  { relation: 'partner', word: 'partner' },
]

// Older requests have only the full name, which may hold a middle name the tree doesn't.
function namesToMatch(request: AccessRequestItem): string[] {
  const words = request.full_name.trim().split(/\s+/)
  return [...new Set([requestName(request), ...(request.first_name || words.length < 3 ? [] : [`${words[0]} ${words.at(-1)}`])])]
}

// invitable: who an invite could be for. named: anyone at all has the name, a login or a death included, so
// someone already in the tree is never offered as new. onlyOne: nobody else shares it, so there's no one to mix up.
function whoInTree(tree: Tree, members: Member[], request: AccessRequestItem) {
  const names = namesToMatch(request)
  const invitable = [...new Map(names.flatMap((n) => sameNameInTree(tree, members, n)).map((p) => [p.id, p])).values()]
  const folded = new Set(names.map(foldName))
  const namesakes = tree.persons.filter((p) => folded.has(foldName(fullName(p)))).length
  return { invitable, named: namesakes > 0, onlyOne: namesakes === 1 && invitable.length === 1 }
}

function siblingsOf(links: FamilyLinks, id: string): string[] {
  const parents = [...links.parentsOf(id)]
  return [...new Set(parents.flatMap((p) => links.childrenOf(p)))].filter((s) => s !== id)
}

// Who a further-out relative would be the child of: the named person's children, brothers and sisters, or
// parents' brothers and sisters.
function parentsFor(links: FamilyLinks, anchor: string, via: 'children' | 'siblings' | 'auntsAndUncles'): string[] {
  switch (via) {
    case 'children':
      return links.childrenOf(anchor)
    case 'siblings':
      return siblingsOf(links, anchor)
    case 'auntsAndUncles':
      return [...new Set([...links.parentsOf(anchor)].flatMap((p) => siblingsOf(links, p)))]
  }
}

function prefillOf(request: AccessRequestItem, sex: Person['gender'] | undefined): Prefill {
  const words = request.full_name.trim().split(/\s+/)
  return {
    names: {
      first: request.first_name ?? words[0] ?? '',
      // The sheet has one box for either; only requests from before the split fields are guessed at.
      middle: request.first_name ? (request.middle_name ?? request.maiden_name ?? '') : words.slice(1, -1).join(' '),
      last: request.first_name ? (request.last_name ?? '') : words.length > 1 ? words.at(-1)! : '',
      nickname: request.nickname ?? '',
    },
    sex: sex ?? null,
    born: dateDraft(request.birth_date, request.birth_date ? 'day' : null),
  }
}

// A pending request's buttons: one person in the tree by that name is invited from the card after a confirm;
// nobody is added to the tree first; several open the letter to pick from.
export function ApproveRequest({
  request,
  members,
  busy,
  onLetter,
  onSent,
  when,
  children,
}: {
  request: AccessRequestItem
  members: UseQueryResult<Member[]>
  busy: boolean
  when: ReactNode
  onLetter: (personId?: string) => void
  onSent: (first: string) => void
  children: ReactNode
}) {
  const { user, person } = useSignedIn()
  const me = person ?? members.data?.find((m) => m.id === user?.id)?.person ?? undefined
  const tree = useQuery(treeQuery)
  const [mode, setMode] = useState<Mode>({ at: 'idle' })
  // Built only for the card being approved, as the tree can be thousands of people.
  const placing = mode.at === 'placing'
  const links = useMemo(() => (placing && tree.data ? familyLinks(tree.data) : undefined), [placing, tree.data])
  const open = mode.at !== 'idle'
  const byId = useMemo(() => new Map(open ? tree.data?.persons.map((p) => [p.id, p]) : []), [open, tree.data])
  // Kept apart from the confirm, so after Cancel or a trip to the letter they're not offered as new again.
  const [added, setAdded] = useState<{ personId: string; line: string } | null>(null)
  const [adding, setAdding] = useState<{ anchor: TreePerson; relation: Relation; sex?: Person['gender'] } | null>(null)
  const approveButton = useRef<HTMLButtonElement>(null)
  const sendButton = useRef<HTMLButtonElement>(null)
  const panelTitle = useRef<HTMLHeadingElement>(null)
  const queryClient = useQueryClient()

  const first = request.first_name ?? request.full_name.trim().split(/\s+/)[0] ?? ''
  const found = useMemo(() => tree.data && members.data && whoInTree(tree.data, members.data, request), [tree.data, members.data, request])
  // As the letter signs it: the member who suggested them, otherwise you; nobody else unasked.
  const signer = request.suggested_by?.person_id ?? me?.id
  const senders = sendersFor(me, members.data, request)
  const sender = senders.find((s) => s.personId === signer) ?? senders.find((s) => s.personId === me?.id) ?? null

  const send = useMutation({
    mutationFn: (personId: string) =>
      invite({
        email: request.email,
        role: 'member',
        person_id: personId,
        ...(sender ? { from_person_id: sender.personId } : {}),
        access_request_id: request.id,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminKeys.members })
      void queryClient.invalidateQueries({ queryKey: adminKeys.requests })
      onSent(first)
    },
  })

  const focusNext = useRef<'send' | 'panel' | 'approve' | null>(null)
  useEffect(() => {
    const at = focusNext.current
    focusNext.current = null
    if (at) {
      // After the add sheet's cleanup has lifted inert from the page, or the focus call would be ignored.
      setTimeout(() => (at === 'send' ? sendButton : at === 'panel' ? panelTitle : approveButton).current?.focus())
    }
  }, [mode, adding])
  const moveTo = (next: Mode, focus: 'send' | 'panel' | 'approve') => {
    focusNext.current = focus
    send.reset()
    setMode(next)
  }

  const approve = () => {
    if (added) {
      moveTo({ at: 'confirm', ...added }, 'send')
    } else if (found?.onlyOne) {
      const id = found.invitable[0]!.id
      moveTo({ at: 'confirm', personId: id, line: placeInTree(tree.data!, id) }, 'send')
    } else if (found?.named === false) {
      moveTo({ at: 'placing' }, 'panel')
    } else {
      onLetter()
    }
  }

  if (mode.at === 'confirm') {
    const fromWho = sender ? (sender.personId === me?.id ? 'you' : sender.first) : null
    return (
      <>
      <div role="group" aria-labelledby={`ac-${request.id}`} className={styles.confirm}>
        <strong id={`ac-${request.id}`} className={styles.confirmTitle}>
          Send {first}’s invite{fromWho ? ` from ${fromWho}` : ''}?
        </strong>
        <span className={styles.small}>
          To {request.email} · as a Member · {mode.line}
        </span>
        {send.error && (
          <span role="alert" className={styles.rowError}>
            {inviteErrorMessage(send.error, byId.get(mode.personId) ?? null)}
          </span>
        )}
        <div className={styles.requestActions}>
          <button
            ref={sendButton}
            type="button"
            className={`pill ${styles.approve}`}
            aria-disabled={send.isPending || send.isSuccess}
            onClick={() => !send.isPending && !send.isSuccess && send.mutate(mode.personId)}
          >
            Send invitation
          </button>
          <button
            type="button"
            className={`pill ${styles.notNow}`}
            disabled={send.isPending}
            onClick={() => {
              // The letter's card takes focus, so none goes back to this one.
              setMode({ at: 'idle' })
              onLetter(mode.personId)
            }}
          >
            Change something first
          </button>
          <button
            type="button"
            className={styles.textButton}
            disabled={send.isPending}
            onClick={() => moveTo({ at: 'idle' }, 'approve')}
          >
            Cancel
          </button>
        </div>
      </div>
      <div className={styles.requestActions}>{when}</div>
      </>
    )
  }

  if (mode.at === 'placing' && tree.data && links) {
    return (
      <>
        <Placing
          request={request}
          first={first}
          tree={tree.data}
          byId={byId}
          links={links}
          titleRef={panelTitle}
          onPick={(anchor, relation, sex) => setAdding({ anchor, relation, sex })}
          onCancel={() => moveTo({ at: 'idle' }, 'approve')}
        />
        <div className={styles.requestActions}>{when}</div>
        {adding && (
          <AddRelative
            key={`${adding.anchor.id}-${adding.relation}`}
            tree={tree.data}
            byId={byId}
            links={links}
            person={adding.anchor}
            relation={adding.relation}
            // The sheet's "Add a parent for …" would add the requester as that parent, so it goes back to the card.
            onRelation={() => {
              focusNext.current = 'panel'
              setAdding(null)
            }}
            prefill={prefillOf(request, adding.sex)}
            onClose={() => {
              focusNext.current = 'panel'
              setAdding(null)
            }}
            onAdded={(relative, isNew, word) => {
              setAdding(null)
              // Linked to someone already in the tree: they may have a login or be the wrong person, so the letter checks.
              if (!isNew) {
                setMode({ at: 'idle' })
                onLetter(relative.person.id)
                return
              }
              const known = { personId: relative.person.id, line: `added as ${adding.anchor.first_name}’s ${word}` }
              setAdded(known)
              moveTo({ at: 'confirm', ...known }, 'send')
            }}
          />
        )}
      </>
    )
  }

  const notInTree = !added && found?.named === false
  return (
    <>
      {notInTree && (
        <span className={styles.notInTree}>
          <span aria-hidden="true">+</span> Not in the tree yet. Approving adds them first.
        </span>
      )}
      {tree.error && !tree.data && (
        <span role="alert" className={styles.rowError}>
          {errorMessage(tree.error)}
        </span>
      )}
      <div className={styles.requestActions}>
        <button
          ref={approveButton}
          type="button"
          className={`pill ${styles.approve}`}
          aria-disabled={busy}
          onClick={() => !busy && approve()}
        >
          {notInTree ? 'Add to tree & invite' : 'Approve & invite'}
        </button>
        {children}
        {when}
      </div>
    </>
  )
}

// Where someone not yet in the tree goes: beside a person they named, or as the child of someone near them.
function Placing({
  request,
  first,
  tree,
  byId,
  links,
  titleRef,
  onPick,
  onCancel,
}: {
  request: AccessRequestItem
  first: string
  tree: Tree
  byId: Map<string, TreePerson>
  links: FamilyLinks
  titleRef: React.RefObject<HTMLHeadingElement | null>
  onPick: (anchor: TreePerson, relation: Relation, sex?: Person['gender']) => void
  onCancel: () => void
}) {
  const named = [
    ...new Map(
      request.related_names.flatMap((n) => {
        const p = n.match && byId.get(n.match.person_id)
        return p ? [[p.id, p] as const] : []
      }),
    ).values(),
  ]
  const [anchorId, setAnchorId] = useState<string | null>(named[0]?.id ?? null)
  const [query, setQuery] = useState('')
  // Someone found by search is who they go beside, whatever the request said.
  const [searched, setSearched] = useState(false)
  const anchor = anchorId ? byId.get(anchorId) : undefined
  const placement = request.relationship ? placements[request.relationship] : undefined
  const further = !searched && placement && 'via' in placement ? placement.via : null
  const viaIds = anchor && further ? parentsFor(links, anchor.id, further) : []
  const via = viaIds.flatMap((id) => byId.get(id) ?? [])
  const typed = query.trim()
  const matches = typed ? tree.persons.filter((p) => personMatches(p, typed)).slice(0, 5) : []
  const said = request.relationship && (request.related_names.find((n) => n.match?.person_id === anchorId) ?? request.related_names[0])

  const direct = relationChoices
    .map((c) => ({ ...c, fromRequest: !!placement && 'relation' in placement && placement.relation === c.relation }))
    .sort((a, b) => Number(b.fromRequest) - Number(a.fromRequest))

  return (
    <div role="group" aria-labelledby={`ap-${request.id}`} className={styles.confirm}>
      <h3 id={`ap-${request.id}`} ref={titleRef} tabIndex={-1} className={styles.confirmTitle}>
        Add {first} to the tree
      </h3>
      {said && (
        <p className={styles.said}>
          They said: <q>I’m the {request.relationship} of {said.name}</q>
        </p>
      )}

      {named.length > 1 && (
        <div role="group" aria-label="Related to" className={styles.placeChoices}>
          {named.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={p.id === anchorId}
              className={p.id === anchorId ? `${styles.placeChip} ${styles.placeChipOn}` : styles.placeChip}
              onClick={() => {
                setAnchorId(p.id)
                setSearched(false)
              }}
            >
              {fullName(p)}
            </button>
          ))}
        </div>
      )}

      {anchor ? (
        via.length > 0 ? (
          <>
            <span className={styles.strong}>Whose child is {first}?</span>
            <ul className={styles.placeList}>
              {via.map((p) => (
                <li key={p.id}>
                  <button type="button" className={styles.placeOption} onClick={() => onPick(p, 'child')}>
                    <span className={styles.strong}>{fullName(p)}</span>
                    <span className={styles.small}>{placeInTree(tree, p.id)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            {further && (
              <span className={styles.small}>
                {anchor.first_name} has no {nearWords[further]} in the tree yet. Find {first}’s parent below, or pick how
                they’re related to {anchor.first_name}.
              </span>
            )}
            <span className={styles.strong}>
              {first} is {anchor.first_name}’s…
            </span>
            <ul className={styles.placeList}>
              {direct.map((c) => {
                // Brothers and sisters are linked through the parents they share.
                const noParents = c.relation === 'sibling' && links.parentsOf(anchor.id).size === 0
                return (
                  <li key={c.relation}>
                    <button
                      type="button"
                      disabled={noParents}
                      className={c.fromRequest ? `${styles.placeOption} ${styles.placeOptionOn}` : styles.placeOption}
                      onClick={() => onPick(anchor, c.relation, c.fromRequest && 'relation' in placement! ? placement.sex : undefined)}
                    >
                      <span className={styles.strong}>{c.word}</span>
                      {noParents ? (
                        <span className={styles.small}>Add a parent for {anchor.first_name} first</span>
                      ) : (
                        c.fromRequest && <span className={styles.found}>From the request</span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </>
        )
      ) : (
        <span className={styles.small}>Nobody they named is in the tree. Who are they related to?</span>
      )}

      <label className={styles.placeSearch}>
        <span className={styles.small}>{anchor ? 'Or someone else in the tree' : 'Find them in the tree'}</span>
        <input
          type="search"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      {matches.length > 0 && (
        <ul aria-label="People in the tree" className={styles.placeList}>
          {matches.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className={styles.placeOption}
                onClick={() => {
                  setAnchorId(p.id)
                  setSearched(true)
                  setQuery('')
                  // The button pressed goes with the list; carry on from the panel's question.
                  setTimeout(() => titleRef.current?.focus())
                }}
              >
                <span className={styles.strong}>{fullName(p)}</span>
                <span className={styles.small}>{placeInTree(tree, p.id)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <button type="button" className={`${styles.textButton} ${styles.placeCancel}`} onClick={onCancel}>
        Cancel
      </button>
    </div>
  )
}
