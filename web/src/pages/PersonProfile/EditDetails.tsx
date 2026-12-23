import * as Dialog from '@radix-ui/react-dialog'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

import { onSessionEnded, sameSession, sessionGeneration } from '../../api/auth'
import type { DatePrecision } from '../../api/events'
import { maxBioLength, maxPlaceLength, type Person, type PersonChanges, personKeys, sexes, updatePerson } from '../../api/persons'
import { type DateDraft, dateDraft, dateHint, dateOf, precisions } from '../../components/DateWithPrecision/dateDraft'
import dialog from '../../components/PhotoDialog/PhotoDialog.module.css'
import { months } from '../../lib/dates'
import { refusedMessage } from '../../lib/errorMessage'
import { maidenOrMiddle } from '../../lib/names'
import { refreshPersonViews } from '../../lib/personViews'
import mine from '../MyProfile/MyProfile.module.css'
import styles from './EditDetails.module.css'

type Tab = 'name' | 'born' | 'life'

const tabs: { id: Tab; label: string }[] = [
  { id: 'name', label: 'Name' },
  { id: 'born', label: 'Birthday' },
  { id: 'life', label: 'Life' },
]

// Everything the tree keeps about someone, for admins, whether or not they have a login (design-notes §4.9). The photo
// is changed on the profile itself.
export function EditDetails({ person: shown, mine: own = false, onClose }: { person: Person; mine?: boolean; onClose: () => void }) {
  const queryClient = useQueryClient()
  // What the form opened with: a refetch meanwhile mustn't turn untouched fields into changes that undo someone else's.
  const [person] = useState(shown)
  const [first, setFirst] = useState(person.first_name)
  // One box for either (owner's call, 2026-12-19): a maiden name on its own shows here and moves to the middle name.
  const shownMiddle = maidenOrMiddle(person) ?? ''
  const [middle, setMiddle] = useState(shownMiddle)
  const [last, setLast] = useState(person.last_name ?? '')
  const [nickname, setNickname] = useState(person.nickname ?? '')
  const [bio, setBio] = useState(person.bio ?? '')
  const [born, setBorn] = useState(() => dateDraft(person.birth_date, person.birth_date_precision))
  const [place, setPlace] = useState(person.birth_place ?? '')
  const [sex, setSex] = useState(person.gender)
  const [deceased, setDeceased] = useState(person.is_deceased)
  const [died, setDied] = useState(() => dateDraft(person.death_date, person.death_date_precision))
  const [noFirst, setNoFirst] = useState(false)

  // Only when the box is changed: a save of other fields mustn't write back a name someone else fixed meanwhile.
  const movesMaiden = person.middle_name === null && shownMiddle !== '' && middle.trim() !== shownMiddle
  const birthDate = dateOf(born)
  const deathDate = deceased ? dateOf(died) : null
  const after: Omit<Person, 'id' | 'avatar_media_id'> = {
    first_name: first.trim(),
    middle_name: middle.trim() !== shownMiddle ? middle.trim() || null : person.middle_name,
    last_name: last.trim() || null,
    nickname: nickname.trim() || null,
    bio: bio.trim() || null,
    maiden_name: movesMaiden ? null : person.maiden_name,
    birth_date: birthDate === 'invalid' ? null : birthDate,
    birth_date_precision: birthDate && birthDate !== 'invalid' ? born.precision : null,
    birth_place: place.trim() || null,
    gender: sex,
    is_deceased: deceased,
    death_date: deathDate === 'invalid' ? null : deathDate,
    death_date_precision: deathDate && deathDate !== 'invalid' ? died.precision : null,
  }
  // Counted as the server counts it: characters, not UTF-16 units.
  const placeLong = [...place.trim()].length > maxPlaceLength
  const diedTooEarly = after.birth_date !== null && after.death_date !== null && endsBefore(after.death_date, after.birth_date)
  const changes = Object.fromEntries(
    Object.entries(after).filter(([key, value]) => value !== person[key as keyof Person]),
  ) as PersonChanges
  // A date and its precision go together: the server pairs one sent alone with what it has now, maybe newer.
  // Living or passed away goes with the date of death too: someone living can't keep one saved meanwhile.
  for (const [date, precision] of [['birth_date', 'birth_date_precision'], ['death_date', 'death_date_precision']] as const) {
    if (date in changes || precision in changes || (date === 'death_date' && 'is_deceased' in changes)) {
      Object.assign(changes, { [date]: after[date], [precision]: after[precision] })
    }
  }

  const closed = useRef(false)
  // Gone (Back to another profile): a late save mustn't close the next person's dialog.
  useEffect(() => {
    // Dev's StrictMode unmounts and remounts once on open.
    closed.current = false
    return () => {
      closed.current = true
    }
  }, [])
  const finish = () => {
    if (!closed.current) {
      closed.current = true
      onClose()
    }
  }
  // Not while saving, so a refusal has a dialog to show on.
  const dismiss = () => {
    if (!save.isPending) {
      finish()
    }
  }
  const save = useMutation({
    mutationFn: () => updatePerson(person.id, changes),
    onMutate: sessionGeneration,
    onSuccess: (updated, _, since) => {
      // Saved either way; only the cache waits for a session that is still the same.
      if (sameSession(since)) {
        queryClient.setQueryData<Person>(personKeys.one(person.id), updated)
        refreshPersonViews(queryClient)
      }
      finish()
    },
    onError: onSessionEnded(queryClient),
  })

  // Short pages you jump between (owner, 2026-12-20): an edit usually changes one thing, so Save works from any of them.
  const [tab, setTab] = useState<Tab>('name')
  // Opens the page holding a field that needs fixing, then moves there (its hint is linked to it, so it's read out).
  const fix = (on: Tab, id: string) => {
    flushSync(() => setTab(on))
    document.getElementById(id)?.focus()
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (save.isPending) {
      return
    }
    if (after.first_name === '') {
      setNoFirst(true)
      fix('name', 'ed-first')
      return
    }
    if (birthDate === 'invalid') {
      fix('born', fieldToFix('ed-born', born))
      return
    }
    if (placeLong) {
      fix('born', 'ed-place')
      return
    }
    if (deathDate === 'invalid' || diedTooEarly) {
      fix('life', fieldToFix('ed-died', died))
      return
    }
    if (Object.keys(changes).length === 0) {
      dismiss()
      return
    }
    save.mutate()
  }

  const text = (id: string, label: string, value: string, onChange: (v: string) => void, optional = false, problem?: string) => (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
        {optional && <span className={styles.optional}> (optional)</span>}
      </label>
      <input
        id={id}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${id}-error` : undefined}
        className={styles.input}
      />
      {problem && (
        <span id={`${id}-error`} role="alert" className={styles.error}>
          {problem}
        </span>
      )}
    </div>
  )

  return (
    <Dialog.Root open onOpenChange={(open) => !open && dismiss()}>
      <Dialog.Portal>
        <Dialog.Overlay className={dialog.scrim} />
        <Dialog.Content
          aria-describedby={undefined}
          // The profile puts focus back on Edit info itself.
          onCloseAutoFocus={(e) => e.preventDefault()}
          className={`${dialog.dialog} ${mine.formDialog}`}
        >
          <Dialog.Title className={dialog.title}>{own ? 'Your details' : `${person.first_name}’s details`}</Dialog.Title>
          <div role="tablist" aria-label={own ? 'Your details' : `${person.first_name}’s details`} className={styles.tabs}>
            {tabs.map(({ id, label }, i) => (
              <button
                key={id}
                id={`ed-tab-${id}`}
                type="button"
                role="tab"
                aria-selected={tab === id}
                aria-controls={`ed-panel-${id}`}
                tabIndex={tab === id ? 0 : -1}
                onClick={() => setTab(id)}
                onKeyDown={(e) => {
                  const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
                  if (step) {
                    e.preventDefault()
                    const next = tabs[(i + step + tabs.length) % tabs.length]!.id
                    flushSync(() => setTab(next))
                    document.getElementById(`ed-tab-${next}`)?.focus()
                  }
                }}
                className={styles.tab}
              >
                {label}
              </button>
            ))}
          </div>
          <form noValidate onSubmit={submit} className={styles.form}>
            {/* Held still while saving: the dialog closes on success, so anything typed meanwhile would be lost. */}
            <fieldset disabled={save.isPending} className={styles.fields}>
            <Part id="name" shown={tab}>
              <div className={styles.grid}>
                <div className={styles.field}>
                  <label htmlFor="ed-first" className={styles.label}>
                    First Name
                  </label>
                  <input
                    id="ed-first"
                    type="text"
                    value={first}
                    onChange={(e) => {
                      setFirst(e.target.value)
                      setNoFirst(false)
                    }}
                    aria-invalid={noFirst}
                    aria-describedby={noFirst ? 'ed-first-error' : undefined}
                    className={styles.input}
                  />
                  {noFirst && (
                    <span id="ed-first-error" role="alert" className={styles.error}>
                      Write their first name.
                    </span>
                  )}
                </div>
                {text('ed-middle', 'Maiden or Middle Name', middle, setMiddle, true)}
                {text('ed-last', 'Last Name', last, setLast)}
                {text('ed-nickname', 'Nickname', nickname, setNickname, true)}
              </div>
              <div className={styles.field}>
                <label htmlFor="ed-headline" className={styles.label}>
                  Headline<span className={styles.optional}> (optional)</span>
                </label>
                <textarea
                  id="ed-headline"
                  rows={2}
                  maxLength={maxBioLength}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className={`${styles.input} ${styles.textarea}`}
                />
              </div>
            </Part>

            <Part id="born" shown={tab}>
              <DateRow id="ed-born" label="Birthday" draft={born} onChange={setBorn} />
              {text('ed-place', 'Birthplace', place, setPlace, true, placeLong ? `Keep the birthplace to ${maxPlaceLength} characters.` : undefined)}
              <Choices
                label="Sex"
                centered
                options={sexes}
                chosen={sex}
                onChoose={(id) => setSex(id)}
              />
            </Part>

            <Part id="life" shown={tab}>
              <Choices
                label="Living or Passed Away"
                hideLabel
                large
                options={[
                  { id: 'living', label: 'Living' },
                  { id: 'passed', label: 'Passed away' },
                ]}
                chosen={deceased ? 'passed' : 'living'}
                onChoose={(id) => setDeceased(id === 'passed')}
              />
              {deceased && <DateRow
                  id="ed-died"
                  label="Date of Death"
                  optional
                  draft={died}
                  onChange={setDied}
                  problem={diedTooEarly ? 'The date of death can’t be before the birthday.' : null}
                />}
            </Part>

            </fieldset>

            {save.error && (
              <p role="alert" className={mine.formError}>
                {refusedMessage(save.error)}
              </p>
            )}
            <div className={mine.actions}>
              <button type="submit" aria-disabled={save.isPending || undefined} className={`pill ${mine.save}`}>
                {save.isPending ? 'Saving…' : 'Save'}
              </button>
              <button type="button" onClick={dismiss} aria-disabled={save.isPending || undefined} className={`pill ${mine.cancel}`}>
                Cancel
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

// Every page stays mounted, only hidden, so what's typed on one is kept while another shows.
function Part({ id, shown, children }: { id: Tab; shown: Tab; children: ReactNode }) {
  return (
    <section role="tabpanel" id={`ed-panel-${id}`} aria-labelledby={`ed-tab-${id}`} hidden={id !== shown} className={styles.part}>
      {children}
    </section>
  )
}

function Choices<T extends string>({
  label,
  hideLabel = false,
  large = false,
  centered = large,
  options,
  chosen,
  onChoose,
}: {
  label: string
  hideLabel?: boolean
  // The Life page's one question: bigger and centred, so the page isn't cramped (owner, 2026-12-20).
  large?: boolean
  centered?: boolean
  options: { id: T; label: string }[]
  chosen: T | null
  onChoose: (id: T) => void
}) {
  return (
    <div role="group" aria-label={label} className={styles.field}>
      {!hideLabel && (
        <span aria-hidden="true" className={styles.label}>
          {label}
        </span>
      )}
      <div className={`${styles.choices} ${large ? styles.choicesLarge : ''} ${centered ? styles.choicesCentered : ''}`}>
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={chosen === o.id}
            onClick={() => onChoose(o.id)}
            className={styles.choice}
          >
            {chosen === o.id && <span aria-hidden="true">✓ </span>}
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

// Dates as the API sends them ("1948-02-02", "1948-02", "1948") compare as text, to the shorter one's length.
function endsBefore(later: string, earlier: string): boolean {
  const n = Math.min(later.length, earlier.length)
  return later.slice(0, n) < earlier.slice(0, n)
}

const monthMissing = (draft: DateDraft) => draft.precision === 'month' && draft.month === ''

// The control to fix: the month when it's missing, else the date or year.
const fieldToFix = (id: string, draft: DateDraft) => (monthMissing(draft) && dateOf(draft) === 'invalid' ? `${id}-month` : id)

function DateRow({
  id,
  label,
  optional = false,
  draft,
  onChange,
  problem = null,
}: {
  id: string
  label: string
  optional?: boolean
  draft: DateDraft
  onChange: (d: DateDraft) => void
  problem?: string | null
}) {
  const hint = `${id}-hint`
  const message = dateOf(draft) === 'invalid' ? dateHint(draft) : problem
  const monthBad = message !== null && monthMissing(draft)
  const invalid = message !== null && !monthBad
  const described = message ? hint : undefined
  return (
    <div className={styles.grid}>
      <div className={styles.field}>
        <label htmlFor={id} className={styles.label}>
          {label}
          {optional && <span className={styles.optional}> (optional)</span>}
        </label>
        {draft.precision === 'day' ? (
          <input
            id={id}
            type="date"
            value={draft.day}
            onChange={(e) => onChange({ ...draft, day: e.target.value, dayUnfinished: e.target.validity.badInput })}
            // A half-typed date fires no change event, only input.
            onInput={(e) => onChange({ ...draft, day: e.currentTarget.value, dayUnfinished: e.currentTarget.validity.badInput })}
            aria-invalid={invalid}
            aria-describedby={described}
            className={styles.input}
          />
        ) : (
          <div className={styles.dateParts}>
            {draft.precision === 'month' && (
              <select
                id={`${id}-month`}
                aria-label={`${label}: month`}
                aria-invalid={monthBad}
                aria-describedby={monthBad ? hint : undefined}
                value={draft.month}
                onChange={(e) => onChange({ ...draft, month: e.target.value })}
                className={styles.input}
              >
                <option value="">Month</option>
                {months.map((name, i) => (
                  <option key={name} value={String(i + 1).padStart(2, '0')}>
                    {name}
                  </option>
                ))}
              </select>
            )}
            <input
              id={id}
              type="text"
              inputMode="numeric"
              placeholder={draft.precision === 'circa' ? 'e.g. 1965' : 'Year'}
              maxLength={4}
              value={draft.year}
              onChange={(e) => onChange({ ...draft, year: e.target.value.replace(/\D/g, '') })}
              aria-invalid={invalid}
              aria-describedby={described}
              className={styles.input}
            />
          </div>
        )}
        {message && (
          <span id={hint} className={styles.error}>
            {message}
          </span>
        )}
      </div>
      <div className={styles.field}>
        <label htmlFor={`${id}-sure`} className={styles.label}>
          How Sure
        </label>
        <select
          id={`${id}-sure`}
          value={draft.precision}
          // Changing how sure keeps the year already written; an exact day waits for the day.
          onChange={(e) => {
            const precision = e.target.value as DatePrecision
            // An exact day still being picked holds the year and month from before; a cleared one holds nothing.
            const keep = (from: string, kept: string) => (draft.day ? from : draft.dayUnfinished ? kept : '')
            const year = draft.precision === 'day' ? keep(draft.day.slice(0, 4), draft.year) : draft.year
            const month = draft.precision === 'day' ? keep(draft.day.slice(5, 7), draft.month) : draft.month
            onChange({ precision, day: '', dayUnfinished: precision === 'day' && year !== '', month: precision === 'day' || precision === 'month' ? month : '', year })
          }}
          className={styles.input}
        >
          {precisions.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}

// Edit info and the dialog it opens, handing focus back to it afterwards: on anyone's profile for an admin, and on an
// admin's own My profile, where it covers everything the tree keeps, not just names and birthday (2026-12-20).
export function EditInfoButton({ person, mine: own = false }: { person: Person; mine?: boolean }) {
  const [editing, setEditing] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  // After the dialog's cleanup has lifted inert from the page, or the focus call would be ignored.
  const closed = useRef(false)
  useEffect(() => {
    if (!editing && closed.current) {
      closed.current = false
      button.current?.focus()
    }
  }, [editing])
  return (
    <>
      <button ref={button} type="button" onClick={() => setEditing(true)} className={`pill ${mine.editInfo}`}>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24">
          <path d="M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4" />
        </svg>
        Edit info
      </button>
      {editing && (
        <EditDetails
          person={person}
          mine={own}
          onClose={() => {
            closed.current = true
            setEditing(false)
          }}
        />
      )}
    </>
  )
}
