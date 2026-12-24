import { useEffect, useRef, useState } from 'react'

import { useMotionPaused, useReducedMotion } from '../../lib/motion'
import styles from './FamilyPreview.module.css'

const features = [
  { title: 'Our roots', caption: 'Trace the branches of our family tree.', art: '' },
  { title: 'Our stories', caption: 'Hear our family’s memories in their own words.', art: styles.stories },
  { title: 'Our gatherings', caption: 'Revisit the days we spent together.', art: styles.gatherings },
  { title: 'Our family', caption: 'Stay in touch across generations.', art: styles.family },
  { title: 'Our heritage', caption: 'Explore the places we called home.', art: styles.heritage },
]

export function FamilyPreview() {
  const [first, setFirst] = useState(0)
  const [paused, setPaused] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [motionPaused] = useMotionPaused()
  const reduced = useReducedMotion()
  const still = reduced || motionPaused
  const rotating = !still && !paused && !hovered
  const touch = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    if (!rotating) return
    const timer = window.setInterval(() => setFirst((index) => (index + 1) % features.length), 8000)
    return () => window.clearInterval(timer)
  }, [rotating])

  const select = (index: number) => {
    setPaused(true)
    setFirst((index + features.length) % features.length)
  }

  return (
    <section
      aria-label="A glimpse inside"
      aria-roledescription="carousel"
      className={styles.preview}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault()
          select(first + (event.key === 'ArrowLeft' ? -1 : 1))
        }
      }}
    >
      <div
        className={styles.row}
        aria-live={rotating ? 'off' : 'polite'}
        aria-atomic="true"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onTouchStart={({ touches }) => {
          const start = touches[0]
          touch.current = start && touches.length === 1 ? { x: start.clientX, y: start.clientY } : null
        }}
        onTouchEnd={({ changedTouches }) => {
          const start = touch.current
          touch.current = null
          const end = changedTouches[0]
          if (!start || !end) return
          const dx = end.clientX - start.x
          if (Math.abs(dx) > Math.max(36, Math.abs(end.clientY - start.y))) select(first + (dx < 0 ? 1 : -1))
        }}
      >
        {[0, 1, 2].map((offset) => {
          const feature = features[(first + offset) % features.length]!
          return (
            <div className={styles.feature} key={first + '-' + offset}>
              <span aria-hidden="true" className={`${styles.print} ${feature.art}`} />
              <div>
                <h2>{feature.title}</h2>
                <p>{feature.caption}</p>
              </div>
            </div>
          )
        })}
      </div>
      <div className={styles.controls}>
        {features.map(({ title }, index) => (
          <button
            type="button"
            key={title}
            aria-label={`Show ${title}`}
            aria-current={index === first ? 'true' : undefined}
            className={styles.dot}
            onFocus={() => setPaused(true)}
            onClick={() => select(index)}
          />
        ))}
        {!still && (
          <button type="button" className={styles.toggle} onClick={() => setPaused(!paused)}>
            {paused ? 'Play' : 'Pause'}
          </button>
        )}
      </div>
    </section>
  )
}
