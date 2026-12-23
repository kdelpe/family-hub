import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'

import { type AccessRequestItem, adminKeys, invite, type InviteInput, type Member } from '../../api/admin'
import { ApiError } from '../../api/client'
import { type Tree, type TreePerson, treeQuery } from '../../api/tree'
import { errorMessage } from '../../lib/errorMessage'
import { foldName, fullName, fullNameAndNickname, initials, personMatches } from '../../lib/names'
import { placeInTree } from '../../lib/placeInTree'
import { useSignedIn } from '../../lib/useSignedIn'
import { LinkButton, memberStatus } from './Everyone'
import styles from './ManageAccess.module.css'

type Role = 'member' | 'admin'
export type Sender = { personId: string; name: string; first: string; initials: string; hint: string }

const roles: { id: Role; label: string; hint: string }[] = [
  { id: 'member', label: 'Member', hint: 'Sees the family, edits their own profile' },
  { id: 'admin', label: 'Admin', hint: 'Can also edit the tree and invite people' },
]

const maxMatches = 6

// The tree's names are first and last only, so a middle name would match nobody.
export const requestName = (r: AccessRequestItem) => (r.first_name && r.last_name ? `${r.first_name} ${r.last_name}` : r.full_name)

// Living people with that name and no login yet: the ones an invite could be for.
export function sameNameInTree(tree: Tree, members: Member[], name: string): TreePerson[] {
  const withLogin = new Set(members.flatMap((m) => (m.person ? [m.person.id] : [])))
  return tree.persons.filter((p) => !p.is_deceased && !withLogin.has(p.id) && foldName(fullName(p)) === foldName(name))
}

// A request being approved; n changes on every click, so approving the same one again fills the form again.
export type Approval = { request: AccessRequestItem; personId?: string; n: number }

