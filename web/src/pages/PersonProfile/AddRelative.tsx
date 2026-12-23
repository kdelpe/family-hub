import { useMutation, useQueryClient } from '@tanstack/react-query'
import * as Dialog from '@radix-ui/react-dialog'
import { m } from 'motion/react'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'

import { Picture } from '../../components/Picture/Picture'
import { ApiError } from '../../api/client'
import { maxPlaceLength, type Person, sexes } from '../../api/persons'
import { type AddedRelative, addRelative, type NewRelative, type ParentKind, type Relation } from '../../api/relatives'
import { type DateDraft, emptyDate, dateOf } from '../../components/DateWithPrecision/dateDraft'
import { DateWithPrecision } from '../../components/DateWithPrecision/DateWithPrecision'
import { type Tree, treeKeys, type TreePerson } from '../../api/tree'
import { errorMessage } from '../../lib/errorMessage'
import type { FamilyLinks } from '../../lib/familyLinks'
import { useMotionPaused, useReducedMotion } from '../../lib/motion'
import { fullName, fullNameAndNickname, initials, maxNameLength, personMatches } from '../../lib/names'
import { gendered } from '../../lib/relation'
import styles from './AddRelative.module.css'

type Step = 'who' | 'name' | 'details' | 'kind' | 'other' | 'married' | 'ended' | 'shared' | 'check'
// The whole record, so a tree refetch that drops them can't turn the pick into a nameless new person.
type Who = { person: TreePerson } | 'new'
type Named = { first_name: string; last_name: string | null; nickname?: string | null; avatar_media_id?: string | null }
export type Names = { first: string; middle: string; last: string; nickname: string }
// Someone new already known, as from an access request: the sheet opens on their names, filled in.
export type Prefill = { names: Names; sex: Person['gender']; born: DateDraft }

const relationWord: Record<Relation, string> = { parent: 'parent', child: 'child', partner: 'partner', sibling: 'brother or sister' }

type Answers = { kind: ParentKind; married: boolean; ended: boolean; siblings: 'full' | 'half' | 'unproven' }

// The relative's link word for the last screen and the toast: "daughter", "former wife", "adoptive father".
function linkWord(relation: Relation, gender: TreePerson['gender'], a: Answers) {
  switch (relation) {
    case 'partner':
      return (a.ended ? 'former ' : '') + (a.married ? gendered(gender, 'husband', 'wife', 'spouse') : 'partner')
    case 'sibling':
      // As relation.ts words it: the neutral word when the recorded parents prove neither full nor half (§3.4).
      return a.siblings === 'half'
        ? gendered(gender, 'half-brother', 'half-sister', 'half-sibling')
        : a.siblings === 'full'
          ? gendered(gender, 'brother', 'sister', 'sibling')
          : 'sibling'
    default: {
      const kind = a.kind === 'adoptive' ? 'adoptive ' : a.kind === 'foster' ? 'foster ' : ''
      return kind + (relation === 'parent' ? gendered(gender, 'father', 'mother', 'parent') : gendered(gender, 'son', 'daughter', 'child'))
    }
  }
}

// A refusal in the server's own words, without its "relationship conflict: " prefix.
function refusal(error: Error) {
  if (error instanceof ApiError && (error.status === 400 || error.status === 409)) {
    const reason = error.message.replace(/^(?:invalid relationship|invalid person|relationship conflict): /, '')
    return `${reason.charAt(0).toUpperCase()}${reason.slice(1)}.`
  }
  return errorMessage(error)
}

const optional = (v: string) => v.trim() || null

// As the server checks it: a birthday whose start, in UTC, is past this time tomorrow is in the future.
const tomorrow = () => new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
const inTheFuture = (date: string) => date > tomorrow().slice(0, date.length)

type Props = {
  tree: Tree
  byId: Map<string, TreePerson>
  links: FamilyLinks
  person: Named & { id: string }
  relation: Relation
  onRelation: (relation: Relation) => void
  onClose: () => void
  onAdded: (added: AddedRelative, isNew: boolean, word: string) => void
  prefill?: Prefill
}

