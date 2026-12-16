import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'

import { confirmEmailChange, endSession } from '../../api/auth'
import { ApiError } from '../../api/client'
import { errorMessage } from '../../lib/errorMessage'
import type { SignInNotice } from '../../lib/signInNotice'
import page from '../../styles/sunsetPage.module.css'

// The link sent to a new email (architecture §5, Change email). It asks first: mail scanners open every link in an
// email, and only a person's click may change the address.
export function ConfirmEmail() {
  const { hash } = useLocation()
  // In the fragment, so it never reaches a server log.
  const token = hash.startsWith('#t=') ? hash.slice(3) : ''
  // Keyed: the router keeps this page mounted when only the fragment changes, and each link starts fresh.
  return <ConfirmLink key={token} token={token} />
}

function ConfirmLink({ token }: { token: string }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const confirm = useMutation({
    mutationFn: () => confirmEmailChange(token),
    // Every session ended, this one too; the Sign in page says why and fills in the new email.
    onSuccess: async ({ email }) => {
      const notice: SignInNotice = { notice: 'email', email }
      await navigate('/auth/login', { replace: true, state: notice })
      endSession(queryClient)
    },
  })
  const refusedHeading = useRef<HTMLHeadingElement>(null)

  const code = confirm.error instanceof ApiError ? confirm.error.code : null
  const invalid = token === '' || code === 'invalid_token'
  const taken = code === 'email_taken'

  useEffect(() => {
    if (code === 'invalid_token' || taken) {
      refusedHeading.current?.focus()
    }
  }, [code, taken])

  return (
    <>
      <title>Confirm your new email — Pluviose Family Hub</title>
      <main className={page.main}>
        {invalid || taken ? (
          <div role={confirm.isError ? 'alert' : undefined} className={page.message}>
            <h1 ref={refusedHeading} tabIndex={-1} className={page.title}>
              {taken ? 'Someone else uses that email now' : 'This link isn’t working'}
            </h1>
            <p className={page.lead}>
              {taken
                ? 'Your email stays the same. You can pick another one in Account settings.'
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
