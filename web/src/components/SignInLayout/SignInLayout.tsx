import { useEffect, useRef, type PointerEvent } from 'react'
import { Link, Outlet, useLocation } from 'react-router'

import { useMotionPaused, useReducedMotion } from '../../lib/motion'
import { LogoMark } from '../Logo/Logo'
import { ChurchScene, Sky } from './ChurchScene'
import styles from './SignInLayout.module.css'

const setLean = (scene: HTMLElement | null, mx: number) => {
  for (const layer of scene?.children ?? []) {
    if (layer instanceof HTMLElement || layer instanceof SVGElement) layer.style.setProperty('--mx', mx.toFixed(3))
  }
}

// The parent route of the pages before sign-in, First setup, and the emailed stop and confirm-email links (no header link: they work signed in too): the sunset over the
// home church, a brand bar, then the page's own <main>. The church stands full size on Sign in and steps back on the other pages.
export function SignInLayout() {
  const { pathname } = useLocation()
  const page = pathname.replace(/\/+$/, '')
  const signIn = page === '/auth/login'
  const headerLink = signIn
    ? { to: '/auth/request-access', label: 'Request access' }
    : page === '/setup' || page === '/emails/stop' || page === '/auth/confirm-email'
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

  return (
    <div
      className={styles.page}
      data-sunset=""
      data-scene={signIn ? 'full' : 'back'}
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
