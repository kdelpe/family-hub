import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'

import { changePassword, endSession, onSessionEnded, requestEmailChange, sameSession, sessionGeneration } from '../../api/auth'
import { ApiError } from '../../api/client'
import { PasswordInput } from '../../components/PasswordInput/PasswordInput'
import { PasswordStrength } from '../../components/PasswordStrength/PasswordStrength'
import { looksLikeEmail } from '../../lib/email'
import { errorMessage } from '../../lib/errorMessage'
import { lengthRefusal, passwordRule } from '../../lib/passwordStrength'
import { passwordsDiffer, type SignInNotice } from '../../lib/signInNotice'
import { signInKey, useSignInBusy } from '../../lib/useSignOut'
import styles from '../MyProfile/MyProfile.module.css'
import sheet from './Account.module.css'

// Each row shows what's set now; Change opens its form in the row, one at a time, so the page fits one screen.
export function SignInCard({ email }: { email: string }) {
  const [changing, setChanging] = useState<'email' | 'password' | null>(null)
  // The address the latest link went to, shown in the Email row until a newer request (sent or not) or leaving the page.
  const [sentTo, setSentTo] = useState<string | null>(null)
  // While either form is sending, neither can be swapped for the other: its answer must land on the form that sent.
  // Sign out doesn't wait for an email send; the server rechecks the session before storing the request.
  // Only this session's: a send left from someone signed out in this tab doesn't block the next person.
  const sending = useIsMutating({ mutationKey: emailChangeKey, predicate: (mutation) => sameSession(mutation.state.context as number | undefined) }) > 0
  const busy = useSignInBusy() || sending
  const emailButton = useRef<HTMLButtonElement>(null)
  const passwordButton = useRef<HTMLButtonElement>(null)
  // The Change button a closing form hands keyboard focus back to, once it's on screen again.
  const focusBack = useRef<'email' | 'password' | null>(null)
  useEffect(() => {
    if (focusBack.current) {
      ;(focusBack.current === 'email' ? emailButton : passwordButton).current?.focus()
      focusBack.current = null
    }
  }, [changing])
  const open = (form: 'email' | 'password') => !busy && setChanging(form)
  const close = (form: 'email' | 'password') => {
    focusBack.current = form
    setChanging(null)
  }

  return (
    <section aria-labelledby="mp-signin">
      <h2 id="mp-signin" className={sheet.groupLabel}>
        Sign-in
      </h2>
      <div className={sheet.sheet}>
        <div className={sheet.row}>
          <div>
            <h3 className={sheet.rowTitle}>Email</h3>
            <span className={sheet.rowText}>{email}</span>
          </div>
          {changing === 'email' ? (
            <EmailForm
              email={email}
              onCancel={() => close('email')}
              onSent={(to) => {
                close('email')
                setSentTo(to)
              }}
              onEarlierLinkVoided={() => setSentTo(null)}
            />
          ) : (
            <button
              ref={emailButton}
              type="button"
              aria-label="Change email"
              aria-disabled={busy || undefined}
              onClick={() => open('email')}
              className={sheet.rowAction}
            >
              Change ›
            </button>
          )}
          {/* Always there, so a screen reader announces the line when it's filled. */}
          <p role="status" className={sentTo ? `${sheet.rowStatus} ${sheet.rowText}` : 'visually-hidden'}>
            {sentTo && (
              <>
                We sent a link to <strong>{sentTo}</strong>. Open it and confirm within 24 hours. Until then, keep signing in with {email}.
              </>
            )}
          </p>
        </div>
        <div className={sheet.row}>
          <div>
            <h3 className={sheet.rowTitle}>Password</h3>
            <span className={sheet.rowText}>
              <span aria-hidden="true">••••••••</span>
              <span className="visually-hidden">Set</span>
            </span>
          </div>
          {changing === 'password' ? (
            <PasswordForm email={email} onCancel={() => close('password')} />
          ) : (
            <button
              ref={passwordButton}
              type="button"
              aria-label="Change password"
              aria-disabled={busy || undefined}
              onClick={() => open('password')}
              className={sheet.rowAction}
            >
              Change ›
            </button>
          )}
        </div>
      </div>
    </section>
  )
}

