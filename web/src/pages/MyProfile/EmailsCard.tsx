import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { onSessionEnded, sameSession, sessionGeneration } from '../../api/auth'
import { type EmailSetting, emailKeys, emailSettingQuery, setReminderEmails } from '../../api/emails'
import { errorMessage, refusedMessage } from '../../lib/errorMessage'
import styles from './MyProfile.module.css'
import { OnOffSwitch } from './OnOffSwitch'

// The reminder email's on/off switch (architecture §5.3); saves as soon as it's flipped.
export function EmailsCard() {
  const queryClient = useQueryClient()
  const setting = useQuery(emailSettingQuery)
  const on = setting.data?.reminder_emails ?? false
  const toggle = useMutation({
    mutationFn: () => setReminderEmails(!on),
    onMutate: sessionGeneration,
    onSuccess: (updated, _, since) => {
      if (!sameSession(since)) {
        return
      }
      // A refresh that read the setting before this save mustn't land after it.
      void queryClient.cancelQueries({ queryKey: emailKeys.all })
      queryClient.setQueryData<EmailSetting>(emailKeys.all, updated)
    },
    onError: onSessionEnded(queryClient),
  })

  return (
    <section aria-labelledby="mp-emails" className={styles.card}>
      <h2 id="mp-emails" className={styles.cardTitle}>
        Emails
      </h2>
      {setting.isPending && <p className={styles.muted}>Loading…</p>}
      {setting.isError && <p role="alert">{errorMessage(setting.error)}</p>}
      {setting.data && (
        <>
          <div className={styles.settingRow}>
            <div className={styles.settingText}>
              <span id="mp-reminders" className={styles.settingLabel}>
                Reminder emails
              </span>
              <span id="mp-reminders-hint" className={styles.muted}>
                One email at 8 am on days with a birthday, an event a week away or, for admins, a request waiting.
              </span>
            </div>
            <OnOffSwitch
              on={on}
              pending={toggle.isPending}
              labelledBy="mp-reminders"
              describedBy="mp-reminders-hint"
              onToggle={() => toggle.mutate()}
            />
          </div>
          {toggle.isError && (
            <p role="alert" className={styles.formError}>
              {refusedMessage(toggle.error)}
            </p>
          )}
          <p className={styles.emailsNote}>Sent to {setting.data.email}, the address you sign in with.</p>
        </>
      )}
    </section>
  )
}
