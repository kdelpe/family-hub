import { useMutation } from '@tanstack/react-query'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'

import { forgotPassword } from '../../api/auth'
import { errorMessage } from '../../lib/errorMessage'
import page from '../../styles/sunsetPage.module.css'

export function ForgotPassword() {
  const [email, setEmail] = useState('')
  const send = useMutation({ mutationFn: () => forgotPassword(email) })
  const sentHeading = useRef<HTMLHeadingElement>(null)

  // The focused button goes away with the form; the heading takes focus, so keyboard users land on the result.
  useEffect(() => {
    if (send.isSuccess) {
      sentHeading.current?.focus()
    }
  }, [send.isSuccess])

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!send.isPending) {
      send.mutate()
    }
  }

  return (
    <>
      <title>Forgot password — Pluviose Family Hub</title>
      <main className={page.main}>
        {send.isSuccess ? (
          <div role="status" className={page.message}>
            <span aria-hidden="true" className={page.badge}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
                <path d="M3 6 H21 V18 H3 Z M3 6 L12 13 L21 6" />
              </svg>
            </span>
            <h1 ref={sentHeading} tabIndex={-1} className={page.title}>
              Check your email
            </h1>
            <p className={page.lead}>If that email is on our family list, a reset link is on its way. It works for 30 minutes.</p>
            <p className={page.sub}>Nothing after a few minutes? Check your spam folder, or ask an admin to send you a new link.</p>
            <div className={page.actions}>
              <Link to="/auth/login" className={`pill ${page.ghost}`}>
                Back to sign in
              </Link>
            </div>
          </div>
        ) : (
          <form aria-labelledby="fp-title" className={page.stack} onSubmit={onSubmit}>
            <h1 id="fp-title" className={page.title}>
              Forgot your password?
            </h1>
            <div className={page.field}>
              <label htmlFor="fp-email" className={page.label}>
                Email
              </label>
              <input
                id="fp-email"
                type="email"
                autoComplete="email"
                required
                // Locked while sending, so a corrected typo can't be silently left unsent.
                readOnly={send.isPending}
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value)
                  if (send.isError) {
                    send.reset()
                  }
                }}
                className={page.input}
              />
            </div>
            {send.isError && (
              <p role="alert" className={page.error}>
                {errorMessage(send.error)}
              </p>
            )}
            <div className={page.actions}>
              <Link to="/auth/login" className={`pill ${page.ghost}`}>
                Back
              </Link>
              {/* aria-disabled, not disabled: it keeps keyboard focus while sending. */}
              <button type="submit" aria-disabled={send.isPending} className={`pill ${page.go}`}>
                {send.isPending ? 'Sending…' : 'Send me a reset link'}
              </button>
            </div>
          </form>
        )}
      </main>
    </>
  )
}