function PasswordForm({ email, onCancel }: { email: string; onCancel: () => void }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [differ, setDiffer] = useState(false)
  const [refusedHere, setRefusedHere] = useState<string | null>(null)
  // Checked here: an empty try would still use up one of the few the server allows.
  const [noCurrent, setNoCurrent] = useState(false)
  // Remounts the error each try, so the same refusal is announced again.
  const [attempt, setAttempt] = useState(0)
  // Into the form, so the keyboard isn't left on the button it replaced.
  useEffect(() => document.getElementById('mp-current')?.focus(), [])
  const signInBusy = useSignInBusy()
  const save = useMutation({
    mutationKey: signInKey,
    mutationFn: () => changePassword(current, next),
    onMutate: sessionGeneration,
    // Every session ended, this one too. Off this page first, so the shell isn't left to refetch with it.
    onSuccess: async () => {
      const notice: SignInNotice = { notice: 'changed', email }
      await navigate('/auth/login', { replace: true, state: notice })
      endSession(queryClient)
    },
    onError: onSessionEnded(queryClient),
  })

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (signInBusy) {
      return
    }
    setAttempt((n) => n + 1)
    const refused = lengthRefusal(next)
    setNoCurrent(current === '')
    setRefusedHere(refused)
    const mismatch = !refused && confirm !== next
    setDiffer(mismatch)
    if (current === '' || refused || mismatch) {
      save.reset()
      return
    }
    save.mutate()
  }

  const code = save.error instanceof ApiError ? save.error.code : null
  const wrongCurrent = code === 'wrong_password'
  const currentError = noCurrent ? 'Enter your current password.' : wrongCurrent ? 'That’s not your current password.' : null
  const newRule = passwordRule(refusedHere ?? code)
  const other = save.isError && !wrongCurrent && !newRule ? errorMessage(save.error) : null

  return (
    <form noValidate className={styles.passwordForm} onSubmit={onSubmit} aria-label="Change password">
      {/* For password managers, so the new password is filed under this email. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <div className={styles.field}>
        <label htmlFor="mp-current" className={styles.label}>
          Current Password
        </label>
        <PasswordInput
          id="mp-current"
          autoComplete="current-password"
          value={current}
          readOnly={save.isPending}
          onChange={(value) => {
            setCurrent(value)
            if (wrongCurrent) {
              save.reset()
            }
          }}
          invalid={currentError !== null}
          describedBy={currentError ? 'mp-current-error' : undefined}
        />
        {currentError && (
          <span key={attempt} id="mp-current-error" role="alert" className={styles.fieldError}>
            {currentError}
          </span>
        )}
      </div>
      <div className={styles.field}>
        <label htmlFor="mp-new" className={styles.label}>
          New Password
        </label>
        <PasswordInput
          id="mp-new"
          autoComplete="new-password"
          value={next}
          readOnly={save.isPending}
          onChange={(value) => {
            setNext(value)
            setDiffer(false)
          }}
          invalid={newRule !== null}
          describedBy={newRule ? 'mp-new-error' : undefined}
        />
        <PasswordStrength password={next} />
        {newRule && (
          <span key={attempt} id="mp-new-error" role="alert" className={styles.fieldError}>
            {newRule}
          </span>
        )}
      </div>
      <div className={styles.field}>
        <label htmlFor="mp-confirm" className={styles.label}>
          Confirm New Password
        </label>
        <PasswordInput
          id="mp-confirm"
          autoComplete="new-password"
          value={confirm}
          readOnly={save.isPending}
          onChange={(value) => {
            setConfirm(value)
            setDiffer(false)
          }}
          invalid={differ}
          describedBy={differ ? 'mp-confirm-error' : undefined}
        />
        {differ && (
          <span key={attempt} id="mp-confirm-error" role="alert" className={styles.fieldError}>
            {passwordsDiffer}
          </span>
        )}
      </div>
      <p className={styles.small}>You’ll be signed out everywhere, this device too, and sign in again with the new password.</p>
      {other && (
        <p role="alert" className={styles.formError}>
          {other}
        </p>
      )}
      <div className={styles.actions}>
        <button type="submit" aria-disabled={save.isPending || undefined} className={`pill ${styles.save}`}>
          Save
        </button>
        <button
          type="button"
          onClick={() => !save.isPending && onCancel()}
          aria-disabled={save.isPending || undefined}
          className={`pill ${styles.cancel}`}
        >
          Cancel
        </button>
      </div>
    </form>
  )
}

const emailChangeKey = ['email-change']

type Problem = { field: 'current' | 'next'; message: string }

// The server's refusals, by code, with the field each is about.
const refusals: Record<string, Problem> = {
  wrong_password: { field: 'current', message: 'That’s not your current password.' },
  invalid_email: { field: 'next', message: 'Enter an email like you@example.com.' },
  same_email: { field: 'next', message: 'That’s already your email.' },
  email_taken: { field: 'next', message: 'Another login already uses that email.' },
}

function EmailForm({
  email,
  onCancel,
  onSent,
  onEarlierLinkVoided,
}: {
  email: string
  onCancel: () => void
  onSent: (to: string) => void
  onEarlierLinkVoided: () => void
}) {
  const queryClient = useQueryClient()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [problem, setProblem] = useState<Problem | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => document.getElementById('mp-email-current')?.focus(), [])
  // A sign-out or password change in flight would end the session this asks with.
  const signInBusy = useSignInBusy()
  const save = useMutation({
    mutationKey: emailChangeKey,
    mutationFn: () => requestEmailChange(current, next.trim()),
    onMutate: sessionGeneration,
    onSuccess: () => onSent(next.trim()),
    onError: (error, variables, since) => {
      // The server stored this newer request before the send failed, so the link sent earlier no longer works.
      if (error instanceof ApiError && error.code === 'mail_failed') {
        onEarlierLinkVoided()
      }
      onSessionEnded(queryClient)(error, variables, since)
    },
  })

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (save.isPending || signInBusy) {
      return
    }
    setAttempt((n) => n + 1)
    // Checked here: an empty try would still use up one of the few the server allows.
    const found: Problem | null =
      current === '' ? { field: 'current', message: 'Enter your current password.' } : !looksLikeEmail(next) ? refusals.invalid_email! : null
    setProblem(found)
    if (found) {
      save.reset()
      return
    }
    save.mutate()
  }

  const code = save.error instanceof ApiError ? save.error.code : null
  const serverProblem = (code && refusals[code]) || null
  const shown = problem ?? serverProblem
  // Say what still holds: the sign-in email is unchanged, and an earlier link is void.
  const other = !save.isError || serverProblem
    ? null
    : code === 'mail_failed'
      ? `We couldn’t send the link. Your sign-in email is still ${email}. If you asked for a link before, it no longer works. Try again in a few minutes.`
      : errorMessage(save.error)

  return (
    <form noValidate className={styles.passwordForm} onSubmit={onSubmit} aria-label="Change email">
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <div className={styles.field}>
        <label htmlFor="mp-email-current" className={styles.label}>
          Current Password
        </label>
        <PasswordInput
          id="mp-email-current"
          autoComplete="current-password"
          value={current}
          readOnly={save.isPending}
          onChange={(value) => {
            setCurrent(value)
            setProblem(null)
            save.reset()
          }}
          invalid={shown?.field === 'current'}
          describedBy={shown?.field === 'current' ? 'mp-email-current-error' : undefined}
        />
        {shown?.field === 'current' && (
          <span key={attempt} id="mp-email-current-error" role="alert" className={styles.fieldError}>
            {shown.message}
          </span>
        )}
      </div>
      <div className={styles.field}>
        <label htmlFor="mp-email-new" className={styles.label}>
          New Email
        </label>
        <input
          id="mp-email-new"
          type="email"
          autoComplete="email"
          value={next}
          readOnly={save.isPending}
          onChange={(e) => {
            setNext(e.target.value)
            setProblem(null)
            save.reset()
          }}
          aria-invalid={shown?.field === 'next' || undefined}
          aria-describedby={shown?.field === 'next' ? 'mp-email-new-error' : undefined}
          className={styles.input}
        />
        {shown?.field === 'next' && (
          <span key={attempt} id="mp-email-new-error" role="alert" className={styles.fieldError}>
            {shown.message}
          </span>
        )}
      </div>
      <p className={styles.small}>We’ll send a link to the new email. Nothing changes until you open it and confirm.</p>
      {other && (
        <p role="alert" className={styles.formError}>
          {other}
        </p>
      )}
      <div className={styles.actions}>
        <button type="submit" aria-disabled={save.isPending || signInBusy || undefined} className={`pill ${styles.save}`}>
          {save.isPending ? 'Sending…' : 'Send link'}
        </button>
        <button
          type="button"
          onClick={() => !save.isPending && onCancel()}
          aria-disabled={save.isPending || undefined}
          className={`pill ${styles.cancel}`}
        >
          Cancel
        </button>
      </div>
    </form>
  )
}
