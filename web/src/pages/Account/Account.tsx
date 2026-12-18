import { useSignedIn } from '../../lib/useSignedIn'
import { CloseAccountCard } from './CloseAccountCard'
import { SignInCard } from './SignInCard'
import styles from './Account.module.css'

// Account settings, from the account menu (design-notes §2.1): the sign-in email and password, each changed in place,
// and closing the account.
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
      <div className={styles.card}>
        <CloseAccountCard email={user.email} linked={user.person_id !== null} />
      </div>
    </main>
  )
}
