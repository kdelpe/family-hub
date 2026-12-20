import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'

import { relationships, suggestRelative } from '../../api/accessRequests'
import { authKeys, onSessionEnded, sameSession, sessionGeneration } from '../../api/auth'
import { ApiError } from '../../api/client'
import { getPerson, personKeys } from '../../api/persons'
import { bornOn, months } from '../../lib/dates'
import { looksLikeEmail } from '../../lib/email'
import { refusedMessage } from '../../lib/errorMessage'
import { completeName, fullName, maxNameLength } from '../../lib/names'
import { useSignedIn } from '../../lib/useSignedIn'
import page from '../../styles/sunsetPage.module.css'
import ra from '../RequestAccess/RequestAccess.module.css'
import styles from './Account.module.css'

// One question per screen, like Request access, so each fits without scrolling (owner, 2026-12-15).
const steps = ['about', 'birthday', 'related', 'email', 'note', 'review'] as const
type Step = (typeof steps)[number]

type Answers = {
  first: string
  middle: string
  last: string
  nickname: string
  month: string
  day: string
  year: string
  relationship: string
  relative: string
  email: string
  note: string
}

// The server's limits (internal/admin/access.go).
const maxNoteLength = 2000
const maxRelatedNameLength = 200

// Optional: blank is fine, but a half-filled or impossible date is caught rather than dropped.
function birthday(a: Answers): { date: string } | { problem: string; field: string } {
  const [day, year] = [a.day.trim(), a.year.trim()]
  if (!a.month && !day && !year) {
    return { date: '' }
  }
  if (!a.month || !day || !year) {
    return { problem: 'Add the month, day and year, or leave all three empty.', field: !a.month ? 'sr-month' : !day ? 'sr-day' : 'sr-year' }
  }
  const [m, d, y] = [Number(a.month), Number(day), Number(year)]
  if (!/^\d{4}$/.test(year) || y < 1900) {
    return { problem: 'Enter the year with four digits, 1900 or later.', field: 'sr-year' }
  }
  const date = new Date(y, m - 1, d)
  if (!/^\d{1,2}$/.test(day) || date.getMonth() !== m - 1) {
    return { problem: 'That date doesn’t exist. Check the day.', field: 'sr-day' }
  }
  if (date > new Date()) {
    return { problem: 'Pick a date that isn’t in the future.', field: 'sr-year' }
  }
  return { date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` }
}

function check(step: Step, a: Answers): { message: string; field: string } | null {
  if (step === 'about') {
    if (!a.first.trim()) return { message: 'Add their first name.', field: 'sr-first' }
    if (!a.last.trim()) return { message: 'Add their last name.', field: 'sr-last' }
  }
  if (step === 'birthday') {
    const born = birthday(a)
    if ('problem' in born) return { message: born.problem, field: born.field }
  }
  if (step === 'email' && !looksLikeEmail(a.email)) {
    return { message: 'Enter an email like them@example.com.', field: 'sr-email' }
  }
  return null
}

const firstField: Record<Step, string> = {
  about: 'sr-first',
  birthday: 'sr-month',
  related: 'sr-rel',
  email: 'sr-email',
  note: 'sr-note',
  review: 'sr-review',
}

export function SuggestRelative() {
  const { user, person, personSettled } = useSignedIn()
  // Opened from someone's profile (owner, 2026-12-20): "of" starts as their name, not yours.
  const [params] = useSearchParams()
  const of = params.get('of')
  const other = useQuery({
    queryKey: personKeys.one(of ?? ''),
    queryFn: ({ signal }) => getPerson(of!, { signal }),
    enabled: !!of && of !== person?.id,
  })
  if (!user) {
    return null
  }
  // A login linked to nobody can't suggest anyone; the menu hides the link too.
  if (!user.person_id) {
    return <Navigate to="/" replace />
  }
  return (
    <main className={`${styles.page} ${styles.centered}`}>
      <title>Suggest a relative — Pluviose Family Hub</title>
      <h1 className={styles.title}>Suggest a relative</h1>
      {person && !other.isLoading ? (
        // A relink, or a suggestion for someone else, starts over, so nothing typed for one is sent as another. Someone
        // who didn't load
        // leaves "of" as you.
        <SuggestSteps key={`${person.id}:${of ?? ''}`} personId={person.id} relativeName={fullName(other.data ?? person)} />
      ) : !personSettled || other.isLoading ? (
        <p className={styles.card}>Loading…</p>
      ) : (
        <p role="alert" className={styles.card}>
          Your profile didn’t load. Refresh the page to try again.
        </p>
      )}
    </main>
  )
}

function SuggestSteps({ personId, relativeName }: { personId: string; relativeName: string }) {
  const blank: Answers = {
    first: '',
    middle: '',
    last: '',
    nickname: '',
    month: '',
    day: '',
    year: '',
    relationship: '',
    // Most people suggest their own relatives, or the relatives of the profile they came from; the admins' queue then
    // finds this name in the tree.
    relative: relativeName,
    email: '',
    note: '',
  }
  const queryClient = useQueryClient()
  const [answers, setAnswers] = useState(blank)
  const [step, setStep] = useState<Step>('about')
  // Reached from the review's Edit: Continue goes straight back to the review.
  const [editing, setEditing] = useState(false)
  const [problem, setProblem] = useState<{ message: string; field: string } | null>(null)
  const [sent, setSent] = useState<string | null>(null)
  // Set before a render that shows the field; focused once it's on screen.
  const focusNext = useRef<string | null>('sr-first')
  const thanks = useRef<HTMLHeadingElement>(null)

  const send = useMutation({
    mutationFn: () => {
      const born = birthday(answers)
      return suggestRelative({
        first_name: answers.first.trim(),
        middle_name: answers.middle.trim(),
        last_name: answers.last.trim(),
        nickname: answers.nickname.trim(),
        birth_date: 'date' in born ? born.date : '',
        email: answers.email.trim(),
        relationship: answers.relationship || null,
        related_names: answers.relative.trim() ? [answers.relative.trim()] : [],
        note: answers.note.trim(),
        person_id: personId,
      })
    },
    onMutate: sessionGeneration,
    onSuccess: (_, __, since) => {
      if (sameSession(since)) {
        setSent(answers.nickname.trim() || answers.first.trim())
      }
    },
    onError: (error, variables, since) => {
      onSessionEnded(queryClient)(error, variables, since)
      // Relinked: who you are is read again, and the page moves on to them.
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.refetchQueries({ queryKey: authKeys.me })
      }
    },
  })

  useEffect(() => {
    if (sent) {
      thanks.current?.focus()
    }
  }, [sent])

  useEffect(() => {
    if (focusNext.current) {
      document.getElementById(focusNext.current)?.focus()
      focusNext.current = null
    }
  })

  const set = (key: keyof Answers) => (value: string) => {
    if (send.isPending) {
      return
    }
    setAnswers((a) => ({ ...a, [key]: value }))
    setProblem(null)
    if (send.isError) {
      send.reset()
    }
  }

  const goTo = (next: Step, opts: { editing?: boolean } = {}) => {
    if (send.isPending) {
      return
    }
    setEditing(!!opts.editing)
    setProblem(null)
    if (send.isError) {
      send.reset()
    }
    setStep(next)
    focusNext.current = firstField[next]
  }

  const index = steps.indexOf(step)

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (send.isPending) {
      return
    }
    if (step === 'review') {
      // Back after an Edit can reach the review past a step that no longer passes.
      for (const s of steps) {
        const found = check(s, answers)
        if (found) {
          goTo(s, { editing: true })
          setProblem(found)
          focusNext.current = found.field
          return
        }
      }
      send.mutate()
      return
    }
    const found = check(step, answers)
    if (found) {
      setProblem(found)
      focusNext.current = found.field
      return
    }
    goTo(editing ? 'review' : steps[index + 1]!)
  }

  if (sent) {
    return (
      <div role="status" className={page.message}>
        <h2 ref={thanks} tabIndex={-1} className={page.title}>
          Thanks
        </h2>
        <p className={page.lead}>An admin will take a look, and if they approve, {sent} gets an invitation by email.</p>
        <div className={page.actions}>
          <button
            type="button"
            className={`pill ${page.go}`}
            onClick={() => {
              send.reset()
              setAnswers(blank)
              setSent(null)
              goTo('about')
            }}
          >
            Suggest someone else
          </button>
          <Link to="/" className={`pill ${page.ghost}`}>
            Back to Home
          </Link>
        </div>
      </div>
    )
  }

  const born = birthday(answers)
  const describe = (id: string) => {
    const invalid = problem?.field === id
    return { 'aria-invalid': invalid || undefined, 'aria-describedby': invalid ? 'sr-problem' : undefined }
  }
  const alert =
    problem?.message ??
    (send.isError
      ? send.error instanceof ApiError && send.error.status === 403
        ? 'Your login isn’t linked to you in the tree yet, so you can’t suggest anyone. An admin can link it.'
        : send.error instanceof ApiError && send.error.status === 409
          ? 'Your login is now linked to someone else in the tree.'
          : refusedMessage(send.error)
      : null)
  const edit = (to: Step) => goTo(to, { editing: true })
  const name =
    completeName({ first_name: answers.first.trim(), middle_name: answers.middle.trim() || null, maiden_name: null, last_name: answers.last.trim() }) +
    (answers.nickname.trim() ? `, “${answers.nickname.trim()}”` : '')
  const related = answers.relationship
    ? `${answers.relationship.charAt(0).toUpperCase()}${answers.relationship.slice(1)}${answers.relative.trim() ? ` of ${answers.relative.trim()}` : ''}`
    : answers.relative.trim()

  // noValidate: the step's own message says what's wrong more plainly than the browser's bubble.
  return (
    <form noValidate aria-label="Suggest a relative" className={page.steps} onSubmit={onSubmit}>
      <div
        role="progressbar"
        aria-label="Suggest a relative"
        aria-valuemin={1}
        aria-valuemax={steps.length}
        aria-valuenow={index + 1}
        aria-valuetext={`Step ${index + 1} of ${steps.length}`}
        className={page.progress}
      >
        <span style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
      </div>
      <p aria-hidden="true" className={page.count}>
        {index + 1} of {steps.length}
      </p>
      <div key={step} className={page.step}>
        {step === 'about' && (
          <>
            <h2 className={page.title}>Who should be here?</h2>
            <div className={`${page.field} ${ra.two} ${styles.names}`}>
              <Field id="sr-first" describedBy={describe('sr-first')} label="First Name" value={answers.first} onChange={set('first')} />
              <Field id="sr-last" describedBy={describe('sr-last')} label="Last Name" value={answers.last} onChange={set('last')} />
              <Field id="sr-middle" label="Maiden or Middle Name" optional value={answers.middle} onChange={set('middle')} />
              <Field id="sr-nickname" label="Nickname" optional value={answers.nickname} onChange={set('nickname')} />
            </div>
          </>
        )}

        {step === 'birthday' && (
          <>
            <h2 className={page.title}>
              When’s their birthday? <span className={ra.titleOptional}>(optional)</span>
            </h2>
            <fieldset className={`${page.field} ${ra.birthday}`}>
              <legend className="visually-hidden">Birthday</legend>
              <div className={ra.date}>
                <select id="sr-month" {...describe('sr-month')} aria-label="Month" value={answers.month} onChange={(e) => set('month')(e.target.value)} className={page.input}>
                  <option value="">Month</option>
                  {months.map((m, i) => (
                    <option key={m} value={i + 1}>
                      {m}
                    </option>
                  ))}
                </select>
                <input id="sr-day" {...describe('sr-day')} aria-label="Day" inputMode="numeric" autoComplete="off" maxLength={2} placeholder="Day"
                  value={answers.day} onChange={(e) => set('day')(e.target.value)} className={page.input} />
                <input id="sr-year" {...describe('sr-year')} aria-label="Year" inputMode="numeric" autoComplete="off" maxLength={4} placeholder="Year"
                  value={answers.year} onChange={(e) => set('year')(e.target.value)} className={page.input} />
              </div>
            </fieldset>
          </>
        )}

        {step === 'related' && (
          <>
            <h2 className={page.title}>
              How are they related? <span className={ra.titleOptional}>(optional)</span>
            </h2>
            <div className={`${page.field} ${ra.related}`}>
              <div className={ra.relationship}>
                <label htmlFor="sr-rel" className={ra.word}>
                  They’re the
                </label>
                <select id="sr-rel" value={answers.relationship} onChange={(e) => set('relationship')(e.target.value)} className={page.input}>
                  <option value="">Choose…</option>
                  {relationships.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <label htmlFor="sr-relative" className={ra.word}>
                of<span className="visually-hidden"> (their relative’s name)</span>
              </label>
              <input id="sr-relative" maxLength={maxRelatedNameLength} autoComplete="off" value={answers.relative}
                onChange={(e) => set('relative')(e.target.value)} className={page.input} />
            </div>
          </>
        )}

        {step === 'email' && (
          <>
            <h2 className={page.title}>Where should we send their invitation?</h2>
            <Field id="sr-email" describedBy={describe('sr-email')} label="Their Email" type="email" value={answers.email} onChange={set('email')} />
          </>
        )}

        {step === 'note' && (
          <>
            <h2 className={page.title}>
              Anything else? <span className={ra.titleOptional}>(optional)</span>
            </h2>
            <label htmlFor="sr-note" className="visually-hidden">
              Note for the Admins
            </label>
            <textarea id="sr-note" rows={4} maxLength={maxNoteLength} value={answers.note} onChange={(e) => set('note')(e.target.value)}
              className={`${page.textarea} ${ra.note}`} />
          </>
        )}

        {step === 'review' && (
          <>
            <h2 className="visually-hidden">Check your suggestion</h2>
            <section id="sr-review" tabIndex={-1} aria-label="Check your suggestion" className={ra.summary}>
              <dl className={ra.list}>
                <Row label="Name" value={name} onEdit={() => edit('about')} />
                <Row label="Birthday" value={'date' in born && born.date ? (bornOn(born.date, 'day') ?? '') : ''} onEdit={() => edit('birthday')} />
                <Row label="Related to" value={related} onEdit={() => edit('related')} />
                <Row label="Email" value={answers.email.trim()} onEdit={() => edit('email')} />
              </dl>
            </section>
          </>
        )}

        {alert && (
          <p id="sr-problem" role="alert" className={page.error}>
            {alert}
          </p>
        )}

        <div className={ra.actions}>
          {index > 0 && (
            <button type="button" className={`pill ${page.ghost}`} onClick={() => goTo(steps[index - 1]!, { editing })}>
              Back
            </button>
          )}
          {/* aria-disabled, not disabled: it keeps keyboard focus while sending. */}
          <button type="submit" aria-disabled={send.isPending} className={`pill ${page.go}`}>
            {step === 'review' ? (send.isPending ? 'Sending…' : 'Send suggestion') : 'Continue'}
          </button>
        </div>
      </div>
    </form>
  )
}

function Field(props: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  optional?: boolean
  type?: string
  describedBy?: { 'aria-invalid'?: boolean; 'aria-describedby'?: string }
}) {
  return (
    <div className={props.type === 'email' ? page.field : ra.cell}>
      <label htmlFor={props.id} className={page.label}>
        {props.label}
        {props.optional && <span className={ra.optional}> (optional)</span>}
      </label>
      <input
        id={props.id}
        {...props.describedBy}
        type={props.type ?? 'text'}
        // Someone else's details: the browser would fill in yours.
        autoComplete="off"
        maxLength={props.type === 'email' ? undefined : maxNameLength}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        className={page.input}
      />
    </div>
  )
}

function Row({ label, value, onEdit }: { label: string; value: string; onEdit: () => void }) {
  return (
    <div className={ra.row}>
      <dt className={ra.key}>{label}</dt>
      <dd className={ra.value}>
        <span>{value || <span className={ra.optional}>Not given</span>}</span>
        <button type="button" className={ra.edit} onClick={onEdit} aria-label={`Edit ${label.toLowerCase()}`}>
          Edit
        </button>
      </dd>
    </div>
  )
}
