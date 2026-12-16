import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'

import { confirmEmailChange, endSession } from '../../api/auth'
import { ApiError } from '../../api/client'
import { errorMessage } from '../../lib/errorMessage'
import type { SignInNotice } from '../../lib/signInNotice'
import page from '../../styles/sunsetPage.module.css'

// The link sent to a new email (architecture §5, Change email). It asks first: mail scanners open every link in an
// email, and only a person's click may change the address.
function tokenFrom(hash: string): string {
  return new URLSearchParams(hash.slice(1)).get('t') ?? ''
}

export function ConfirmEmail() {
  const { hash, pathname, search, state } = useLocation()
  const navigate = useNavigate()
  // In the fragment, so it never reaches a server log; kept here once it's off the address bar.
  const [token, setToken] = useState(() => tokenFrom(hash))
  const linkInAddress = tokenFrom(hash)
  const tokenRemovedHere = (state as { tokenRead?: boolean } | null)?.tokenRead === true
  // The page stays mounted when only the fragment changes: a newer link replaces the token.
  if (linkInAddress !== token && (linkInAddress !== '' || !tokenRemovedHere)) {
    setToken(linkInAddress)
  }
  // Off the address bar and this tab's Back button, as on Welcome.
  useEffect(() => {
    if (hash !== '') {
      void navigate({ pathname, search }, { replace: true, state: { tokenRead: true } })
    }
  }, [hash, pathname, search, navigate])
  // Keyed, so each link starts fresh.
  return <ConfirmLink key={token} token={token} />
}

function ConfirmLink({ token }: { token: string }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const confirm = useMutation({
    mutationFn: () => confirmEmailChange(token),
    // Every session ended, this one too, even if another link has replaced this one on the page.
    onSuccess: () => endSession(queryClient),
  })
  // Only while this link is still the one on the page: the Sign in page says why and fills in the new email.
  const submit = () =>
    confirm.mutate(undefined, {
      onSuccess: ({ email }) => {
        const notice: SignInNotice = { notice: 'email', email }
        void navigate('/auth/login', { replace: true, state: notice })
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
                onClick={() => !confirm.isPending && submit()}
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
