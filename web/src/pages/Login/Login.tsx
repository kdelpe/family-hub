import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'

import { login, startSession } from '../../api/auth'
import { ApiError } from '../../api/client'
import { PasswordInput } from '../../components/PasswordInput/PasswordInput'
import { errorMessage } from '../../lib/errorMessage'
import { signInNotice, signInNoticeText } from '../../lib/signInNotice'
import page from '../../styles/signInForm.module.css'
import styles from './Login.module.css'

export function Login() {
  const { state } = useLocation()
  const notice = signInNotice(state)
  const [email, setEmail] = useState(notice?.email ?? '')
  const [password, setPassword] = useState('')
  const navigate = useNavigate()
  const from = returnPath(state)
  const noticeShown = notice !== null
  // Their email is already filled in, so the cursor waits where they type next.
  useEffect(() => {
    if (noticeShown) {
      document.getElementById('si-pw')?.focus()
    }
  }, [noticeShown])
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

  return (
    <>
      <title>Sign in — Pluviose Family Hub</title>
      <main className={page.main}>
        <form className={page.form} onSubmit={onSubmit}>
          <h1 className={page.title}>Sign in</h1>
          {notice && (
            // Read out with the password box, where the cursor lands: a message already there on arrival isn't announced.
            <p id="si-notice" className={styles.notice}>
              {signInNoticeText[notice.notice]}
            </p>
          )}

          <div className={page.field}>
            <label htmlFor="si-email" className={page.label}>
              Email
            </label>
            <input
              id="si-email"
              type="email"
              autoComplete="email"
              required
              readOnly={signIn.isPending}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value)
                clearError()
              }}
              className={page.input}
            />
          </div>
          <div className={page.field}>
            <div className={styles.labelRow}>
              <label htmlFor="si-pw" className={page.label}>
                Password
              </label>
              <Link to="/auth/forgot" className={styles.small}>
                Forgot password?
              </Link>
            </div>
            <PasswordInput
              id="si-pw"
              autoComplete="current-password"
              describedBy={notice ? 'si-notice' : undefined}
              readOnly={signIn.isPending}
              value={password}
              onChange={(value) => {
                setPassword(value)
                clearError()
              }}
            />
          </div>

          {error && (
            <p role="alert" className={page.error}>
              {error}
            </p>
          )}

          <button type="submit" aria-disabled={signIn.isPending} className={`pill ${page.primary}`}>
            {signIn.isPending ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className={styles.requestAccess}>
          New to the family hub?{' '}
          <Link to="/auth/request-access" className={styles.strong}>
            Request access
          </Link>
        </p>
      </main>
    </>
  )
}

function loginErrorMessage(error: Error): string {
  if (error instanceof ApiError && error.status === 401) {
    return 'That email and password don’t match. Check them and try again, or use Forgot password.'
  }
  return errorMessage(error)
}

// Where the signed-in shell sent them from; only a path on this site, so a crafted link can't send them away.
function returnPath(state: unknown): string {
  const from = (state as { from?: unknown } | null)?.from
  return typeof from === 'string' && /^\/(?![/\\])/.test(from) ? from : '/'
}
