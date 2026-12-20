import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router'

import sheet from '../components/Sheet/Sheet.module.css'
import { errorMessage } from '../lib/errorMessage'
import { useMotionPaused } from '../lib/motion'
import { useTheme } from '../lib/theme'
import { useSignInBusy, useSignOut } from '../lib/useSignOut'
import { Picture } from '../components/Picture/Picture'
import styles from './AccountMenu.module.css'
import { MenuIcon } from '../components/MenuIcon/MenuIcon'
import { adminPages } from './signedInPages'

// design-notes §2.1: your picture at the top right, opening a floating sheet on the right (owner's pick C, 2026-11-25),
// which also holds the admin pages since the side menu gave way to the top bar (2026-12-18).
export function AccountMenu({
  initials,
  pictureID,
  name,
  email,
  waiting,
  linked,
  admin,
}: {
  initials: string
  pictureID: string | null
  name: string
  email: string
  waiting: number
  linked: boolean
  admin: boolean
}) {
  const [open, setOpen] = useState(false)
  const [paused] = useMotionPaused()
  const [theme, setTheme] = useTheme()
  const dark = theme === 'dark'
  const familyId = useId()
  const accountId = useId()
  const adminId = useId()
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  // Back onto the picture once #root is no longer inert (focus can't land there before). Not after most links, whose
  // pages start fresh; the admin page doesn't take focus, so it comes back here too.
  const refocus = useRef(false)
  const signOut = useSignOut()
  const busy = useSignInBusy()

  useEffect(() => {
    if (!open) {
      return
    }
    // The rest of the app can't take focus or clicks while it's open, so nothing behind the scrim is reached.
    const picture = button.current
    const app = document.getElementById('root')
    if (app) {
      app.inert = true
    }
    // View my profile, not the ×, which comes first so Tab follows the screen.
    panel.current?.querySelector<HTMLElement>('a')?.focus()
    return () => {
      if (app) {
        app.inert = false
      }
      if (refocus.current) {
        refocus.current = false
        picture?.focus()
      }
    }
  }, [open])
  const close = () => {
    refocus.current = true
    setOpen(false)
  }
  // Esc closes it; Tab stays inside while it's open.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      close()
    } else if (event.key === 'Tab') {
      const items = [...(panel.current?.querySelectorAll<HTMLElement>('a, button') ?? [])]
      const edge = event.shiftKey ? items[0] : items[items.length - 1]
      if (document.activeElement === edge) {
        event.preventDefault()
        ;(event.shiftKey ? items[items.length - 1] : items[0])?.focus()
      }
    }
  }
  const requests = `${waiting} ${waiting === 1 ? 'request' : 'requests'} waiting`

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={waiting > 0 ? `Your account, ${requests}` : 'Your account'}
        onClick={() => setOpen(true)}
        className={styles.picture}
      >
        <Picture mediaID={pictureID} initials={initials} className={styles.face} />
        {waiting > 0 && (
          <span aria-hidden="true" className={styles.dot}>
            {waiting}
          </span>
        )}
      </button>
      {/* On the page's body, above every page's own overlays (the tree's search results, the profile's undo note). */}
      {open &&
        createPortal(
        <>
          <div data-still={paused || undefined} className={sheet.scrim} onClick={close} />
          <div ref={panel} role="dialog" aria-modal="true" aria-label="Your account" onKeyDown={onKeyDown} data-still={paused || undefined} className={`${sheet.panel} ${styles.panel}`}>
            <button type="button" aria-label="Close" onClick={close} className={styles.close}>
              <span aria-hidden="true">×</span>
            </button>
            <div className={styles.who}>
              <Picture mediaID={pictureID} initials={initials} className={`${styles.picture} ${styles.large}`} />
              <span className={styles.words}>
                <span className={styles.name}>{name}</span>
                {email !== name && (
                  <span title={email} className={styles.email}>
                    {email}
                  </span>
                )}
                <Link to="/profile" onClick={() => setOpen(false)} className={styles.profile}>
                  View my profile ›
                </Link>
              </span>
            </div>
            <p id={accountId} className={styles.groupLabel}>
              Account
            </p>
            <div role="group" aria-labelledby={accountId} className={styles.group}>
              <Link to="/account" onClick={() => setOpen(false)} className={styles.item}>
                <MenuIcon name="lock" className={styles.icon} />
                <span className={styles.label}>Account settings</span>
                <span aria-hidden="true" className={styles.chevron}>
                  ›
                </span>
              </Link>
              {/* Light by default; only the pages before sign-in have a dark look so far (design-notes §1). */}
              <button
                type="button"
                role="switch"
                aria-checked={dark}
                onClick={() => setTheme(dark ? 'light' : 'dark')}
                className={styles.item}
              >
                <MenuIcon name="moon" className={styles.icon} />
                <span className={styles.label}>Dark mode</span>
                <span aria-hidden="true" className={styles.track}>
                  <span className={styles.knob} />
                </span>
              </button>
            </div>
            <p id={familyId} className={styles.groupLabel}>
              Family
            </p>
            <div role="group" aria-labelledby={familyId} className={styles.group}>
              <Link to="/requests" onClick={() => setOpen(false)} className={styles.item} aria-label={waiting > 0 ? `Requests, ${requests}` : undefined}>
                <MenuIcon name="inbox" className={styles.icon} />
                <span className={styles.label}>Requests</span>
                {waiting > 0 && (
                  <span aria-hidden="true" className={styles.count}>
                    {waiting}
                  </span>
                )}
                <span aria-hidden="true" className={styles.chevron}>
                  ›
                </span>
              </Link>
              {/* A login linked to nobody can't suggest anyone, as on the Account page. */}
              {linked && (
                <Link to="/suggest" onClick={() => setOpen(false)} className={styles.item}>
                  <MenuIcon name="addPerson" className={styles.icon} />
                  <span className={styles.label}>Suggest a relative</span>
                  <span aria-hidden="true" className={styles.chevron}>
                    ›
                  </span>
                </Link>
              )}
            </div>
            {admin && (
              <>
                <p id={adminId} className={styles.groupLabel}>
                  Admin
                </p>
                <div role="group" aria-labelledby={adminId} className={styles.group}>
                  {adminPages.map((page) => (
                    <Link key={page.path} to={page.path} onClick={close} className={styles.item}>
                      <MenuIcon name={page.icon} className={styles.icon} />
                      <span className={styles.label}>{page.label}</span>
                      <span aria-hidden="true" className={styles.chevron}>
                        ›
                      </span>
                    </Link>
                  ))}
                </div>
              </>
            )}
            <div className={`${styles.group} ${styles.foot}`}>
              <button type="button" onClick={() => !busy && signOut.mutate()} aria-disabled={busy || undefined} className={`${styles.item} ${styles.signOut}`}>
                <MenuIcon name="signOut" className={styles.icon} />
                <span className={styles.label}>Sign out</span>
              </button>
            </div>
            {signOut.isError && <p role="alert">{errorMessage(signOut.error)}</p>}
          </div>
        </>,
          document.body,
        )}
    </>
  )
}
