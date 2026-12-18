// What the Sign in page says after a password or email was changed elsewhere, passed in the navigation's state.
export type SignInNotice = {
  notice: 'invite' | 'reset' | 'changed' | 'email' | 'closed'
  email: string
}

export const signInNoticeText: Record<SignInNotice['notice'], string> = {
  invite: 'Your password is set. Sign in to finish setting up your account.',
  reset: 'Your new password is saved. Sign in with it.',
  changed: 'Password changed. You’re signed out everywhere, so sign in again with your new password.',
  email: 'Your email is changed. You’re signed out everywhere, so sign in again with your new email.',
  closed: 'Your account is closed. Your place in the family tree stays. To come back, ask an admin to invite you again.',
}

export function signInNotice(state: unknown): SignInNotice | null {
  const s = state as Partial<SignInNotice> | null
  return s && typeof s.notice === 'string' && s.notice in signInNoticeText && typeof s.email === 'string' ? (s as SignInNotice) : null
}

export const passwordsDiffer = 'The passwords don’t match. Type the same password in both boxes.'
