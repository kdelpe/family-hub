import { useMutation } from '@tanstack/react-query'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'

import { relationships, requestAccess } from '../../api/accessRequests'
import { bornOn, months } from '../../lib/dates'
import { looksLikeEmail } from '../../lib/email'
import { refusedMessage } from '../../lib/errorMessage'
import { completeName, maxNameLength } from '../../lib/names'
import page from '../../styles/sunsetPage.module.css'
import styles from './RequestAccess.module.css'

const steps = ['about', 'birthday', 'related', 'email', 'note', 'review'] as const
type Step = (typeof steps)[number]

const spouse = 'wife, husband or partner'

type Answers = {
  first: string
  maiden: string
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

const blank: Answers = {
  first: '',
  maiden: '',
  last: '',
  nickname: '',
  month: '',
  day: '',
  year: '',
  relationship: '',
  relative: '',
  email: '',
  note: '',
}

// The birthday as YYYY-MM-DD, or why it isn't one; the field to fix comes with the problem.
function birthday(a: Answers): { date: string } | { problem: string; field: string } {
  const [day, year] = [a.day.trim(), a.year.trim()]
  if (!a.month || !day || !year) {
    return { problem: 'Add the month, day and year of your birthday.', field: !a.month ? 'ra-month' : !day ? 'ra-day' : 'ra-year' }
  }
  const [m, d, y] = [Number(a.month), Number(day), Number(year)]
  // The year first: a bad one makes any date invalid and would point at the day.
  if (!/^\d{4}$/.test(year) || y < 1900) {
    return { problem: 'Enter the year with four digits, 1900 or later.', field: 'ra-year' }
  }
  const date = new Date(y, m - 1, d)
  if (!/^\d{1,2}$/.test(day) || date.getMonth() !== m - 1) {
    return { problem: 'That date doesn’t exist. Check the day.', field: 'ra-day' }
  }
  // Their own today: the server allows a day more, for time zones ahead of it.
  if (date > new Date()) {
    return { problem: 'Pick a date that isn’t in the future.', field: 'ra-year' }
  }
  return { date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` }
}

// The first problem on a step, with the field to focus.
function check(step: Step, a: Answers): { message: string; field: string } | null {
  if (step === 'about') {
    if (!a.first.trim()) return { message: 'Add your first name.', field: 'ra-first' }
    if (!a.last.trim()) return { message: 'Add your last name.', field: 'ra-last' }
  }
  if (step === 'birthday') {
    const born = birthday(a)
    if ('problem' in born) return { message: born.problem, field: born.field }
  }
  if (step === 'related' && !a.relationship) {
    return { message: 'Choose how you’re related.', field: 'ra-rel' }
  }
  if (step === 'email' && !looksLikeEmail(a.email)) {
    return { message: 'Enter an email like you@example.com.', field: 'ra-email' }
  }
  return null
}

function nameOf(a: Answers) {
  const name = completeName({ first_name: a.first.trim(), middle_name: null, maiden_name: a.maiden.trim() || null, last_name: a.last.trim() })
  return name + (a.nickname.trim() ? `, “${a.nickname.trim()}”` : '')
}

const firstField: Record<Step, string> = {
  about: 'ra-first',
  birthday: 'ra-month',
  related: 'ra-rel',
  email: 'ra-email',
  note: 'ra-note',
  review: 'ra-review',
}

// The server's limits (internal/admin/access.go).
const maxNoteLength = 2000
const maxRelatedNameLength = 200

export function RequestAccess() {
  const [answers, setAnswers] = useState(blank)
  const [step, setStep] = useState<Step>('about')
  // Reached from the review's Edit: Continue goes straight back to the review.
  const [editing, setEditing] = useState(false)
  const [problem, setProblem] = useState<{ message: string; field: string } | null>(null)
  const [website, setWebsite] = useState('')
  // Set before a render that shows the field; focused once it's on screen.
  const focusNext = useRef<string | null>(null)
  const sentHeading = useRef<HTMLHeadingElement>(null)
  const send = useMutation({
    mutationFn: () => {
      const born = birthday(answers)
      return requestAccess({
        first_name: answers.first.trim(),
        maiden_name: answers.maiden.trim(),
        last_name: answers.last.trim(),
        nickname: answers.nickname.trim(),
        birth_date: 'date' in born ? born.date : '',
        email: answers.email.trim(),
        // The relationship says which: a wife, husband or partner married in; anyone else is family.
        side: answers.relationship === spouse ? 'married_in' : 'first',
        relationship: answers.relationship,
        related_names: answers.relative.trim() ? [answers.relative.trim()] : [],
        note: answers.note.trim(),
        website,
      })
    },
  })

  useEffect(() => {
    if (send.isSuccess) {
      sentHeading.current?.focus()
    }
  }, [send.isSuccess])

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

  if (send.isSuccess) {
    return (
      <main className={`${page.main} ${styles.panel}`}>
        <title>Request access — Pluviose Family Hub</title>
        <div role="status" className={page.message}>
          <span className={page.badge} aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <path d="M5 12.5 L10 17 L19 7" />
            </svg>
          </span>
          <h1 ref={sentHeading} tabIndex={-1} className={page.title}>
            Thank you, {answers.nickname.trim() || answers.first.trim()}
          </h1>
          <p className={page.lead}>
            Once your request is approved, you’ll get an invitation at <strong>{answers.email.trim()}</strong>. Open it to choose a
            password, and you’re in.
          </p>
          <div className={page.actions}>
            <Link to="/auth/login" className={`pill ${page.ghost}`}>
              Back to sign in
            </Link>
          </div>
        </div>
      </main>
    )
  }

  const born = birthday(answers)
  // The field a problem is about is marked invalid and points at the message; the birthday's also at its hint.
  const describe = (id: string, hint?: string) => {
    const invalid = problem?.field === id
    return {
      'aria-invalid': invalid || undefined,
      'aria-describedby': [hint, invalid ? 'ra-problem' : null].filter(Boolean).join(' ') || undefined,
    }
  }
  const alert = problem?.message ?? (send.isError ? refusedMessage(send.error) : null)
  const edit = (to: Step) => goTo(to, { editing: true })

  return (
    <main className={`${page.main} ${styles.panel}`}>
      <title>Request access — Pluviose Family Hub</title>
      <div className={styles.heading}>
        <span aria-hidden="true">Step {index + 1} of {steps.length}</span>
        <Link to="/auth/login">Back to sign in</Link>
      </div>
      <form noValidate aria-labelledby="ra-title" className={`${page.steps} ${styles.steps}`} onSubmit={onSubmit}>
        <div
          role="progressbar"
          aria-label="Request access"
          aria-valuemin={1}
          aria-valuemax={steps.length}
          aria-valuenow={index + 1}
          aria-valuetext={`Step ${index + 1} of ${steps.length}`}
          className={`${page.progress} ${styles.progress}`}
        >
          <span style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
        </div>
        <div key={step} className={page.step}>
          {step === 'about' && (
            <>
              <h1 id="ra-title" tabIndex={-1} className={page.title}>
                Tell us about yourself
              </h1>
              <div className={`${page.field} ${styles.names}`}>
                <Field
                  id="ra-first"
                  describedBy={describe('ra-first')}
                  label="First Name"
                  value={answers.first}
                  onChange={set('first')}
                  autoComplete="given-name"
                  placeholder="Maya"
                  className={styles.cell}
                />
                <Field
                  id="ra-last"
                  describedBy={describe('ra-last')}
                  label="Last Name"
                  value={answers.last}
                  onChange={set('last')}
                  autoComplete="family-name"
                  placeholder="Pluviose"
                  className={styles.cell}
                />
                <Field id="ra-maiden" label="Maiden or Middle Name" optional autoComplete="off" value={answers.maiden} onChange={set('maiden')} className={styles.cell} />
                <Field
                  className={styles.cell}
                  id="ra-nickname"
                  label="Nickname"
                  optional
                  value={answers.nickname}
                  onChange={set('nickname')}
                  autoComplete="nickname"
                  placeholder="Mimi"
                />
              </div>
            </>
          )}

          {step === 'birthday' && (
            <>
              <h1 id="ra-title" tabIndex={-1} className={page.title}>
                When’s your birthday?
              </h1>
              <fieldset className={`${page.field} ${styles.birthday}`}>
                <legend className="visually-hidden">Birthday</legend>
                <div className={styles.date}>
                  <select
                    id="ra-month"
                    autoComplete="bday-month"
                    {...describe('ra-month', 'ra-hint')}
                    aria-label="Month"
                    value={answers.month}
                    onChange={(e) => set('month')(e.target.value)}
                    className={page.input}
                  >
                    <option value="">Month</option>
                    {months.map((m, i) => (
                      <option key={m} value={i + 1}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <input
                    id="ra-day"
                    {...describe('ra-day', 'ra-hint')}
                    aria-label="Day"
                    inputMode="numeric"
                    autoComplete="bday-day"
                    maxLength={2}
                    placeholder="Day"
                    value={answers.day}
                    onChange={(e) => set('day')(e.target.value)}
                    className={page.input}
                  />
                  <input
                    id="ra-year"
                    {...describe('ra-year', 'ra-hint')}
                    aria-label="Year"
                    inputMode="numeric"
                    autoComplete="bday-year"
                    maxLength={4}
                    placeholder="Year"
                    value={answers.year}
                    onChange={(e) => set('year')(e.target.value)}
                    className={page.input}
                  />
                </div>
                <span id="ra-hint" className={styles.hint}>Only the day and month will be visible to others.</span>
              </fieldset>
            </>
          )}

          {step === 'related' && (
            <>
              <h1 id="ra-title" tabIndex={-1} className={page.title}>
                Who are you related to?
              </h1>
              <div className={`${page.field} ${styles.related}`}>
                <div className={styles.relationship}>
                  <label htmlFor="ra-rel" className={styles.word}>
                    I’m the
                  </label>
                  <select
                    id="ra-rel"
                    {...describe('ra-rel')}
                    value={answers.relationship}
                    onChange={(e) => set('relationship')(e.target.value)}
                    className={page.input}
                  >
                    <option value="">Choose…</option>
                    {relationships.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <label htmlFor="ra-relative" className={styles.word}>
                  of<span className="visually-hidden"> (their name or nickname)</span>
                </label>
                <input
                  id="ra-relative"
                  placeholder="Their name or nickname"
                  maxLength={maxRelatedNameLength}
                  autoComplete="off"
                  value={answers.relative}
                  onChange={(e) => set('relative')(e.target.value)}
                  className={page.input}
                />
              </div>
            </>
          )}

          {step === 'email' && (
            <>
              <h1 id="ra-title" tabIndex={-1} className={page.title}>
                Where should we send your invitation?
              </h1>
              <Field
                id="ra-email"
                describedBy={describe('ra-email')}
                label="Email"
                type="email"
                value={answers.email}
                onChange={set('email')}
                autoComplete="email"
                placeholder="maya@example.com"
              />
            </>
          )}

          {step === 'note' && (
            <>
              <h1 id="ra-title" tabIndex={-1} className={page.title}>
                Anything else? <span className={styles.titleOptional}>(optional)</span>
              </h1>
              <label htmlFor="ra-note" className="visually-hidden">
                Note for the Admins
              </label>
              <textarea id="ra-note" rows={4} maxLength={maxNoteLength} value={answers.note} onChange={(e) => set('note')(e.target.value)} className={`${page.textarea} ${styles.note}`} />
            </>
          )}

          {step === 'review' && (
            <>
              <h1 id="ra-title" tabIndex={-1} className={page.title}>
                Check your request
              </h1>
              <section id="ra-review" tabIndex={-1} aria-labelledby="ra-title" className={styles.summary}>
                <dl className={styles.list}>
                  <Row label="Name" value={nameOf(answers)} onEdit={() => edit('about')} />
                  <Row label="Birthday" value={'date' in born ? (bornOn(born.date, 'day') ?? '') : ''} onEdit={() => edit('birthday')} />
                  <Row
                    label="Related to"
                    value={`${answers.relationship.charAt(0).toUpperCase()}${answers.relationship.slice(1)}${answers.relative.trim() ? ` of ${answers.relative.trim()}` : ''}`}
                    onEdit={() => edit('related')}
                  />
                  <Row label="Email" value={answers.email.trim()} onEdit={() => edit('email')} />
                </dl>
              </section>
            </>
          )}

          {alert && (
            <p id="ra-problem" role="alert" className={page.error}>
              {alert}
            </p>
          )}

          <div className={styles.actions}>
            {index > 0 && (
              <button type="button" className={`pill ${page.ghost}`} onClick={() => goTo(steps[index - 1]!, { editing })}>
                Back
              </button>
            )}
            {/* aria-disabled, not disabled: it keeps keyboard focus while sending. */}
            <button type="submit" aria-disabled={send.isPending} className={`pill ${page.go}`}>
              {step === 'review' ? (send.isPending ? 'Sending…' : 'Send my request') : 'Continue'}
            </button>
          </div>
        </div>

        <div aria-hidden="true" className={styles.trap}>
          {/* Named so no autofill recognizes it: a real person's homepage filled in here would drop their request. */}
          <label htmlFor="ra-website">Leave this empty</label>
          <input
            id="ra-website"
            name="ra-extra"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
          />
        </div>
      </form>
    </main>
  )
}

function Field(props: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  optional?: boolean
  type?: string
  autoComplete?: string
  placeholder?: string
  className?: string
  describedBy?: { 'aria-invalid'?: boolean; 'aria-describedby'?: string }
}) {
  return (
    <div className={props.className ?? page.field}>
      <label htmlFor={props.id} className={page.label}>
        {props.label}
        {props.optional && <span className={styles.optional}> (optional)</span>}
      </label>
      <input
        id={props.id}
        {...props.describedBy}
        type={props.type ?? 'text'}
        autoComplete={props.autoComplete}
        placeholder={props.placeholder}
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
    <div className={styles.row}>
      <dt className={styles.key}>{label}</dt>
      <dd className={styles.value}>
        <span>{value || <span className={styles.optional}>Not given</span>}</span>
        <button
          type="button"
          className={styles.edit}
          onClick={onEdit}
          aria-label={`Edit ${label.toLowerCase()}`}
        >
          Edit
        </button>
      </dd>
    </div>
  )
}