export function InviteForm({
  members,
  approval,
  now = new Date(),
}: {
  members: UseQueryResult<Member[]>
  approval: Approval | null
  now?: Date
}) {
  const { user, person } = useSignedIn()
  // The members list names you too, for when your own person couldn't be read.
  const me = person ?? members.data?.find((m) => m.id === user?.id)?.person ?? undefined
  const queryClient = useQueryClient()
  const tree = useQuery(treeQuery)
  const [query, setQuery] = useState('')
  const [personId, setPersonId] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('member')
  // null until picked: the default is you, when you're in the tree.
  const [pickedFrom, setPickedFrom] = useState<string | null>(null)
  const [missingPerson, setMissingPerson] = useState(false)
  const [choosingSender, setChoosingSender] = useState(false)
  const senderToggle = useRef<HTMLButtonElement>(null)
  const signature = useRef<HTMLParagraphElement>(null)
  const [previewing, setPreviewing] = useState(false)
  const [request, setRequest] = useState<AccessRequestItem | null>(null)
  const [seenApproval, setSeenApproval] = useState(approval)
  const [pickId, setPickId] = useState<string | null>(null)
  const [pickName, setPickName] = useState<string | null>(null)
  // Each approval starts a new form; a send from an earlier one doesn't clear it or show its outcome here.
  const [generation, setGeneration] = useState(0)
  const generationNow = useRef(generation)
  useEffect(() => {
    generationNow.current = generation
  }, [generation])

  const withLogin = new Set(members.data?.flatMap((m) => (m.person ? [m.person.id] : [])))
  if (approval !== seenApproval) {
    setSeenApproval(approval)
    if (approval) {
      const r = approval.request
      setGeneration((g) => g + 1)
      setRequest(r)
      const name = requestName(r)
      setQuery(name)
      setPersonId(null)
      setPickId(approval.personId ?? null)
      setPickName(approval.personId ? null : name)
      setEmail(r.email)
      setRole('member')
      setPickedFrom(r.suggested_by?.person_id ?? null)
      setMissingPerson(false)
      setChoosingSender(false)
      setPreviewing(false)
    }
  }
  // A person handed over by id is picked only once the tree has them (someone just added may not be read yet),
  // and only when an invite could be for them.
  const handed = pickId !== null && tree.data?.persons.find((p) => p.id === pickId)
  if (handed && members.data) {
    setPickId(null)
    if (!handed.is_deceased && !withLogin.has(handed.id)) {
      setPersonId(handed.id)
    }
  }
  // Picked once the tree and logins are known: when exactly one living person without a login has that name.
  if (pickName !== null && tree.data && members.data) {
    setPickName(null)
    const same = sameNameInTree(tree.data, members.data, pickName)
    if (same.length === 1) {
      setPersonId(same[0]!.id)
    }
  }
  // The request is approved only while the email is still theirs, so an unrelated invite can't approve it.
  const approving = request && email.trim().toLowerCase() === request.email.toLowerCase() ? request : null

  const senders = sendersFor(me, members.data, approving)
  // A pick that is no longer a sender (disabled meanwhile) falls back to you, so what's pressed is what's sent.
  const from = senders.find((s) => s.personId === pickedFrom) ?? senders.find((s) => s.personId === me?.id) ?? null
  const invitee = tree.data?.persons.find((p) => p.id === personId) ?? null

  const send = useMutation({
    // The names ride along, so the note after sending says who it was for and from as they were when sent.
    mutationFn: ({ input }: { input: InviteInput; inviteeFirst: string; fromName: string | null; generation: number }) =>
      invite(input),
    onSuccess: (_, sent) => {
      void queryClient.invalidateQueries({ queryKey: adminKeys.members })
      void queryClient.invalidateQueries({ queryKey: adminKeys.requests })
      if (sent.generation !== generationNow.current) {
        return
      }
      setQuery('')
      setPersonId(null)
      setPickId(null)
      setEmail('')
      setRole('member')
      setPickedFrom(null)
      setRequest(null)
      setChoosingSender(false)
      setPreviewing(false)
    },
  })
  const current = send.variables?.generation === generation
  const sent = send.isSuccess && current ? send.variables : undefined
  const sendError = current ? send.error : null

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (send.isPending) {
      return
    }
    if (!personId) {
      setMissingPerson(true)
      return
    }
    send.mutate({
      input: {
        email,
        role,
        person_id: personId,
        ...(from ? { from_person_id: from.personId } : {}),
        ...(approving ? { access_request_id: approving.id } : {}),
      },
      inviteeFirst: invitee?.first_name ?? '',
      fromName: from?.name ?? null,
      generation,
    })
  }

  // Waits for the members too, so someone who already has a login is never offered.
  const matches =
    tree.data && members.data && query.trim() !== '' && !invitee
      ? tree.data.persons
          .filter((p) => !p.is_deceased && personMatches(p, query))
          .sort((a, b) => fullName(a).localeCompare(fullName(b)))
          .slice(0, maxMatches)
      : []

  return (
    <section aria-label="Invite someone" className={styles.invite}>
      <form className={styles.inviteForm} onSubmit={onSubmit}>
        <h2 className={styles.inviteTitle}>Send an invitation</h2>
        {sent && <SentNote sent={sent} />}

        <div className={styles.letter}>
          <span aria-hidden="true" className={styles.stamp}>
            Lakay
          </span>
          <div className={styles.step}>
            <label htmlFor="ma-find" className={styles.letterLabel}>
              To<span className="visually-hidden"> (find them in the tree)</span>
            </label>
            <input
              id="ma-find"
              type="search"
              placeholder="Find them in the tree"
              autoComplete="off"
              value={invitee ? fullName(invitee) : query}
              onChange={(event) => {
                setQuery(event.target.value)
                setPersonId(null)
                // A choice made here outranks any pick still waiting for the tree.
                setPickId(null)
                setPickName(null)
                if (!send.isPending) {
                  send.reset()
                }
              }}
              className={styles.letterInput}
            />
            {(tree.error ?? members.error) && <p role="alert">{errorMessage((tree.error ?? members.error)!)}</p>}
            {invitee && tree.data && (
              <div className={`${styles.personCard} ${styles.personCardOn}`}>
                <Avatar person={invitee} />
                <span className={styles.personWords}>
                  <span className={styles.strong}>{fullNameAndNickname(invitee)}</span>
                  <span className={styles.small}>{placeInTree(tree.data, invitee.id)}</span>
                </span>
                <span className={styles.selected}>Selected</span>
              </div>
            )}
            {matches.length > 0 && (
              <ul aria-label="People in the tree" className={styles.matches}>
                {matches.map((p) => {
                  const taken = withLogin.has(p.id)
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        className={styles.personCard}
                        aria-disabled={taken}
                        onClick={() => {
                          if (taken) {
                            return
                          }
                          setPersonId(p.id)
                          setPickId(null)
                          setMissingPerson(false)
                        }}
                      >
                        <Avatar person={p} />
                        <span className={styles.personWords}>
                          <span className={styles.strong}>{fullNameAndNickname(p)}</span>
                          <span className={styles.small}>
                            {taken ? 'Already has a login' : placeInTree(tree.data!, p.id)}
                          </span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
            {tree.data && members.data && query.trim() !== '' && !invitee && matches.length === 0 && (
              <span className={styles.small}>Nobody in the tree by that name.</span>
            )}
            {missingPerson && !invitee && (
              <span role="alert" className={styles.error}>
                Pick who you’re inviting first.
              </span>
            )}
            <Link to="/tree" className={styles.addFirst}>
              Not in the tree yet? Add them first
            </Link>
          </div>

          <div className={styles.step}>
            <label htmlFor="ma-email" className={styles.letterLabel}>
              At<span className="visually-hidden"> (their email)</span>
            </label>
            <input
              id="ma-email"
              type="email"
              placeholder="name@example.com"
              required
              autoComplete="off"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value)
                if (send.isError) {
                  send.reset()
                }
              }}
              className={styles.letterInput}
            />
          </div>

          {senders.length === 0 ? (
            <span className={styles.small}>Link your login to yourself in the tree to send it in your name.</span>
          ) : (
            <p ref={signature} tabIndex={-1} className={styles.signature}>
              {from ? `With love, ${from.name}` : 'Not signed yet'}
              {(senders.length > 1 || !from) && (
                <>
                  {' · '}
                  <button
                    ref={senderToggle}
                    type="button"
                    className={styles.textButton}
                    aria-expanded={choosingSender}
                    aria-controls="ma-senders"
                    onClick={() => setChoosingSender((open) => !open)}
                  >
                    {from ? 'sign as someone else' : 'pick who it’s from'}
                  </button>
                </>
              )}
            </p>
          )}
          {senders.length > 0 && (
            <div id="ma-senders" role="group" aria-label="Invitation from" className={styles.senders} hidden={!choosingSender}>
              <span className={styles.small}>People are more likely to join when they see a name they know.</span>
              {senders.map((s) => (
                <button
                  key={s.personId}
                  type="button"
                  aria-pressed={s.personId === from?.personId}
                  className={
                    s.personId === from?.personId ? `${styles.choice} ${styles.sender} ${styles.choiceOn}` : `${styles.choice} ${styles.sender}`
                  }
                  onClick={() => {
                    setPickedFrom(s.personId)
                    setChoosingSender(false)
                    // The chosen button is about to be hidden; picking the only sender removes the toggle too.
                    setTimeout(() => (senderToggle.current ?? signature.current)?.focus())
                  }}
                >
                  <span className={styles.senderAvatar}>{s.initials}</span>
                  <span className={styles.personWords}>
                    <span className={styles.strong}>{s.name}</span>
                    <span className={styles.hint}>{s.hint}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className={styles.inviteFoot}>
          <span className={styles.roleLine}>
            <span>
              As {role === 'admin' ? 'an' : 'a'} <strong>{roles.find((r) => r.id === role)?.label}</strong>
              {' · '}
              <button
                type="button"
                className={styles.textButton}
                onClick={() => setRole(role === 'member' ? 'admin' : 'member')}
              >
                {role === 'member' ? 'make them an admin' : 'make them a member'}
              </button>
              {' · '}
              <button
                type="button"
                className={styles.textButton}
                aria-expanded={previewing}
                aria-controls="ma-preview"
                onClick={() => setPreviewing((open) => !open)}
              >
                preview the email
              </button>
            </span>
            <span className={styles.hint}>{roles.find((r) => r.id === role)?.hint}</span>
          </span>
          <button type="submit" className={`pill ${styles.send}`} aria-disabled={send.isPending}>
            Send invitation
          </button>
        </div>
        {sendError && (
          <p role="alert" className={styles.error}>
            {inviteErrorMessage(sendError, invitee)}
          </p>
        )}
        <Preview
          hidden={!previewing}
          inviteeFirst={invitee?.first_name ?? null}
          from={from}
          approver={from && from.personId !== me?.id ? me : null}
        />
      </form>

      <UnusedInvites members={members} now={now} />
    </section>
  )
}

function SentNote({ sent }: { sent: { inviteeFirst: string; fromName: string | null } }) {
  return (
    <div role="status" className={styles.sentNote}>
      <strong>
        Invitation sent to {sent.inviteeFirst}
        {sent.fromName ? `, from ${sent.fromName}` : ''}
      </strong>
      <span className={styles.sentHint}>It works for 7 days. You can resend it from Invitations not yet used.</span>
    </div>
  )
}

function Preview({
  hidden,
  inviteeFirst,
  from,
  approver,
}: {
  hidden: boolean
  inviteeFirst: string | null
  from: Sender | null
  approver: { first_name: string; last_name: string | null } | null | undefined
}) {
  return (
    <aside id="ma-preview" aria-label="Invitation preview" className={styles.preview} hidden={hidden}>
      <h2 className={styles.previewTitle}>What they’ll get</h2>
      <div className={styles.mail}>
        <div className={styles.mailHead}>
          <span>
            <strong>From:</strong> Pluviose Family Hub
          </span>
          <span>
            <strong>Subject:</strong> {from ? `${from.first} invited you to the family hub` : 'You’re invited to the family hub'}
          </span>
        </div>
        <div className={styles.mailBody}>
          <span className={styles.mailGreeting}>Bonjou{inviteeFirst ? ` ${inviteeFirst}` : ''},</span>
          <span>
            {from ? `${from.name} invited you to` : 'You’re invited to'} the Pluviose Family Hub — a private place
            for our family’s tree, photos and stories.
          </span>
          {approver && <span className={styles.small}>Approved by {fullName(approver)}, admin.</span>}
          <span className={styles.mailButton}>Set up my account</span>
          <span className={styles.small}>
            Set a password to get started. The link works for 7 days. Administrators can see all information you enter.
          </span>
        </div>
      </div>
    </aside>
  )
}

function UnusedInvites({ members, now }: { members: UseQueryResult<Member[]>; now: Date }) {
  const invited = members.data?.filter((m) => m.status === 'invited') ?? []
  return (
    <aside aria-labelledby="ma-unused" className={styles.unused}>
      <h2 id="ma-unused" className={styles.unusedTitle}>
        Invitations not yet used
      </h2>
      {members.error && <p role="alert">{errorMessage(members.error)}</p>}
      {members.isPending && <p className={styles.small}>Loading…</p>}
      {members.data && invited.length === 0 && <p className={styles.small}>None right now.</p>}
      {invited.length > 0 && (
        <ul className={styles.unusedList}>
          {invited.map((m) => (
            <li key={m.id} className={styles.unusedRow}>
              <span aria-hidden="true" className={styles.unusedAvatar}>
                {m.person ? initials(m.person) : '?'}
              </span>
              <span className={styles.personWords}>
                <span className={styles.strong}>{m.person ? fullName(m.person) : m.email}</span>
                <span className={styles.small}>{memberStatus(m, now)}</span>
              </span>
              <LinkButton member={m} label="Resend" />
            </li>
          ))}
        </ul>
      )}
    </aside>
  )
}

function Avatar({ person }: { person: { first_name: string; last_name: string | null } }) {
  return <span className={styles.avatar}>{initials(person)}</span>
}

// Whoever suggested the person being approved, then you, then the other admins: each linked to someone, signed
// up and not disabled, as the server requires of a sender.
export function sendersFor(
  me: { id: string; first_name: string; last_name: string | null } | undefined,
  members: Member[] | undefined,
  approving: AccessRequestItem | null,
): Sender[] {
  const senders: Sender[] = []
  const add = (p: { id: string; first_name: string; last_name: string | null }, hint: string) => {
    if (!senders.some((s) => s.personId === p.id)) {
      senders.push({ personId: p.id, name: fullName(p), first: p.first_name, initials: initials(p), hint })
    }
  }
  const suggester = members?.find(
    (m) => m.status === 'active' && m.person && m.person.id === approving?.suggested_by?.person_id,
  )?.person
  if (suggester && approving && suggester.id !== me?.id) {
    add(suggester, `Suggested ${approving.first_name ?? approving.full_name.split(' ')[0]}`)
  }
  if (me) {
    add(me, 'You')
  }
  for (const m of members ?? []) {
    if (m.role === 'admin' && m.status === 'active' && m.person) {
      add(m.person, 'Admin')
    }
  }
  return senders
}

export function inviteErrorMessage(error: Error, invitee: TreePerson | null): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'email_taken':
        return 'That email already has a login.'
      case 'person_taken':
        return `${invitee?.first_name ?? 'They'} already has a login.`
      case 'mail_failed':
        return 'The email couldn’t be sent, so nothing was saved. Try again.'
      case 'conflict':
        return 'Another admin already handled this request. Reload the page.'
      case 'validation_error':
        // Besides a bad email, the person or the sender may have changed since the page loaded.
        return 'Check the email address. If it looks right, reload the page: who you picked may have changed.'
    }
  }
  return errorMessage(error)
}
