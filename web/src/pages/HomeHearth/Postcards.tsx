import { AnimatePresence, m } from 'motion/react'
import { useEffect, useState } from 'react'

import { useMotionPaused, useReducedMotion } from '../../lib/motion'
import { type Postcard, postcards } from './postcardList'
import { Scene, sepia } from './Scene'
import styles from './Postcards.module.css'

const every = 7000

// Two postcards taped to Home (owner's call, 2026-12-23): every few seconds the front one is tossed aside, the back
// one moves forward and a new one is laid behind it. Still under Pause motion or reduced motion.
export function Postcards({ cards = postcards }: { cards?: Postcard[] }) {
  const [paused] = useMotionPaused()
  const reduced = useReducedMotion()
  const moving = !paused && !reduced && cards.length > 2
  const [turn, setTurn] = useState(0)

  useEffect(() => {
    if (!moving) {
      return
    }
    const id = setInterval(() => {
      if (!document.hidden) {
        setTurn((t) => t + 1)
      }
    }, every)
    return () => clearInterval(id)
  }, [moving])

  // Keyed by turn, so the back card stays mounted as it moves to the front.
  const shown = cards.length === 0 ? [] : cards.length === 1 ? [turn] : [turn + 1, turn]
  return (
    <div aria-hidden="true" data-testid="postcards" className={styles.prints}>
      <AnimatePresence initial={false}>
        {shown.map((k) => {
          const card = cards[k % cards.length]
          if (!card) {
            return null
          }
          return (
            <m.div
              key={k}
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1, x: 0, y: 0, rotate: 0 }}
              exit={{ opacity: 0, x: 140, y: 40, rotate: 12, zIndex: 3 }}
              transition={{ duration: 0.9, ease: [0.2, 0.7, 0.2, 1] }}
              className={`${styles.card} ${k === turn ? styles.front : styles.back} ${k % 2 ? styles.redTape : ''}`}
            >
              {'scene' in card ? (
                <Scene image={card.image} of={card.scene.of} at={card.scene.at} old={card.sepia} className={styles.picture} />
              ) : (
                <span
                  className={styles.picture}
                  style={{ backgroundImage: `url(${card.image})`, backgroundPosition: card.position, filter: card.sepia ? sepia : undefined }}
                />
              )}
              <span className={styles.caption}>{card.caption}</span>
            </m.div>
          )
        })}
      </AnimatePresence>
    </div>
  )
}
