import { useQuery } from '@tanstack/react-query'
import { m } from 'motion/react'
import { useLayoutEffect, useState } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router'

import { ApiError } from '../api/client'
import { myRequestsQuery } from '../api/contacts'
import { Logo } from '../components/Logo/Logo'
import { initials } from '../lib/names'
import { errorMessage } from '../lib/errorMessage'
import { useMotionPaused } from '../lib/motion'
import { useNarrow } from '../lib/useNarrow'
import { useReportTimeZone } from '../lib/useReportTimeZone'
import { useSignedIn } from '../lib/useSignedIn'
import { AccountMenu } from './AccountMenu'
import styles from './AppShell.module.css'
import { MenuIcon } from '../components/MenuIcon/MenuIcon'
import { type MenuPage, menuPages } from './signedInPages'

// One highlight that glides to the page opened. On a phone, short is the tab's label.
function MenuItem({ path, label, short, icon, narrow }: MenuPage & { narrow: boolean }) {
  const tab = narrow && short
  // Pointed at with a mouse only: a tap can leave :hover behind, even on a device that also has a mouse.
  const [pointed, setPointed] = useState(false)
  return (
    <NavLink
      to={path}
      // Only Home needs an exact match, so a page under a menu item's path (an event's, under /events) keeps it lit.
      end={path === '/'}
      aria-label={tab ? label : undefined}
      data-pointed={pointed || undefined}
      onPointerEnter={(event) => event.pointerType === 'mouse' && setPointed(true)}
      onPointerLeave={() => setPointed(false)}
      className={styles.item}
    >
      {({ isActive }) => (
        <>
          {isActive && <m.span layoutId="menu-current" className={styles.currentPill} transition={{ type: 'spring', stiffness: 380, damping: 32 }} />}
          <MenuIcon name={icon} className={styles.icon} />
          <span className={styles.label}>{tab ? short : label}</span>
        </>
      )}
    </NavLink>
  )
}

// Toasts live outside the shell, so the page root says when the phone's tab bar is there to keep clear of.
function useTabBarRoom(shown: boolean) {
  useLayoutEffect(() => {
    if (!shown) {
      return
    }
    document.documentElement.setAttribute('data-tab-bar', '')
    return () => document.documentElement.removeAttribute('data-tab-bar')
  }, [shown])
}

// The parent route of every signed-in page (design-notes §2.1): the top bar, then the page's own <main>.
// Signed out, it sends you to sign in, and back here after.
export function AppShell() {
  const { user, person, personSettled, error } = useSignedIn()
  const location = useLocation()
  // The account picture's count: requests for your details waiting for an answer (§5.2). Only a linked login gets any.
  // Reread each minute, so a new request shows without a reload; not while the tab is hidden.
  const personId = user?.person_id ?? null
  const requests = useQuery({ ...myRequestsQuery(personId ?? ''), enabled: personId !== null, refetchInterval: 60_000 })
  const waiting = requests.data?.filter((r) => r.status === 'pending').length ?? 0
  useReportTimeZone(user?.id ?? null)
  const home = location.pathname === '/'
  const narrow = useNarrow()
  const [paused] = useMotionPaused()
  // Not while loading or failed, which show no menu.
  useTabBarRoom(Boolean(user && personSettled))

  if (error instanceof ApiError && error.status === 401) {
    return <Navigate to="/auth/login" replace state={{ from: location.pathname + location.search }} />
  }
  // A failed refetch keeps the answer it had, so a blip doesn't take the page away.
  if (error && !user) {
    return (
      <main className={styles.failed}>
        <p role="alert">{errorMessage(error)}</p>
      </main>
    )
  }
  // Waits for the name too, so "Signed in as" doesn't flash the email first.
  if (!user || !personSettled) {
    return null
  }

  return (
    <div data-port-home={home || undefined} data-still={paused || undefined} className={styles.page}>
      {/* The Open house top bar (owner's pick, 2026-12-18); on a phone its pages become the tab bar along the bottom. */}
      <header className={styles.top}>
        <Link to="/" aria-label="Pluviose Family Hub, home" className={styles.identity}>
          {home ? <span aria-hidden="true" className="pm-mark" /> : <Logo size={34} />}
          <span className={styles.familyName}>
            Pluviose<span className={styles.hub}> Family Hub</span>
          </span>
        </Link>
        <nav aria-label="Main" className={styles.menu}>
          {menuPages.map((page) => (
            <MenuItem key={page.path} {...page} narrow={narrow} />
          ))}
        </nav>
        <div className={styles.account}>
          <AccountMenu
            initials={person ? initials(person) : (user.email[0] ?? '?').toUpperCase()}
            pictureID={person?.avatar_media_id ?? null}
            name={person ? `${person.first_name} ${person.last_name ?? ''}`.trim() : user.email}
            email={user.email}
            waiting={waiting}
            linked={person !== null && person !== undefined}
            admin={user.role === 'admin'}
          />
        </div>
      </header>
      <div className={styles.content}>
        <Outlet />
      </div>
    </div>
  )
}
