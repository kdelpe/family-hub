import * as Dialog from '@radix-ui/react-dialog'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { m, useDragControls } from 'motion/react'
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react'

import { onSessionEnded, sameSession, sessionGeneration } from '../../api/auth'
import type { DatePrecision } from '../../api/events'
import { type Person, type PersonChanges, personKeys, updatePerson } from '../../api/persons'
import { type DateDraft, dateDraft, dateHint, dateOf, precisions } from '../../components/DateWithPrecision/dateDraft'
import { PhotoPicker } from '../../components/PhotoPicker/PhotoPicker'
import { months } from '../../lib/dates'
import { refusedMessage } from '../../lib/errorMessage'
import { useMotionPaused, useReducedMotion } from '../../lib/motion'
import { maidenOrMiddle } from '../../lib/names'
import { refreshPersonViews } from '../../lib/personViews'
import sheet from './AddRelative.module.css'
import styles from './EditDetails.module.css'

const sexes: { id: NonNullable<Person['gender']>; label: string }[] = [
  { id: 'female', label: 'Female' },
  { id: 'male', label: 'Male' },
  { id: 'other', label: 'Other' },
  { id: 'unknown', label: 'Not known' },
]

// Everything the tree keeps about someone, for admins, whether or not they have a login (design-notes §4.9).
export function EditDetails({ person: shown, onClose }: { person: Person; onClose: () => void }) {
  const queryClient = useQueryClient()
  // What the form opened with: a refetch meanwhile mustn't turn untouched fields into changes that undo someone else's.
  const [person] = useState(shown)
  const [first, setFirst] = useState(person.first_name)
  // One box for either (owner's call, 2026-12-19): a maiden name on its own shows here and moves to the middle name.
  const shownMiddle = maidenOrMiddle(person) ?? ''
  const [middle, setMiddle] = useState(shownMiddle)
  const [last, setLast] = useState(person.last_name ?? '')
  const [nickname, setNickname] = useState(person.nickname ?? '')
  const [born, setBorn] = useState(() => dateDraft(person.birth_date, person.birth_date_precision))
  const [place, setPlace] = useState(person.birth_place ?? '')
  const [sex, setSex] = useState(person.gender)
  const [deceased, setDeceased] = useState(person.is_deceased)
  const [died, setDied] = useState(() => dateDraft(person.death_date, person.death_date_precision))
  const [bio, setBio] = useState(person.bio ?? '')
  const [noFirst, setNoFirst] = useState(false)

  // Left as it was, a maiden name that the new last name now repeats stays a maiden name, so it isn't said twice.
  const movesMaiden =
    person.middle_name === null &&
    shownMiddle !== '' &&
    (middle.trim() !== shownMiddle || maidenOrMiddle({ ...person, last_name: last.trim() || null }) !== null)
  const birthDate = dateOf(born)
  const deathDate = deceased ? dateOf(died) : null
  const after: Omit<Person, 'id' | 'avatar_media_id'> = {
    first_name: first.trim(),
    middle_name: movesMaiden || middle.trim() !== shownMiddle ? middle.trim() || null : person.middle_name,
    last_name: last.trim() || null,
    nickname: nickname.trim() || null,
    maiden_name: movesMaiden ? null : person.maiden_name,
    birth_date: birthDate === 'invalid' ? null : birthDate,
    birth_date_precision: birthDate && birthDate !== 'invalid' ? born.precision : null,
    birth_place: place.trim() || null,
    gender: sex,
    is_deceased: deceased,
    death_date: deathDate === 'invalid' ? null : deathDate,
    death_date_precision: deathDate && deathDate !== 'invalid' ? died.precision : null,
    bio: bio.trim() || null,
  }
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

  // Like Add a relative, it slides away before it closes; not while saving, so a refusal has a sheet to show on.
  const [leaving, setLeaving] = useState(false)
  const closed = useRef(false)
  const fallback = useRef<ReturnType<typeof setTimeout>>(undefined)
  // Gone (Back to another profile): a late save mustn't close the next person's sheet.
  useEffect(() => {
    // Dev's StrictMode unmounts and remounts once on open.
    closed.current = false
    return () => {
      closed.current = true
      clearTimeout(fallback.current)
    }
  }, [])
  const finish = () => {
    if (!closed.current) {
      closed.current = true
      onClose()
    }
  }
  const dismiss = (saved = false) => {
    if ((saved || !save.isPending) && !leaving) {
      setLeaving(true)
      // Motion's features load after the page, so the slide may never run; it closes regardless.
      fallback.current = setTimeout(finish, 500)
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
      dismiss(true)
    },
    onError: onSessionEnded(queryClient),
  })

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (save.isPending) {
      return
    }
    if (after.first_name === '') {
      setNoFirst(true)
      document.getElementById('ed-first')?.focus()
      return
    }
    // Its hint is linked to the field, so moving there reads it out.
    if (birthDate === 'invalid') {
      document.getElementById(fieldToFix('ed-born', born))?.focus()
      return
    }
    if (deathDate === 'invalid' || diedTooEarly) {
      document.getElementById(fieldToFix('ed-died', died))?.focus()
      return
    }
    if (Object.keys(changes).length === 0) {
      dismiss()
      return
    }
    save.mutate()
  }

  const drag = useDragControls()
  const [motionPaused] = useMotionPaused()
  const still = useReducedMotion() || motionPaused
  const heading = useRef<HTMLHeadingElement>(null)

  const text = (id: string, label: string, value: string, onChange: (v: string) => void, optional = false) => (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
        {optional && <span className={styles.optional}> (optional)</span>}
      </label>
      <input id={id} type="text" value={value} onChange={(e) => onChange(e.target.value)} className={styles.input} />
    </div>
  )

  return (
    <Dialog.Root open onOpenChange={(open) => !open && dismiss()}>
      <Dialog.Portal>
        <Dialog.Overlay asChild>
          <m.div className={still ? sheet.scrim : `${sheet.scrim} ${sheet.fadeIn}`} initial={false} animate={{ opacity: leaving ? 0 : 1 }} />
        </Dialog.Overlay>
        <Dialog.Content
          asChild
          aria-describedby="ed-intro"
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            heading.current?.focus()
          }}
          // The profile puts focus back on Edit details itself.
          onCloseAutoFocus={(e) => e.preventDefault()}
        >
          <m.div
            className={still ? sheet.sheet : `${sheet.sheet} ${sheet.rise}`}
            inert={leaving}
            initial={false}
            animate={{ y: leaving ? '100%' : 0 }}
            transition={{ type: 'spring', stiffness: 340, damping: 34 }}
            onAnimationComplete={() => leaving && finish()}
            drag="y"
            dragListener={false}
            dragControls={drag}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 110 || info.velocity.y > 600) {
                dismiss()
              }
            }}
          >
            <div aria-hidden="true" className={sheet.grab} onPointerDown={(e) => drag.start(e)} />
            <div className={`${sheet.bar} ${styles.bar}`}>
              <button type="button" className={`${sheet.nav} ${sheet.cancel}`} onClick={() => dismiss()}>
                Cancel
              </button>
            </div>
            <form noValidate onSubmit={submit} className={styles.form}>
              <div className={styles.head}>
                <Dialog.Title asChild>
                  <h2 ref={heading} tabIndex={-1} className={sheet.question}>
                    Edit {person.first_name}’s details
                  </h2>
                </Dialog.Title>
                <p id="ed-intro" className={styles.intro}>
                  For everyone in the tree, with a login or not. Leave out anything you don’t know.
                </p>
              </div>

              <Part title="Photo">
                <PhotoPicker person={person} mine={false} circle={styles.photo} />
              </Part>

              {/* Held still while saving: the sheet closes on success, so anything typed meanwhile would be lost. */}
              <fieldset disabled={save.isPending} className={styles.fields}>
              <Part title="Name">
                <div className={styles.grid}>
                  <div className={styles.field}>
                    <label htmlFor="ed-first" className={styles.label}>
                      First name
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
                  {text('ed-middle', 'Maiden or middle name', middle, setMiddle, true)}
                  {text('ed-last', 'Last name', last, setLast)}
                  {text('ed-nickname', 'Nickname', nickname, setNickname, true)}
                </div>
              </Part>

              <Part title="Born">
                <DateRow id="ed-born" label="Birthday" draft={born} onChange={setBorn} />
                {text('ed-place', 'Birthplace', place, setPlace, true)}
                <Choices
                  label="Sex"
                  options={sexes}
                  chosen={sex}
                  onChoose={(id) => setSex(id)}
                />
              </Part>

              <Part title="Life">
                <Choices
                  label="Living or passed away"
                  hideLabel
                  options={[
                    { id: 'living', label: 'Living' },
                    { id: 'passed', label: 'Passed away' },
                  ]}
                  chosen={deceased ? 'passed' : 'living'}
                  onChoose={(id) => setDeceased(id === 'passed')}
                />
                {deceased && <DateRow
                    id="ed-died"
                    label="Date of death"
                    optional
                    draft={died}
                    onChange={setDied}
                    problem={diedTooEarly ? 'The date of death can’t be before the birthday.' : null}
                  />}
              </Part>

              <Part title="About">
                <div className={styles.field}>
                  <label htmlFor="ed-bio" className={styles.label}>
                    A few words<span className={styles.optional}> (optional)</span>
                  </label>
                  <textarea id="ed-bio" rows={3} value={bio} onChange={(e) => setBio(e.target.value)} className={`${styles.input} ${styles.text}`} />
                </div>
              </Part>
              </fieldset>

              {save.error && (
                <p role="alert" className={sheet.problem}>
                  {refusedMessage(save.error)}
                </p>
              )}
              <div className={styles.foot}>
                <button type="submit" aria-disabled={save.isPending} className={`pill ${styles.save}`}>
                  {save.isPending ? 'Saving…' : 'Save'}
                </button>
              </div>
            </form>
          </m.div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.part} aria-label={title}>
      <h3 className={styles.partTitle}>{title}</h3>
      {children}
    </section>
  )
}

function Choices<T extends string>({
  label,
  hideLabel = false,
  options,
  chosen,
  onChoose,
}: {
  label: string
  hideLabel?: boolean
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
      <div className={styles.choices}>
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
          How sure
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
