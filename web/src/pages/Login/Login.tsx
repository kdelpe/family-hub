import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'

import { login, startSession } from '../../api/auth'
import { ApiError } from '../../api/client'
import { PasswordInput } from '../../components/PasswordInput/PasswordInput'
import { errorMessage } from '../../lib/errorMessage'
import { signInNotice, signInNoticeText } from '../../lib/signInNotice'
import { Welcome } from '../../components/PortMargot/Welcome'
import styles from './Login.module.css'

export function Login() {
  const { state } = useLocation()
  const notice = signInNotice(state)
  const [email, setEmail] = useState(notice?.email ?? '')
  const [password, setPassword] = useState('')
  const navigate = useNavigate()
  const from = returnPath(state)
  const [open, setOpen] = useState(Boolean(notice))
  const trigger = useRef<HTMLButtonElement>(null)
  const returning = useRef(false)

  useLayoutEffect(() => {
    if (open) {
      document.getElementById(notice?.email ? 'si-pw' : 'si-email')?.focus()
    } else if (returning.current) {
      trigger.current?.focus()
    }
  }, [open, notice?.email])

  const queryClient = useQueryClient()
  const signIn = useMutation({
    mutationFn: () => login(email, password),
    // The answer is who's signed in, so the shell needn't ask again.
    onSuccess: ({ first_sign_in, ...user }) => {
      startSession(queryClient, user)
      void navigate(first_sign_in ? '/setup' : from, { replace: true })
    },
  })

  // Only a shown error: resetting a pending sign-in would detach it, re-enabling the button and losing its answer.
  const clearError = () => {
    if (signIn.isError) {
      signIn.reset()
    }
  }

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    // The button is aria-disabled, not disabled, so it keeps keyboard focus; this does its job.
    if (signIn.isPending) {
      return
    }
    signIn.mutate()
  }

  const error = signIn.error ? loginErrorMessage(signIn.error) : null

  const close = () => {
    if (signIn.isPending) return
    setPassword('')
    clearError()
    returning.current = true
    setOpen(false)
  }

  return (
    <>
      <title>Sign in — Pluviose Family Hub</title>
      <main className={styles.main}>
        {!open ? (
          <div className={styles.scene}>
            <Welcome />
            <div className={styles.actions}>
              <button type="button" className={styles.enter} ref={trigger} onClick={() => setOpen(true)}>
                Sign in
              </button>
              <Link to="/auth/request-access" className={styles.request}>
                Request access <span aria-hidden="true">↗</span>
              </Link>
            </div>
          </div>
        ) : (
          <div className={styles.panel} onKeyDown={(event) => {
            if (event.key === 'Escape') close()
          }}>
            <div className={styles.heading}>
              <h1>Sign in</h1>
              <button type="button" disabled={signIn.isPending} onClick={close}>
                <span aria-hidden="true">← </span>Back
              </button>
            </div>
            {notice && (
              // Read out with the password box, where the cursor lands: a message already there on arrival isn't announced.
              <p id="si-notice" className={styles.notice}>
                {signInNoticeText[notice.notice]}
              </p>
            )}

            <form aria-label="Sign in" className={styles.form} onSubmit={onSubmit}>
              <div className={styles.fields}>
                <label htmlFor="si-email" className="visually-hidden">
                  Email
                </label>
                <input
                  id="si-email"
                  type="email"
                  autoComplete="email"
                  placeholder="Email"
                  required
                  readOnly={signIn.isPending}
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value)
                    clearError()
                  }}
                  className={styles.field}
                />
                <label htmlFor="si-pw" className="visually-hidden">
                  Password
                </label>
                <PasswordInput
                  id="si-pw"
                  autoComplete="current-password"
                  placeholder="Password"
                  describedBy={notice ? 'si-notice' : undefined}
                  readOnly={signIn.isPending}
                  value={password}
                  onChange={(value) => {
                    setPassword(value)
                    clearError()
                  }}
                  className={styles.passwordBox}
                />
              </div>

              {error && (
                <p role="alert" className={styles.error}>
                  {error}
                </p>
              )}

              <button type="submit" aria-disabled={signIn.isPending} className={`pill ${styles.go}`}>
                {signIn.isPending ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
            <div className={styles.links}>
              <Link to="/auth/forgot">Forgot your password?</Link>
            </div>
          </div>
        )}
      </main>
    </>
  )
}

function loginErrorMessage(error: Error): string {
  if (error instanceof ApiError && error.status === 401) {
    return 'That email and password don’t match. Check them and try again, or use “Forgot your password?”.'
  }
  return errorMessage(error)
}

// Where the signed-in shell sent them from; only a path on this site, so a crafted link can't send them away.
function returnPath(state: unknown): string {
  const from = (state as { from?: unknown } | null)?.from
  return typeof from === 'string' && /^\/(?![/\\])/.test(from) ? from : '/'
}
