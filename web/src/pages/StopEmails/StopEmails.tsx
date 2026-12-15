import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { Link, useSearchParams } from 'react-router'

import { ApiError } from '../../api/client'
import { emailKeys, stopReminderEmails } from '../../api/emails'
import { errorMessage } from '../../lib/errorMessage'
import page from '../../styles/sunsetPage.module.css'

// The reminder email's stop link (architecture §5.3). It asks first: mail scanners open every link in an email,
// and only a person's click may turn the email off.
export function StopEmails() {
  const [params] = useSearchParams()
  // Only the token: a mail client may take the comma after the link in the email as part of it.
  const token = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(params.get('t') ?? '')?.[0] ?? ''
  const queryClient = useQueryClient()
  const stop = useMutation({
    mutationFn: () => stopReminderEmails(token),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: emailKeys.all }),
  })
  const resultHeading = useRef<HTMLHeadingElement>(null)

  const invalid = token === '' || (stop.error instanceof ApiError && stop.error.status === 404)
  const refused = stop.isError && invalid

  // The focused button goes away; the heading takes focus, so keyboard and screen reader users land on the result.
  useEffect(() => {
    if (stop.isSuccess || refused) {
      resultHeading.current?.focus()
    }
  }, [stop.isSuccess, refused])

  return (
    <>
      <title>Reminder emails — Pluviose Family Hub</title>
      <main className={page.main}>
        {stop.isSuccess ? (
          <div role="status" className={page.message}>
            <h1 ref={resultHeading} tabIndex={-1} className={page.title}>
              You won’t get reminder emails anymore
            </h1>
            <p className={page.lead}>Changed your mind? Turn Reminder emails back on in My profile.</p>
            <div className={page.actions}>
              <Link to="/profile" className={`pill ${page.go}`}>
                Go to my profile
              </Link>
            </div>
          </div>
        ) : invalid ? (
          <div role={refused ? 'alert' : undefined} className={page.message}>
            <h1 ref={resultHeading} tabIndex={-1} className={page.title}>
              This stop link isn’t working
            </h1>
            <p className={page.lead}>You can turn Reminder emails off in My profile instead.</p>
            <div className={page.actions}>
              <Link to="/profile" className={`pill ${page.go}`}>
                Go to my profile
              </Link>
            </div>
          </div>
        ) : (
          <div className={page.message}>
            <h1 className={page.title}>Stop reminder emails?</h1>
            <p className={page.lead}>You won’t get the morning reminder email anymore.</p>
            {stop.isError && (
              <p role="alert" className={page.error}>
                {errorMessage(stop.error)}
              </p>
            )}
            <div className={page.actions}>
              <Link to="/" className={`pill ${page.ghost}`}>
                Keep them
              </Link>
              {/* aria-disabled, not disabled: it keeps keyboard focus while stopping. */}
              <button
                type="button"
                aria-disabled={stop.isPending || undefined}
                onClick={() => !stop.isPending && stop.mutate()}
                className={`pill ${page.go}`}
              >
                {stop.isPending ? 'Stopping…' : 'Stop these emails'}
              </button>
            </div>
          </div>
        )}
      </main>
    </>
  )
}
