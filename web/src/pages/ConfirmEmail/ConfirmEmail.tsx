import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router'

import { confirmEmailChange, endSession, endSessionUnderPage } from '../../api/auth'
import { ApiError } from '../../api/client'
import { errorMessage } from '../../lib/errorMessage'
import type { SignInNotice } from '../../lib/signInNotice'
import { useLinkToken } from '../../lib/useLinkToken'
import page from '../../styles/sunsetPage.module.css'

export function ConfirmEmail() {
  // Keyed, so a newer link opened in the same tab starts fresh.
  const token = useLinkToken()
  return <ConfirmLink key={token} token={token} />
}

// The link sent to a new email (architecture §5, Change email). It asks first: mail scanners open every link in an
// email, and only a person's click may change the address.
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
  const confirm = useMutation({
    mutationFn: () => confirmEmailChange(token),
    // Every session ended, this one too. Off this page first while it's still shown, so nothing refetches with it;
    // if Back has already left it, the page now showing is reset instead.
    onSuccess: async ({ email }) => {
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

  const code = confirm.error instanceof ApiError ? confirm.error.code : null
  const taken = code === 'email_taken'
  const refused = code === 'invalid_token' || taken

  const broken = token === '' || refused
  // The heading takes focus and is read out once, also when Back lands on a link without its token.
  useEffect(() => {
    if (broken) {
      refusedHeading.current?.focus()
    }
  }, [broken])

  return (
    <>
      <title>Confirm your new email — Pluviose Family Hub</title>
      <main className={page.main}>
        {broken ? (
          <div className={page.message}>
            <h1 ref={refusedHeading} tabIndex={-1} className={page.title}>
              {taken ? 'Someone else uses that email now' : 'This link isn’t working'}
            </h1>
            <p className={page.lead}>
              {taken
                ? 'Your email stays the same. You can pick another one in Account settings.'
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
          <div className={page.message}>
            <h1 className={page.title}>Use this email to sign in?</h1>
            <p className={page.lead}>You’ll be signed out everywhere, and sign in again with this email and your same password.</p>
            {confirm.isError && (
              <p role="alert" className={page.error}>
                {errorMessage(confirm.error)}
              </p>
            )}
            <div className={page.actions}>
              {/* aria-disabled, not disabled: it keeps keyboard focus while confirming. */}
              <button
                type="button"
                aria-disabled={confirm.isPending || undefined}
                onClick={() => !confirm.isPending && confirm.mutate()}
                className={`pill ${page.go}`}
              >
                {confirm.isPending ? 'Confirming…' : 'Confirm my new email'}
              </button>
            </div>
          </div>
        )}
      </main>
    </>
  )
}
