import { useMutation } from '@tanstack/react-query'
import { type FormEvent, useEffect, useRef, useState } from 'react'

import { relationships, requestAccess } from '../../api/accessRequests'
import { bornOn, months } from '../../lib/dates'
import { refusedMessage } from '../../lib/errorMessage'
import page from '../../styles/signInForm.module.css'
import styles from './RequestAccess.module.css'

const steps = ['about', 'related', 'email', 'review'] as const
type Step = (typeof steps)[number]

const spouse = 'wife, husband or partner'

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

const blank: Answers = {
  first: '',
  middle: '',
  last: '',
  nickname: '',
  month: '',
  day: '',
  year: '',
  relationship: 'daughter',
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
    const born = birthday(a)
    if ('problem' in born) return { message: born.problem, field: born.field }
  }
  if (step === 'email' && !/^\S+@\S+\.\S+$/.test(a.email.trim())) {
    return { message: 'Enter an email like you@example.com.', field: 'ra-email' }
  }
  return null
}

const nameOf = (a: Answers) =>
  [a.first, a.middle, a.last].map((n) => n.trim()).filter(Boolean).join(' ') + (a.nickname.trim() ? ` “${a.nickname.trim()}”` : '')

const firstField: Record<Step, string> = { about: 'ra-first', related: 'ra-rel', email: 'ra-email', review: 'ra-title' }

