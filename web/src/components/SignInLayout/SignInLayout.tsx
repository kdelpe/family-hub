import { useEffect, useRef, type PointerEvent } from 'react'
import { Link, Outlet, useLocation } from 'react-router'

import { useMotionPaused, useReducedMotion } from '../../lib/motion'
import { useTheme } from '../../lib/theme'
import { MenuIcon } from '../MenuIcon/MenuIcon'
import { FamilyPreview } from '../PortMargot/FamilyPreview'
import { LogoMark } from '../Logo/Logo'
import { ChurchScene, Sky } from './ChurchScene'
import styles from './SignInLayout.module.css'

const setLean = (scene: HTMLElement | null, mx: number) => {
  for (const layer of scene?.children ?? []) {
    if (layer instanceof HTMLElement || layer instanceof SVGElement) layer.style.setProperty('--mx', mx.toFixed(3))
  }
}

// The parent route of the pages before sign-in, First setup and the emailed links (no header link: they work signed in too):
// the sunset over the home church, a brand bar, then the page's own <main>. Login and Request access share the Port-Margot photograph.
export function SignInLayout() {
  const { pathname } = useLocation()
  const page = pathname.replace(/\/+$/, '')
  const [theme, setTheme] = useTheme()
  const arrival = page === '/auth/login' || page === '/auth/request-access'
  const headerLink =
    page === '/setup' || page === '/emails/stop' || page === '/auth/confirm-email'
      ? null
      : { to: '/auth/login', label: 'Sign in' }
  const [paused] = useMotionPaused()
  const still = useReducedMotion() || paused
  const scene = useRef<HTMLDivElement>(null)
  const frame = useRef(0)
  const target = useRef(0)

  const lean = (mx: number) => {
    target.current = mx
    if (frame.current || still) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      setLean(scene.current, target.current)
    })
  }
  useEffect(() => {
    cancelAnimationFrame(frame.current)
    frame.current = 0
    setLean(scene.current, still ? 0 : target.current)
  }, [still])
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') lean((e.clientX / window.innerWidth - 0.5) * 2)
  }

  if (arrival) {
    return (
      <div className={styles.arrival} data-scene="full" data-still={still || undefined}>
        <header className={styles.arrivalBar}>
          <span><span aria-hidden="true" className="pm-mark" />Pluviose Family Hub</span>
          <button
            className={styles.theme}
            type="button"
            aria-pressed={theme === 'dark'}
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          >
            <MenuIcon name="moon" /> Dark mode
          </button>
        </header>
        <div className={`pm-welcome ${styles.stage}`}>
          <Outlet />
        </div>
        <FamilyPreview />
      </div>
    )
  }

  return (
    <div
      className={styles.page}
      data-sunset=""
      data-scene="back"
      data-still={still || undefined}
      onPointerMove={onPointerMove}
      onPointerLeave={() => lean(0)}
    >
      <Sky still={still} />
      <header className={styles.top}>
        <span className={styles.brand}>
          <LogoMark size={30} className={styles.mark!} />
          Pluviose Family Hub
        </span>
        {headerLink && (
          <Link to={headerLink.to} className={`pill ${styles.pill}`}>
            {headerLink.label}
          </Link>
        )}
      </header>
      <div className={styles.content}>
        <Outlet />
      </div>
      <ChurchScene ref={scene} still={still} />
    </div>
  )
}
