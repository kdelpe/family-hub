import { fullName, initials } from '../../lib/names'
import { useSignedIn } from '../../lib/useSignedIn'
import { SignInCard } from './SignInCard'
import styles from './Account.module.css'

// Opened from the account menu's Change password (design-notes §2.1).
export function Account() {
  const { user, person } = useSignedIn()
  if (!user) {
    return null
  }
  return (
    <main className={styles.page}>
      <title>Account — Pluviose Family Hub</title>
      <h1 className={styles.title}>Account</h1>
      {/* Who's signed in, as at the top of the account menu. */}
      <div className={styles.who}>
        <span aria-hidden="true" className={styles.picture}>
          {person ? initials(person) : (user.email[0] ?? '?').toUpperCase()}
        </span>
        <span>
          {person && <span className={styles.name}>{fullName(person)}</span>}
          <span className={styles.email}>{user.email}</span>
        </span>
      </div>
      <div className={styles.card}>
        <SignInCard email={user.email} />
      </div>
    </main>
  )
}