export function RequestAccess() {
  const [answers, setAnswers] = useState(blank)
  const [step, setStep] = useState<Step>('about')
  const [backwards, setBackwards] = useState(false)
  // Reached from the review's Edit: Continue goes straight back to the review.
  const [editing, setEditing] = useState(false)
  const [moreNames, setMoreNames] = useState(false)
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
        middle_name: answers.middle.trim(),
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

  const goTo = (next: Step, opts: { back?: boolean; editing?: boolean } = {}) => {
    if (send.isPending) {
      return
    }
    setBackwards(!!opts.back)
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
      <main className={page.main} data-card="wide">
        <title>Request access — Pluviose Family Hub</title>
        <div role="status" className={`${page.form} ${page.sentCard}`}>
          <div className={page.sentIcon}>
            <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24">
              <path d="M5 12.5 L10 17 L19 7" className={page.sentIconLine} strokeWidth="2.4" strokeLinecap="round" />
            </svg>
          </div>
          <h1 ref={sentHeading} tabIndex={-1} className={page.title}>
            Thank you, {answers.nickname.trim() || answers.first.trim()}
          </h1>
          <p className={page.sentText}>
            Your request is with the admins. If they approve it, you’ll get an invitation at <strong>{answers.email.trim()}</strong>,
            usually within a few days.
          </p>
          <p className={`${page.sentText} ${page.muted}`}>Know one of the admins? A quick call or text can speed things up.</p>
        </div>
      </main>
    )
  }

  const born = birthday(answers)
  const alert = problem?.message ?? (send.isError ? refusedMessage(send.error) : null)
  const edit = (to: Step) => goTo(to, { back: true, editing: true })

  return (
    <main className={page.main} data-card="wide">
      <title>Request access — Pluviose Family Hub</title>
      <form noValidate aria-labelledby="ra-title" className={`${page.form} ${styles.card}`} onSubmit={onSubmit}>
        <div
          role="progressbar"
          aria-label="Request access"
          aria-valuemin={1}
          aria-valuemax={steps.length}
          aria-valuenow={index + 1}
          aria-valuetext={`Step ${index + 1} of ${steps.length}`}
          className={styles.progress}
        >
          <span style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
        </div>
        <div key={step} className={`${styles.step} ${backwards ? styles.back : ''}`}>
          <span className={styles.count}>
            {index + 1} of {steps.length}
          </span>

          {step === 'about' && (
            <>
              <h1 id="ra-title" tabIndex={-1} className={page.title}>
                About you
              </h1>
              <div className={styles.two}>
                <Field id="ra-first" label="First name" value={answers.first} onChange={set('first')} autoComplete="given-name" />
                <Field id="ra-last" label="Last name" value={answers.last} onChange={set('last')} autoComplete="family-name" />
                {moreNames && (
                  <>
                    <Field
                      id="ra-middle"
                      label="Middle name"
                      optional
                      value={answers.middle}
                      onChange={set('middle')}
                      autoComplete="additional-name"
                    />
                    <Field
                      id="ra-nickname"
                      label="Nickname"
                      optional
                      value={answers.nickname}
                      onChange={set('nickname')}
                      autoComplete="nickname"
                      placeholder="What the family calls you"
                    />
                  </>
                )}
              </div>
              {!moreNames && (
                <button
                  type="button"
                  className={styles.reveal}
                  onClick={() => {
                    setMoreNames(true)
                    focusNext.current = 'ra-middle'
                  }}
                >
                  + Add a middle name or nickname
                </button>
              )}
              <fieldset className={styles.birthday}>
                <legend className={page.label}>Birthday</legend>
                <div className={styles.date}>
                  <label htmlFor="ra-month" className="visually-hidden">
                    Month
                  </label>
                  <select id="ra-month" value={answers.month} onChange={(e) => set('month')(e.target.value)} className={page.input}>
                    <option value="">Month</option>
                    {months.map((m, i) => (
                      <option key={m} value={i + 1}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <label htmlFor="ra-day" className="visually-hidden">
                    Day
                  </label>
                  <input
                    id="ra-day"
                    inputMode="numeric"
                    autoComplete="bday-day"
                    maxLength={2}
                    placeholder="Day"
                    value={answers.day}
                    onChange={(e) => set('day')(e.target.value)}
                    className={page.input}
                  />
                  <label htmlFor="ra-year" className="visually-hidden">
                    Year
                  </label>
                  <input
                    id="ra-year"
                    inputMode="numeric"
                    autoComplete="bday-year"
                    maxLength={4}
                    placeholder="Year"
                    value={answers.year}
                    onChange={(e) => set('year')(e.target.value)}
                    className={page.input}
                  />
                </div>
                <span className={page.hint}>Once you join, family see the day and month. Only the admins see the year.</span>
              </fieldset>
            </>
          )}

          {step === 'related' && (
            <>
              <h1 id="ra-title" tabIndex={-1} className={page.title}>
                Who are you related to?
              </h1>
              <p className={styles.sub}>Name someone close in the family, like a parent or grandparent. It helps us find your place in the tree.</p>
              <div className={styles.related}>
                <span id="ra-rel-label" className={page.label}>
                  I’m the
                </span>
                <div role="group" aria-labelledby="ra-rel-label" className={styles.chips}>
                  {relationships.map((r, i) => (
                    <button
                      key={r}
                      id={i === 0 ? 'ra-rel' : undefined}
                      type="button"
                      aria-pressed={answers.relationship === r}
                      onClick={() => set('relationship')(r)}
                      className={styles.chip}
                    >
                      {r}
                    </button>
                  ))}
                </div>
                <Field id="ra-relative" label="of" value={answers.relative} onChange={set('relative')} placeholder="Their name or nickname" />
              </div>
            </>
          )}

          {step === 'email' && (
            <>
              <h1 id="ra-title" tabIndex={-1} className={page.title}>
                Where should we send your invitation?
              </h1>
              <Field id="ra-email" label="Email" type="email" value={answers.email} onChange={set('email')} autoComplete="email" />
              <div className={page.field}>
                <label htmlFor="ra-note" className={page.label}>
                  Anything else the admins should know? <span className={styles.optional}>(optional)</span>
                </label>
                <textarea id="ra-note" rows={3} value={answers.note} onChange={(e) => set('note')(e.target.value)} className={styles.note} />
              </div>
            </>
          )}

          {step === 'review' && (
            <>
              <h1 id="ra-title" tabIndex={-1} className={page.title}>
                Does this look right?
              </h1>
              <dl className={styles.summary}>
                <Row label="Name" value={nameOf(answers)} onEdit={() => edit('about')} />
                <Row
                  label="Birthday"
                  value={'date' in born ? (bornOn(born.date, 'day') ?? '') : ''}
                  onEdit={() => edit('about')}
                />
                <Row
                  label="Related to"
                  value={`${answers.relationship.charAt(0).toUpperCase()}${answers.relationship.slice(1)}${answers.relative.trim() ? ` of ${answers.relative.trim()}` : ''}`}
                  onEdit={() => edit('related')}
                />
                <Row label="Email" value={answers.email.trim()} onEdit={() => edit('email')} />
                {answers.note.trim() && <Row label="Note" value={answers.note.trim()} onEdit={() => edit('email')} />}
              </dl>
              <p className={styles.privacy}>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <rect x="5" y="11" width="14" height="9" rx="2" />
                  <path d="M8 11V8a4 4 0 0 1 8 0v3" />
                </svg>
                Only the admins see this. We use it to check that you’re family.
              </p>
            </>
          )}

          {alert && (
            <p role="alert" className={page.error}>
              {alert}
            </p>
          )}

          <div className={styles.actions}>
            {index > 0 && (
              <button type="button" className={`pill ${styles.backButton}`} onClick={() => goTo(steps[index - 1]!, { back: true })}>
                Back
              </button>
            )}
            {/* aria-disabled, not disabled: it keeps keyboard focus while sending. */}
            <button type="submit" aria-disabled={send.isPending} className={`pill ${page.primary} ${styles.next}`}>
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
}) {
  return (
    <div className={page.field}>
      <label htmlFor={props.id} className={page.label}>
        {props.label}
        {props.optional && <span className={styles.optional}> (optional)</span>}
      </label>
      <input
        id={props.id}
        type={props.type ?? 'text'}
        autoComplete={props.autoComplete}
        placeholder={props.placeholder}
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
      <div>
        <dt className={styles.key}>{label}</dt>
        <dd className={styles.value}>{value || <span className={styles.optional}>Not given</span>}</dd>
      </div>
      <button type="button" className={styles.edit} onClick={onEdit} aria-label={`Edit ${label.toLowerCase()}`}>
        Edit
      </button>
    </div>
  )
}
