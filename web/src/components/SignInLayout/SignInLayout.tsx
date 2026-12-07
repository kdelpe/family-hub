import { Link, Outlet, useLocation } from 'react-router'

import { LogoMark } from '../Logo/Logo'
import styles from './SignInLayout.module.css'

// The parent route of the pages before sign-in and First setup: the signed-in pages' sky band, a slim brand bar, then
// the page's own <main> card.
export function SignInLayout() {
  const { pathname } = useLocation()
  const page = pathname.replace(/\/+$/, '')
  const signInLink = page !== '/auth/login' && page !== '/setup'
  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <span className={styles.brand}>
          <LogoMark size={34} className={styles.mark!} />
          <span className={styles.names}>
            <span className={styles.familyName}>Pluviose</span>
            <span className={styles.hub}>Family Hub</span>
          </span>
        </span>
        {signInLink && (
          <Link to="/auth/login" className={styles.signIn}>
            Sign in
          </Link>
        )}
      </header>
      <Outlet />
      <footer className={styles.proverb}>
        <span lang="ht">“Sa w plante, se li w rekòlte.”</span> What you plant is what you harvest.
      </footer>
    </div>
  )
}
