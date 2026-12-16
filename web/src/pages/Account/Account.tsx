import { useSignedIn } from '../../lib/useSignedIn'
import { SignInCard } from './SignInCard'
import styles from './Account.module.css'

// Account settings, from the account menu (design-notes §2.1): the sign-in email and password, each changed in place.
export function Account() {
  const { user } = useSignedIn()
  if (!user) {
    return null
  }
  return (
    <main className={`${styles.page} ${styles.centered} ${styles.settings}`}>
      <title>Account settings — Pluviose Family Hub</title>
      <h1 className={styles.title}>Account settings</h1>
      <div className={styles.card}>
        <SignInCard email={user.email} />
      </div>
    </main>
  )
}
