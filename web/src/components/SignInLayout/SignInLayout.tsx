import { useEffect, useRef, type PointerEvent } from 'react'
import { Link, Outlet, useLocation } from 'react-router'

import { useMotionPaused, useReducedMotion } from '../../lib/motion'
import { LogoMark } from '../Logo/Logo'
import { ChurchScene, Sky } from './ChurchScene'
import styles from './SignInLayout.module.css'

// The parent route of the pages before sign-in and First setup: the sunset over the home church, a brand bar, then
// the page's own <main>. The church stands full size on Sign in and steps back on the other pages.
export function SignInLayout() {
  const { pathname } = useLocation()
  const page = pathname.replace(/\/+$/, '')
  const signIn = page === '/auth/login'
  const [paused] = useMotionPaused()
  const still = useReducedMotion() || paused
  const scene = useRef<HTMLDivElement>(null)
  const frame = useRef(0)
  const target = useRef(0)

  const lean = (mx: number) => {
    target.current = mx
    if (frame.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      scene.current?.style.setProperty('--mx', target.current.toFixed(3))
    })
  }
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  useEffect(() => {
    if (still) scene.current?.style.setProperty('--mx', '0')
  }, [still])

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || still) return
    lean((e.clientX / window.innerWidth - 0.5) * 2)
  }

  return (
    <div
      className={styles.page}
      data-scene={signIn ? 'full' : 'back'}
      onPointerMove={onPointerMove}
      onPointerLeave={() => lean(0)}
    >
      <Sky still={still} />
      <header className={styles.top}>
        <span className={styles.brand}>
          <LogoMark size={30} className={styles.mark!} />
          Pluviose Family Hub
        </span>
        {signIn ? (
          <Link to="/auth/request-access" className={`pill ${styles.pill}`}>
            Request access
          </Link>
        ) : (
          page !== '/setup' && (
            <Link to="/auth/login" className={`pill ${styles.pill}`}>
              Sign in
            </Link>
          )
        )}
      </header>
      <div className={styles.content}>
        <Outlet />
      </div>
      <ChurchScene ref={scene} still={still} />
    </div>
  )
}
