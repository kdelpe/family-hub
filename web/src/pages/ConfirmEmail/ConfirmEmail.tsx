import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'

import { authKeys, confirmEmailChange, endSession, endSessionUnderPage, me, sameSession, sessionGeneration, type User } from '../../api/auth'
import { ApiError } from '../../api/client'
import { PasswordInput } from '../../components/PasswordInput/PasswordInput'
import { errorMessage } from '../../lib/errorMessage'
import type { SignInNotice } from '../../lib/signInNotice'
import { useLinkToken } from '../../lib/useLinkToken'
import page from '../../styles/sunsetPage.module.css'

export function ConfirmEmail() {
  // Keyed, so a newer link opened in the same tab starts fresh.
  const token = useLinkToken()
  return <ConfirmLink key={token} token={token} />
}

// The link sent to a new email (§5, Change email). It waits for a click, as mail scanners open every link, and asks
// for the current password, so whoever got a mistyped link can't take the login.
function ConfirmLink({ token }: { token: string }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  // False once a newer link has replaced this one on the page.
  const shown = useRef(true)
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
    }
  }, [])
  const [password, setPassword] = useState('')
  // Checked here: an empty try would still use up one of the few the link allows.
  const [noPassword, setNoPassword] = useState(false)
  // Remounts the error each try, so the same refusal is announced again.
  const [attempt, setAttempt] = useState(0)
  // Set when the page stays: someone else is signed in here (a shared computer), or it can't tell who is.
  const [stayed, setStayed] = useState<'someone' | 'unsure' | null>(null)
  const confirm = useMutation({
    mutationFn: () => confirmEmailChange(token, password),
    // Every session of that login ended, this browser's too. Off this page first while it's still shown, so nothing
    // refetches with it; if Back has already left it, the page now showing is reset instead.
    onSuccess: async ({ email }) => {
      const since = sessionGeneration()
      // That login's sessions are gone, so anyone still signed in here is someone else. Only a clear 401 means nobody.
      const here = await me().then(
        (user) => {
          // Another account than this tab knew (a missed sign-in elsewhere): what it fetched isn't theirs.
          const known = queryClient.getQueryData<User>(authKeys.me)
          if (known && known.id !== user.id) {
            endSessionUnderPage(queryClient)
          }
          return 'someone' as const
        },
        (error: unknown) => (error instanceof ApiError && error.status === 401 ? ('nobody' as const) : ('unsure' as const)),
      )
      // Another tab signed someone in meanwhile: this answer is stale, so it's only said to be done.
      if (!sameSession(since)) {
        if (shown.current) {
          setStayed('unsure')
        }
        return
      }
      if (here !== 'nobody') {
        // Unsure: what was fetched here may be that login's, so it's read again; the cookie and page stay.
        if (here === 'unsure') {
          endSessionUnderPage(queryClient)
        }
        if (shown.current) {
          setStayed(here)
        }
        return
      }
      if (!shown.current) {
        endSessionUnderPage(queryClient)
        return
      }
      try {
        const notice: SignInNotice = { notice: 'email', email }
        await navigate('/auth/login', { replace: true, state: notice })
      } finally {
        endSession(queryClient)
      }
    },
  })
  const refusedHeading = useRef<HTMLHeadingElement>(null)
  const doneHeading = useRef<HTMLHeadingElement>(null)

  const code = confirm.error instanceof ApiError ? confirm.error.code : null
  const taken = code === 'email_taken'
  const locked = code === 'link_locked'
  const refused = code === 'invalid_token' || taken || locked

  const wrongPassword = code === 'wrong_password'
  const fieldError = noPassword ? 'Enter your current password.' : wrongPassword ? 'That’s not your current password.' : null
  const otherError = confirm.isError && !refused && !wrongPassword ? errorMessage(confirm.error) : null
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (confirm.isPending) {
      return
    }
    setAttempt((n) => n + 1)
    if (password === '') {
      setNoPassword(true)
      return
    }
    confirm.mutate()
  }

  const broken = token === '' || refused
  const doneStaying = confirm.isSuccess && stayed !== null
  // The heading takes focus and is read out once, also when Back lands on a link without its token.
  useEffect(() => {
    if (broken) {
      refusedHeading.current?.focus()
    }
  }, [broken])
  // The button it replaced had focus.
  useEffect(() => {
    if (doneStaying) {
      doneHeading.current?.focus()
    }
  }, [doneStaying])

  return (
    <>
      <title>Confirm your new email — Pluviose Family Hub</title>
      <main className={page.main}>
        {doneStaying ? (
          <div className={page.message}>
            <h1 ref={doneHeading} tabIndex={-1} className={page.title}>
              Your email is changed
            </h1>
            <p role="status" className={page.lead}>
              From now on, sign in with {confirm.data.email}.
              {stayed === 'someone' && ' Whoever is signed in on this browser stays signed in.'}
            </p>
          </div>
        ) : broken ? (
          <div className={page.message}>
            <h1 ref={refusedHeading} tabIndex={-1} className={page.title}>
              {taken ? 'Someone else uses that email now' : 'This link isn’t working'}
            </h1>
            <p className={page.lead}>
              {taken
                ? 'Your email stays the same. You can pick another one in Account settings.'
                : locked
                  ? 'Too many wrong passwords, so it stopped working. Your email stays the same. You can ask for a new link in Account settings.'
                  : token === ''
                  ? 'Open it again from your email.'
                  : 'It may be used, too old, or replaced by a newer one. You can ask for a new link in Account settings.'}
            </p>
            <div className={page.actions}>
              <Link to="/account" className={`pill ${page.go}`}>
                Go to Account settings
              </Link>
            </div>
          </div>
        ) : (
          <form noValidate aria-labelledby="ce-title" className={page.message} onSubmit={onSubmit}>
            <h1 id="ce-title" className={page.title}>
              Use this email to sign in?
            </h1>
            <p className={page.lead}>You’ll be signed out everywhere, and sign in again with this email and your same password.</p>
            <div className={page.field}>
              <label htmlFor="ce-current" className={page.label}>
                Current password
              </label>
              <PasswordInput
                id="ce-current"
                autoComplete="current-password"
                readOnly={confirm.isPending}
                value={password}
                onChange={(value) => {
                  setPassword(value)
                  setNoPassword(false)
                  if (confirm.isError) {
                    confirm.reset()
                  }
                }}
                describedBy={fieldError ? 'ce-current-error' : undefined}
                invalid={fieldError !== null}
                className={page.passwordBox}
              />
              {fieldError && (
                <span key={attempt} id="ce-current-error" role="alert" className={page.fieldError}>
                  {fieldError}
                </span>
              )}
            </div>
            {otherError && (
              <p role="alert" className={page.error}>
                {otherError}
              </p>
            )}
            <div className={page.actions}>
              {/* aria-disabled, not disabled: it keeps keyboard focus while confirming. */}
              <button type="submit" aria-disabled={confirm.isPending || undefined} className={`pill ${page.go}`}>
                {confirm.isPending ? 'Confirming…' : 'Confirm my new email'}
              </button>
            </div>
          </form>
        )}
      </main>
    </>
  )
}
