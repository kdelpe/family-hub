import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useState } from 'react'
import { useNavigate } from 'react-router'

import { changePassword, endSession, onSessionEnded, sessionGeneration } from '../../api/auth'
import { ApiError } from '../../api/client'
import { PasswordInput } from '../../components/PasswordInput/PasswordInput'
import { PasswordStrength } from '../../components/PasswordStrength/PasswordStrength'
import { errorMessage } from '../../lib/errorMessage'
import { lengthRefusal, passwordRule } from '../../lib/passwordStrength'
import { passwordsDiffer, type SignInNotice } from '../../lib/signInNotice'
import { signInKey, useSignInBusy } from '../../lib/useSignOut'
import styles from '../MyProfile/MyProfile.module.css'
import sheet from './Account.module.css'

export function SignInCard({ email }: { email: string }) {
  const [changing, setChanging] = useState(false)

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
        </div>
        <div className={sheet.row}>
          <div>
            <h3 className={sheet.rowTitle}>Password</h3>
            <span className={sheet.rowText}>Set</span>
          </div>
          {changing ? (
            <PasswordForm email={email} onCancel={() => setChanging(false)} />
          ) : (
            <button
              type="button"
              aria-label="Change password"
              onClick={() => setChanging(true)}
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
          Current password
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
          New password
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
          Confirm new password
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
