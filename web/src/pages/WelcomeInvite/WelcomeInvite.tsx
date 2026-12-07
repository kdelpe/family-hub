import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'

import { authKeys, endSession, type LinkPreview, previewLink, setPassword } from '../../api/auth'
import { ApiError } from '../../api/client'
import { PasswordInput } from '../../components/PasswordInput/PasswordInput'
import { PasswordStrength } from '../../components/PasswordStrength/PasswordStrength'
import { errorMessage } from '../../lib/errorMessage'
import { lengthRefusal, passwordRule } from '../../lib/passwordStrength'
import { passwordsDiffer, type SignInNotice } from '../../lib/signInNotice'
import page from '../../styles/signInForm.module.css'
import styles from './WelcomeInvite.module.css'

const passwordErrorId = 'wi-pw-error'
const confirmErrorId = 'wi-confirm-error'

// The token rides in the URL fragment (#t=…), so it never reaches server logs or a Referer header.
function tokenFrom(hash: string): string {
  return new URLSearchParams(hash.slice(1)).get('t') ?? ''
}

export function WelcomeInvite() {
  const { hash, pathname, search, state } = useLocation()
  const navigate = useNavigate()
  const [token, setToken] = useState(() => tokenFrom(hash))
  const linkInAddress = tokenFrom(hash)
  const tokenRemovedHere = (state as { tokenRead?: boolean } | null)?.tokenRead === true
  // The page stays mounted when only the fragment changes: a pasted new link, or a bare address, replaces the token.
  if (linkInAddress !== token && (linkInAddress !== '' || !tokenRemovedHere)) {
    setToken(linkInAddress)
  }
  // Off the address bar and this tab's Back button. The browser's history list has already recorded it.
  useEffect(() => {
    if (hash !== '') {
      void navigate({ pathname, search }, { replace: true, state: { tokenRead: true } })
    }
  }, [hash, pathname, search, navigate])
  const preview = useQuery({
    queryKey: authKeys.preview(token),
    queryFn: ({ signal }) => previewLink(token, { signal }),
    enabled: token !== '',
    staleTime: Infinity,
    // An errored query counts as stale; without these a dead link is re-sent to a rate-limited endpoint on every tab switch.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  const linkBroken = token === '' || (preview.error instanceof ApiError && preview.error.code === 'invalid_token')

  return (
    <main className={page.main}>
      {linkBroken ? (
        <BrokenLink tokenMissing={token === ''} />
      ) : preview.isError ? (
        <div className={page.form}>
          <PageTitle>Welcome</PageTitle>
          <h1 className={page.title}>Welcome</h1>
          <p role="alert" className={page.error}>
            {errorMessage(preview.error)}
          </p>
          <button
            type="button"
            aria-disabled={preview.isFetching}
            onClick={() => {
              if (!preview.isFetching) {
                void preview.refetch()
              }
            }}
            className={`pill ${page.primary}`}
          >
            {preview.isFetching ? 'Trying…' : 'Try again'}
          </button>
        </div>
      ) : preview.data ? (
        <SetPassword key={token} token={token} link={preview.data} />
      ) : (
        <PageTitle>Welcome</PageTitle>
      )}
    </main>
  )
}

// Each view names the tab itself, so the title follows when a submit turns the form into BrokenLink.
function PageTitle({ children }: { children: string }) {
  return <title>{`${children} — Pluviose Family Hub`}</title>
}

function SetPassword({ token, link }: { token: string; link: LinkPreview }) {
  const invite = link.purpose === 'invite'
  const [password, setPasswordValue] = useState('')
  const [confirm, setConfirm] = useState('')
  const [refusedHere, setRefusedHere] = useState<{ code: string; attempt: number } | null>(null)
  const [differ, setDiffer] = useState(0)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const save = useMutation({
    mutationFn: () => setPassword(token, password),
    // The server signed this browser out, whoever was signed in on it.
    onSuccess: async () => {
      const notice: SignInNotice = invite
        ? { notice: 'invite', email: link.invitee_email }
        : { notice: 'reset', email: link.invitee_email }
      await navigate('/auth/login', { replace: true, state: notice })
      endSession(queryClient)
    },
  })

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (save.isPending) {
      return
    }
    const refused = lengthRefusal(password)
    if (refused) {
      setRefusedHere({ code: refused, attempt: (refusedHere?.attempt ?? 0) + 1 })
      return
    }
    if (confirm !== password) {
      setDiffer((n) => n + 1)
      document.getElementById('wi-confirm')?.focus()
      return
    }
    save.mutate()
  }

  const errorCode = save.error instanceof ApiError ? save.error.code : null
  if (errorCode === 'invalid_token') {
    return <BrokenLink focusHeading />
  }
  const fieldError = passwordRule(refusedHere?.code ?? errorCode)
  const otherError = save.isError && !fieldError ? errorMessage(save.error) : null
  const firstName = link.invitee_first_name

  return (
    // noValidate: an empty field gets the plain-language error under it, not the browser's bubble.
    <form noValidate className={page.form} onSubmit={onSubmit}>
      <PageTitle>{invite ? 'Welcome' : 'Choose a new password'}</PageTitle>
      {/* For password managers, so the saved password is filed under this email. */}
      <input type="email" name="username" autoComplete="username" value={link.invitee_email} readOnly hidden />
      {invite && link.from_name && (
        <div className={styles.from}>
          <span aria-hidden="true" className={styles.avatar}>
            {initials(link.from_name)}
          </span>
          <span className={styles.fromText}>
            <strong>{link.from_name}</strong> invited you to the family hub.
          </span>
        </div>
      )}
      <div className={page.heading}>
        <h1 className={page.title}>
          {invite ? (firstName ? `Welcome to the family, ${firstName}` : 'Welcome to the family') : 'Choose a new password'}
        </h1>
        <span className={styles.intro}>
          {invite ? 'Choose a password to finish setting up your account for ' : 'Choose a new password for '}
          <strong className={styles.email}>{link.invitee_email}</strong>.
        </span>
      </div>

      <div className={page.field}>
        <label htmlFor="wi-pw" className={page.label}>
          New password
        </label>
        <PasswordInput
          id="wi-pw"
          autoComplete="new-password"
          initiallyShown
          readOnly={save.isPending}
          value={password}
          onChange={(value) => {
            setPasswordValue(value)
            setRefusedHere(null)
            setDiffer(0)
            if (save.isError) {
              save.reset()
            }
          }}
          describedBy={fieldError ? passwordErrorId : undefined}
          invalid={fieldError !== null}
        />
        <PasswordStrength password={password} />
        {fieldError && (
          // Keyed by attempt: a new node is announced again when the same refusal repeats.
          <span key={refusedHere?.attempt} id={passwordErrorId} role="alert" className={styles.fieldError}>
            {fieldError}
          </span>
        )}
      </div>

      <div className={page.field}>
        <label htmlFor="wi-confirm" className={page.label}>
          Confirm password
        </label>
        <PasswordInput
          id="wi-confirm"
          autoComplete="new-password"
          initiallyShown
          readOnly={save.isPending}
          value={confirm}
          onChange={(value) => {
            setConfirm(value)
            setDiffer(0)
            if (save.isError) {
              save.reset()
            }
          }}
          describedBy={differ ? confirmErrorId : undefined}
          invalid={differ > 0}
        />
        {differ > 0 && (
          <span key={differ} id={confirmErrorId} role="alert" className={styles.fieldError}>
            {passwordsDiffer}
          </span>
        )}
      </div>

      {otherError && (
        <p role="alert" className={page.error}>
          {otherError}
        </p>
      )}

      {/* aria-disabled, not disabled: it keeps keyboard focus while saving. */}
      <button type="submit" aria-disabled={save.isPending} className={`pill ${page.primary}`}>
        {save.isPending ? 'Saving…' : 'Save password'}
      </button>

      <span className={styles.note}>
        This link works for {invite ? '7 days' : '30 minutes'}. Not {invite && firstName ? firstName : 'you'}?{' '}
        <Link to="/auth/login">Go to sign in</Link>
      </span>
    </form>
  )
}

// focusHeading: when it replaces the form after a submit, so focus doesn't fall back to the page.
// tokenMissing: the page was reloaded (the token is dropped from the URL once read) or opened bare.
function BrokenLink({ focusHeading = false, tokenMissing = false }: { focusHeading?: boolean; tokenMissing?: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (focusHeading) {
      heading.current?.focus()
    }
  }, [focusHeading])
  return (
    <div className={page.form}>
      <PageTitle>This link doesn’t work anymore</PageTitle>
      <div className={page.heading}>
        <h1 ref={heading} tabIndex={-1} className={page.title}>
          This link doesn’t work anymore
        </h1>
        <span className={styles.intro}>
          {tokenMissing ? 'Open it again from your email.' : 'It may have expired or already been used.'}
        </span>
      </div>
      <p className={styles.text}>
        Invitation: ask an admin for a new one.
        <br />
        Password reset: request a new link.
      </p>
      <Link to="/auth/forgot" className={`pill ${page.primary}`}>
        Get a new reset link
      </Link>
      <span className={styles.note}>
        <Link to="/auth/login">Go to sign in</Link>
      </span>
    </div>
  )
}

function initials(name: string): string {
  const words = name.normalize('NFC').trim().split(/\s+/)
  // By code point, so a name starting with an astral character isn't cut in half.
  const initial = (word: string | undefined) => (word ? ([...word][0] ?? '') : '')
  const first = initial(words[0])
  const last = words.length > 1 ? initial(words[words.length - 1]) : ''
  return (first + last).toUpperCase()
}
