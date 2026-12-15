import { Navigate } from 'react-router'

import { fullName } from '../../lib/names'
import { useSignedIn } from '../../lib/useSignedIn'
import { SuggestCard } from './SuggestCard'
import styles from './Account.module.css'

// Its own page from the account menu, so the form fits on one screen (owner, 2026-12-15).
export function SuggestRelative() {
  const { user, person } = useSignedIn()
  if (!user) {
    return null
  }
  // A login linked to nobody can't suggest anyone; the menu hides the link too.
  if (!person) {
    return <Navigate to="/" replace />
  }
  return (
    <main className={styles.page}>
      <title>Suggest a relative — Pluviose Family Hub</title>
      <h1 className={styles.title}>Suggest a relative</h1>
      <div className={styles.card}>
        <SuggestCard key={person.id} personId={person.id} yourName={fullName(person)} />
      </div>
    </main>
  )
}
