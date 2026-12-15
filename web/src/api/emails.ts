import { api } from './client'

// The daily reminder email's setting (architecture §5.3).
export type EmailSetting = { email: string; reminder_emails: boolean }

export const emailKeys = {
  all: ['emails'] as const,
}

export const emailSettingQuery = {
  queryKey: emailKeys.all,
  queryFn: ({ signal }: { signal?: AbortSignal }) => api<EmailSetting>('GET', '/me/emails', { signal }),
}

export const setReminderEmails = (on: boolean) => api<EmailSetting>('PATCH', '/me/emails', { body: { reminder_emails: on } })

// POST, so a mail scanner opening the link turns nothing off; the page asks first.
export const stopReminderEmails = (token: string) => api<void>('POST', '/emails/stop', { body: { token } })