// One question per screen, and an answer moves on by itself (design-notes §4.9).
export function AddRelative({ tree, byId, links, person, relation, onRelation, onClose, onAdded, prefill }: Props) {
  const me = person.first_name
  // Fixed when the sheet opens, so a tree refetch midway can't add or drop a question under the admin.
  const [opened] = useState(() => {
    const parents = [...links.parentsOf(person.id)].filter((id) => byId.has(id))
    const partners = links.partnersOf(person.id).filter((p) => byId.has(p.id))
    return { parents, partners, people: new Map([...parents, ...partners.map((p) => p.id)].map((id) => [id, byId.get(id)!])) }
  })
  const { parents, partners } = opened
  // Their records as the sheet opened, in case a refetch drops one of them.
  const named = (id: string) => opened.people.get(id)!
  // Back from the names still reaches the search, in case they're in the tree under another spelling.
  const [at, setAt] = useState(prefill ? 1 : 0)
  const [query, setQuery] = useState('')
  const [who, setWho] = useState<Who | null>(prefill ? 'new' : null)
  const [names, setNames] = useState<Names>(prefill?.names ?? { first: '', middle: '', last: '', nickname: '' })
  const [sex, setSex] = useState<Person['gender']>(prefill?.sex ?? null)
  const [born, setBorn] = useState(() => prefill?.born ?? emptyDate())
  const [place, setPlace] = useState('')
  const [kind, setKind] = useState<ParentKind>('biological')
  const [other, setOther] = useState<string | null>(null)
  const [married, setMarried] = useState(true)
  const [ended, setEnded] = useState(false)
  const [shared, setShared] = useState<string | null>(null)
  const question = useRef<HTMLHeadingElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const firstBox = useRef<HTMLInputElement>(null)
  const queryClient = useQueryClient()

  const steps: Step[] = [
    'who',
    ...(who === 'new' ? (['name', 'details'] as const) : []),
    ...(relation === 'parent' || relation === 'child' ? (['kind'] as const) : []),
    ...(relation === 'child' && partners.length > 0 ? (['other'] as const) : []),
    ...(relation === 'partner' ? (['married', 'ended'] as const) : []),
    ...(relation === 'sibling' && parents.length > 1 ? (['shared'] as const) : []),
    'check',
  ]
  const step = steps[at]
  const relative = who && who !== 'new' ? who.person : undefined
  const birthDate = dateOf(born)
  const newPerson = {
    first_name: names.first.trim(),
    middle_name: optional(names.middle),
    last_name: optional(names.last),
    nickname: optional(names.nickname),
    gender: sex,
    birth_date: birthDate === 'invalid' ? null : birthDate,
    birth_date_precision: birthDate && birthDate !== 'invalid' ? born.precision : null,
    birth_place: optional(place),
  }
  const theirs: Named = relative ?? newPerson
  // Someone new shows the nickname just typed; someone in the tree reads like the pill beside them.
  const theirName = relative ? fullName(relative) : fullNameAndNickname(newPerson)
  // Someone new reads as son or daughter once their sex is given.
  const gender = relative ? relative.gender : sex
  // A sibling's parents once linked: the ones they already have, plus the ones linked now.
  const theirParents = relative ? links.parentsOf(relative.id) : new Set<string>()
  const via = shared ? [shared] : parents
  const after = new Set([...theirParents, ...via])
  const siblings =
    parents.some((p) => after.has(p)) && parents.some((p) => !after.has(p)) && [...after].some((p) => !parents.includes(p))
      ? 'half'
      : parents.length >= 2 && after.size === parents.length && parents.every((p) => after.has(p))
        ? 'full'
        : 'unproven'
  const word = linkWord(relation, gender, { kind, married, ended, siblings })
  const typed = query.trim().replace(/\s+/g, ' ')
  const matches = useMemo(() => {
    const found = []
    for (const p of typed ? tree.persons : []) {
      if (p.id !== person.id && personMatches(p, typed) && found.push(p) === 5) {
        break
      }
    }
    return found
  }, [tree.persons, person.id, typed])

  const save = useMutation({
    mutationFn: (body: NewRelative) => addRelative(person.id, body),
    onSuccess: (added, body) => {
      void queryClient.invalidateQueries({ queryKey: treeKeys.all })
      onAdded(added, body.person !== undefined, word)
    },
  })

  useEffect(() => {
    if (step === 'who') {
      // With no parents recorded for a sibling, there's no search box to start in.
      const start = search.current ?? question.current
      start?.focus()
    } else if (step === 'name') {
      firstBox.current?.focus()
    } else {
      question.current?.focus()
    }
  }, [step])

  const go = (by: number) => {
    save.reset()
    // The date box comes back blank, forgetting a half-typed day, so the birthday is blank too, Next no longer held.
    if (step === 'details' && by < 0) {
      setBorn((b) => (b.precision === 'day' && b.day === '' ? emptyDate() : b))
    }
    setAt((n) => n + by)
  }
  const answer = (set: () => void) => () => {
    set()
    go(1)
  }

  const already = (id: string) => {
    switch (relation) {
      case 'parent':
        return links.parentsOf(person.id).has(id) || links.fosterParentsOf(person.id).has(id)
      case 'child':
        return links.childrenOf(person.id).includes(id) || links.fosterChildrenOf(person.id).includes(id)
      case 'partner':
        return partners.some((p) => p.id === id)
      case 'sibling':
        return parents.length > 0 && parents.every((p) => links.parentsOf(id).has(p))
    }
  }

  const submit = () => {
    const body: NewRelative = { relation }
    if (relative) {
      body.person_id = relative.id
    } else {
      body.person = newPerson
    }
    if (relation === 'parent' || relation === 'child') {
      body.subtype = kind
    }
    // A child already linked to that parent would make the request a duplicate the server refuses.
    const linked = (parent: string) => !!relative && (links.parentsOf(relative.id).has(parent) || links.fosterParentsOf(relative.id).has(parent))
    if (relation === 'child' && other && !linked(other)) {
      body.other_parent_id = other
    }
    if (relation === 'partner') {
      body.subtype = married ? 'married' : 'partner'
      body.ended = ended
    }
    if (relation === 'sibling' && shared) {
      body.shared_parent_id = shared
    }
    save.mutate(body)
  }

  // It fades away before it closes. Not while saving: the answer, a refusal included, needs the sheet to show on.
  const [leaving, setLeaving] = useState(false)
  const closed = useRef(false)
  const fallback = useRef<ReturnType<typeof setTimeout>>(undefined)
  // Unmounted another way (a relation change mounts a new sheet), the old fallback mustn't close the new one.
  useEffect(() => () => clearTimeout(fallback.current), [])
  const finish = () => {
    if (!closed.current) {
      closed.current = true
      onClose()
    }
  }
  const dismiss = () => {
    if (!save.isPending && !leaving) {
      if (still) {
        finish()
        return
      }
      setLeaving(true)
      // Motion's features load after the page, so the fade may never run; it closes regardless.
      fallback.current = setTimeout(finish, 500)
    }
  }
  const [motionPaused] = useMotionPaused()
  const still = useReducedMotion() || motionPaused
  const firstOf = (id: string) => (opened.people.get(id) ?? byId.get(id))?.first_name ?? ''
  const avatar = (p: Named | undefined) =>
    p && (
      <Picture mediaID={p.avatar_media_id} initials={initials(p)} className={styles.avatar} />
    )
  const choice = (key: string, onPick: () => void, title: string, sub?: string | null, lead?: ReactNode, disabled = false) => (
    <li key={key}>
      <button type="button" className={styles.option} onClick={onPick} disabled={disabled}>
        {lead}
        <span className={styles.optionWords}>
          <span className={styles.optionTitle}>{title}</span>
          {sub && <span className={styles.optionSub}>{sub}</span>}
        </span>
      </button>
    </li>
  )

  let heading: string
  let screen: ReactNode
  if (step === 'who' && relation === 'sibling' && parents.length === 0) {
    heading = `Who are ${me}’s parents?`
    screen = (
      <>
        <p className={styles.problem}>
          Brothers and sisters are linked through the parents they share, and {me} has none recorded yet. Add a parent first.
        </p>
        <ul className={styles.options}>{choice('parent', () => onRelation('parent'), `Add a parent for ${me}`)}</ul>
      </>
    )
  } else if (step === 'who') {
    heading = `Who is ${me}’s ${relationWord[relation]}?`
    screen = (
      <>
        <p className={styles.hint}>Search the tree, or add someone new.</p>
        <input
          ref={search}
          type="search"
          className={styles.search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Type a name"
          aria-label="Name"
          autoComplete="off"
        />
        <ul className={styles.options}>
          {matches.map((p) => {
            const parentNames = [...links.parentsOf(p.id)].map(firstOf).filter(Boolean)
            const taken = already(p.id)
            const sub = taken
              ? `Already ${me}’s ${relationWord[relation]}`
              : parentNames.length > 0
                ? `Child of ${parentNames.join(' and ')}`
                : null
            return choice(p.id, answer(() => setWho({ person: p })), fullNameAndNickname(p), sub, avatar(p), taken)
          })}
          {typed && (
            <li>
              <button type="button" className={`${styles.option} ${styles.newOption}`} onClick={answer(() => setWho('new'))}>
                <span aria-hidden="true" className={styles.plus}>
                  +
                </span>
                <span className={styles.optionWords}>
                  <span className={styles.optionTitle}>Add someone new</span>
                  <span className={styles.optionSub}>Birthday, photo and story can be added on their profile</span>
                </span>
              </button>
            </li>
          )}
        </ul>
      </>
    )
  } else if (step === 'name') {
    heading = 'What’s their name?'
    const box = (key: keyof Names, label: string, isOptional = false) => (
      <label className={styles.field}>
        <span className={styles.label}>
          {label}
          {isOptional && <span className={styles.optional}> (optional)</span>}
        </span>
        <input
          ref={key === 'first' ? firstBox : undefined}
          className={`${styles.search} ${styles.nameBox}`}
          value={names[key]}
          onChange={(e) => setNames((was) => ({ ...was, [key]: e.target.value }))}
          maxLength={maxNameLength}
          autoComplete="off"
          required={key === 'first'}
        />
      </label>
    )
    screen = (
      <form
        className={styles.nameForm}
        onSubmit={(e) => {
          e.preventDefault()
          if (names.first.trim()) {
            go(1)
          }
        }}
      >
        <p className={styles.hint}>Fill in each part of the name.</p>
        <div className={styles.nameFields}>
          {box('first', 'First Name')}
          {box('middle', 'Maiden or Middle Name', true)}
          {box('last', 'Last Name')}
          {box('nickname', 'Nickname', true)}
        </div>
        <button type="submit" className={`${styles.primary} ${styles.next}`} disabled={!names.first.trim()}>
          Next
        </button>
      </form>
    )
  } else if (step === 'details') {
    heading = `What else do you know about ${names.first.trim()}?`
    const future = birthDate !== null && birthDate !== 'invalid' && inTheFuture(birthDate)
    const placeLong = [...place.trim()].length > maxPlaceLength
    const dateBad = birthDate === 'invalid' || future
    screen = (
      <form
        className={styles.nameForm}
        onSubmit={(e) => {
          e.preventDefault()
          if (!dateBad) {
            go(1)
          }
        }}
      >
        <p className={styles.hint}>All optional: leave out what you don’t know.</p>
        <div role="group" aria-label="Sex" className={styles.field}>
          <span aria-hidden="true" className={styles.label}>
            Sex
          </span>
          <div className={styles.sexes}>
            {sexes.map((o) => (
              <button
                key={o.id}
                type="button"
                aria-pressed={sex === o.id}
                onClick={() => setSex((was) => (was === o.id ? null : o.id))}
                className={styles.sex}
              >
                {sex === o.id && <span aria-hidden="true">✓ </span>}
                {o.label}
              </button>
            ))}
          </div>
        </div>
        <DateWithPrecision
          id="add-born"
          legend="Birthday"
          draft={born}
          onChange={setBorn}
          problem={future ? 'Pick a date that isn’t in the future.' : null}
        />
        <label className={styles.field}>
          <span className={styles.label}>Birthplace</span>
          <input
            className={`${styles.search} ${styles.nameBox}`}
            value={place}
            onChange={(e) => setPlace(e.target.value)}
            autoComplete="off"
            aria-invalid={placeLong || undefined}
            aria-describedby={placeLong ? 'add-place-problem' : undefined}
          />
        </label>
        {placeLong && (
          <p id="add-place-problem" role="alert" className={styles.problem}>
            Keep the birthplace to {maxPlaceLength} characters.
          </p>
        )}
        <button type="submit" className={`${styles.primary} ${styles.next}`} disabled={dateBad || placeLong}>
          Next
        </button>
      </form>
    )
  } else if (step === 'kind') {
    heading = `How is ${theirs.first_name} ${me}’s ${relation}?`
    const fostered = 'Shown on the tree, not counted as family'
    const options: [ParentKind, string, string | null][] =
      relation === 'parent'
        ? [
            ['biological', `Birth ${gendered(gender, 'father', 'mother', 'parent')}`, null],
            ['adoptive', `Adopted ${me}`, null],
            ['foster', `Fostered ${me}`, fostered],
          ]
        : [
            ['biological', `Born to ${me}`, null],
            ['adoptive', `Adopted by ${me}`, null],
            ['foster', `Fostered by ${me}`, fostered],
          ]
    screen = <ul className={styles.options}>{options.map(([k, title, sub]) => choice(k, answer(() => setKind(k)), title, sub))}</ul>
  } else if (step === 'other') {
    heading = `Who is ${theirs.first_name}’s other parent?`
    screen = (
      <ul className={styles.options}>
        {partners.map((p) => {
          const word = linkWord('partner', named(p.id).gender, { kind, married: p.married, ended: p.ended, siblings })
          return choice(p.id, answer(() => setOther(p.id)), fullNameAndNickname(named(p.id)), `${me}’s ${word}`, avatar(named(p.id)))
        })}
        {choice('none', answer(() => setOther(null)), 'Someone else, or not known yet', 'You can add them later')}
      </ul>
    )
  } else if (step === 'married') {
    heading = `Are ${theirs.first_name} and ${me} married?`
    screen = (
      <ul className={styles.options}>
        {choice('yes', answer(() => setMarried(true)), 'Yes, married')}
        {choice('no', answer(() => setMarried(false)), 'No, partners')}
      </ul>
    )
  } else if (step === 'ended') {
    heading = 'Are they still together?'
    screen = (
      <ul className={styles.options}>
        {choice('together', answer(() => setEnded(false)), 'Yes, still together')}
        {choice('ended', answer(() => setEnded(true)), 'No, it ended', 'Divorced, separated or widowed')}
      </ul>
    )
  } else if (step === 'shared') {
    heading = `Which parents do ${theirs.first_name} and ${me} share?`
    const sibling = gendered(gender, 'brother', 'sister', 'sibling')
    // "Both" only for two: the server links a full sibling through every parent, and a third would be one too many.
    screen = (
      <ul className={styles.options}>
        {parents.length === 2 &&
          choice('all', answer(() => setShared(null)), `Both: ${parents.map(firstOf).join(' and ')}`, `Full ${sibling}`)}
        {parents.map((p) =>
          theirParents.has(p)
            ? choice(p, () => {}, `Only ${fullNameAndNickname(named(p))}`, `Already ${theirs.first_name}’s parent`, avatar(named(p)), true)
            : choice(p, answer(() => setShared(p)), `Only ${fullNameAndNickname(named(p))}`, null, avatar(named(p))),
        )}
      </ul>
    )
  } else {
    heading = `Add ${theirName}?`
    const linking = relation === 'sibling' ? via.filter((p) => !theirParents.has(p)) : []
    const also =
      relation === 'child' && other
        ? `${firstOf(other)} is the other parent.`
        : linking.length > 0
          ? `They’ll be linked as a child of ${linking.map(firstOf).join(' and ')}.`
          : ''
    screen = (
      <>
        <div className={styles.preview}>
          <div className={styles.pair}>
            <span className={styles.mini}>
              {avatar(person)}
              {fullName(person)}
            </span>
            <span className={styles.link}>{word}</span>
            <span className={`${styles.mini} ${styles.miniNew}`}>
              {avatar(theirs)}
              {theirName}
            </span>
          </div>
          <p className={styles.sentence}>
            {theirName} will be {me}’s {word}. {also}
          </p>
        </div>
        {save.error && (
          <p role="alert" className={styles.problem}>
            {refusal(save.error)}
          </p>
        )}
        <button type="button" className={styles.primary} onClick={submit} disabled={save.isPending}>
          {save.isPending ? 'Adding…' : `Add ${theirs.first_name}`}
        </button>
      </>
    )
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && dismiss()}>
      <Dialog.Portal>
        <Dialog.Overlay asChild>
          {/* Like the sheet, it fades in with CSS, so the page behind is dimmed even if Motion never loads. */}
          <m.div className={still ? styles.scrim : `${styles.scrim} ${styles.fadeIn}`} initial={false} animate={{ opacity: leaving ? 0 : 1 }} />
        </Dialog.Overlay>
        <Dialog.Content
          asChild
          aria-describedby={undefined}
          // Radix's portal mounts after the step effect ran, so the first screen's focus is set here.
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            const start = step === 'who' ? (search.current ?? question.current) : step === 'name' ? firstBox.current : question.current
            start?.focus()
          }}
          // The profile puts focus back on the Add card itself.
          onCloseAutoFocus={(e) => e.preventDefault()}
          // Escape in a filled search box clears it, as the browser's own clear would; otherwise it closes.
          onEscapeKeyDown={(e) => {
            if (e.target === search.current && query) {
              e.preventDefault()
              setQuery('')
            } else if (step !== 'who' && who === 'new' && Object.values(names).some((v) => v.trim())) {
              // Someone new's typed details aren't lost to a stray Escape, on any step after; Cancel still closes.
              e.preventDefault()
            }
          }}
        >
          <m.div
            // The pop is CSS, so the dialog is on screen even if Motion's features never load.
            className={still ? styles.sheet : `${styles.sheet} ${styles.rise}`}
            // Fading away, its controls can't start anything, like a save no one would see the answer to.
            inert={leaving}
            aria-labelledby="add-relative-question"
            initial={false}
            animate={leaving ? { opacity: 0, scale: 0.96 } : { opacity: 1, scale: 1 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            onAnimationComplete={() => leaving && finish()}
          >
            <div className={styles.bar}>
              <button type="button" className={styles.nav} onClick={() => go(-1)} hidden={at === 0} disabled={save.isPending}>
                ← Back
              </button>
              <span className={styles.dots} role="img" aria-label={`Step ${at + 1} of ${steps.length}`}>
                {steps.map((s, i) => (
                  <span key={s} className={i <= at ? `${styles.dot} ${styles.dotOn}` : styles.dot} />
                ))}
              </span>
              <button type="button" className={`${styles.nav} ${styles.cancel}`} onClick={dismiss}>
                Cancel
              </button>
            </div>
            <div key={step} className={styles.screen}>
              <Dialog.Title asChild>
                <h2 id="add-relative-question" ref={question} tabIndex={-1} className={styles.question}>
                  {heading}
                </h2>
              </Dialog.Title>
              {screen}
            </div>
          </m.div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
