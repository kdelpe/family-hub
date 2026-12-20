import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'

import { closeAccount, endSession, onSessionEnded, sameSession, sessionGeneration } from '../../api/auth'
import { ApiError } from '../../api/client'
import { ConfirmDialog } from '../../components/ConfirmDialog/ConfirmDialog'
import { PasswordInput } from '../../components/PasswordInput/PasswordInput'
import { errorMessage } from '../../lib/errorMessage'
import type { SignInNotice } from '../../lib/signInNotice'
import { signInKey, useSignInBusy } from '../../lib/useSignOut'
import styles from '../MyProfile/MyProfile.module.css'
import sheet from './Account.module.css'

export function CloseAccountCard({ email, linked }: { email: string; linked: boolean }) {
  const [open, setOpen] = useState(false)
  const busy = useSignInBusy()
  const button = useRef<HTMLButtonElement>(null)
  const focusBack = useRef(false)
  useEffect(() => {
    if (!open && focusBack.current) {
      button.current?.focus()
      focusBack.current = false
    }
  }, [open])

  return (
    <section aria-labelledby="ca-title" className={sheet.danger}>
      <h2 id="ca-title" className={sheet.groupLabel}>
        Close account
      </h2>
      <div className={sheet.sheet}>
        <div className={sheet.row}>
          <div>
            <h3 className={sheet.rowTitle}>Close my account</h3>
            <span className={sheet.rowText}>Your place in the family tree stays; your login is removed.</span>
          </div>
          {open ? (
            <CloseForm
              email={email}
              linked={linked}
              onCancel={() => {
                focusBack.current = true
                setOpen(false)
              }}
            />
          ) : (
            <button
              ref={button}
              type="button"
              aria-label="Close my account"
              aria-disabled={busy || undefined}
              onClick={() => !busy && setOpen(true)}
              className={sheet.rowAction}
            >
              Close ›
            </button>
          )}
        </div>
      </div>
    </section>
  )
}

function CloseForm({ email, linked, onCancel }: { email: string; linked: boolean; onCancel: () => void }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [current, setCurrent] = useState('')
  const [removeContacts, setRemoveContacts] = useState(false)
  const [noCurrent, setNoCurrent] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const submit = useRef<HTMLButtonElement>(null)
  useEffect(() => document.getElementById('ca-current')?.focus(), [])
  const signInBusy = useSignInBusy()
  const close = useMutation({
    mutationKey: signInKey,
    mutationFn: () => closeAccount(current, removeContacts),
    onMutate: sessionGeneration,
    // The login is gone. Off this page first, so the shell isn't left to refetch as nobody. Someone signed in
    // from another tab meanwhile has the page and the data now, so a late answer leaves them alone.
    onSuccess: async (_data, _variables, since) => {
      if (!sameSession(since)) {
        return
      }
      const notice: SignInNotice = { notice: 'closed', email: '' }
      await navigate('/auth/login', { replace: true, state: notice })
      if (sameSession(since)) {
        endSession(queryClient)
      }
    },
    onError: (error, variables, since) => {
      setConfirming(false)
      setAttempt((n) => n + 1)
      onSessionEnded(queryClient)(error, variables, since)
    },
  })

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (close.isPending || signInBusy) {
      return
    }
    setAttempt((n) => n + 1)
    // Checked here: an empty try would still use up one of the few the server allows.
    setNoCurrent(current === '')
    close.reset()
    if (current !== '') {
      setConfirming(true)
    }
  }

  const code = close.error instanceof ApiError ? close.error.code : null
  const currentError = noCurrent ? 'Enter your current password.' : code === 'wrong_password' ? 'That’s not your current password.' : null
  const other = !close.isError || code === 'wrong_password'
    ? null
    : code === 'last_admin'
      ? 'You’re the only admin who can sign in. Make someone else an admin in Members & invites first, then close your account.'
      : errorMessage(close.error)

  return (
    <form noValidate className={styles.passwordForm} onSubmit={onSubmit} aria-label="Close my account">
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <div className={styles.field}>
        <label htmlFor="ca-current" className={styles.label}>
          Current Password
        </label>
        <PasswordInput
          id="ca-current"
          autoComplete="current-password"
          value={current}
          readOnly={close.isPending}
          onChange={(value) => {
            setCurrent(value)
            setNoCurrent(false)
            close.reset()
          }}
          invalid={currentError !== null}
          describedBy={currentError ? 'ca-current-error' : undefined}
        />
        {currentError && (
          <span key={attempt} id="ca-current-error" role="alert" className={styles.fieldError}>
            {currentError}
          </span>
        )}
      </div>
      {linked && (
        <label className={sheet.keepOrRemove}>
          <input type="checkbox" checked={removeContacts} disabled={close.isPending} onChange={(e) => setRemoveContacts(e.target.checked)} />
          <span>
            <b>Also remove my contact details</b>
            <small>Your phone numbers, addresses and social accounts. Otherwise they stay, private as you set them.</small>
          </span>
        </label>
      )}
      <p className={styles.small}>You’ll be signed out everywhere. To come back, ask an admin to invite you again.</p>
      {other && (
        <p key={attempt} role="alert" className={styles.formError}>
          {other}
        </p>
      )}
      <div className={styles.actions}>
        <button ref={submit} type="submit" aria-disabled={close.isPending || signInBusy || undefined} className={`pill ${styles.save} ${sheet.dangerButton}`}>
          Close my account
        </button>
        <button
          type="button"
          onClick={() => !close.isPending && onCancel()}
          aria-disabled={close.isPending || undefined}
          className={`pill ${styles.cancel}`}
        >
          Cancel
        </button>
      </div>
      <ConfirmDialog
        open={confirming}
        question="Close your account?"
        note={
          removeContacts
            ? 'Your login and contact details are removed. Your place in the family tree stays.'
            : 'Your login is removed. Your place in the family tree stays.'
        }
        yes={close.isPending ? 'Closing…' : 'Yes, close it'}
        no="Keep my account"
        busy={close.isPending}
        danger
        onYes={() => close.mutate()}
        onCancel={() => setConfirming(false)}
        focusAfterClose={() => submit.current}
      />
    </form>
  )
}
