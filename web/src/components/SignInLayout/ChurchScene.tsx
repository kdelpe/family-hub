import type { Ref } from 'react'

import { Church } from './Church'
import styles from './ChurchScene.module.css'

function Mango() {
  return (
    <svg viewBox="0 0 220 200" focusable="false" className={styles.mangoTree}>
      <path d="M108 200 C110 172 104 152 110 128" stroke="#8a7862" strokeWidth="14" fill="none" strokeLinecap="round" />
      <path d="M108 200 C109 188 107 180 108 172" stroke="#a85a50" strokeWidth="15" fill="none" />
      <path d="M108 172 C108 164 107 158 108 150" stroke="#52668a" strokeWidth="15" fill="none" />
      <path d="M108 164 C94 150 82 142 70 134 M110 152 C124 140 136 134 150 126" stroke="#8a7862" strokeWidth="7" fill="none" strokeLinecap="round" />
      <g fill="#7a9078">
      <circle cx="110" cy="80" r="62" />
      <circle cx="60" cy="100" r="44" />
      <circle cx="160" cy="100" r="44" />
      <circle cx="82" cy="54" r="40" />
      <circle cx="140" cy="52" r="40" />
      <circle cx="110" cy="116" r="44" />
      </g>
      <circle cx="132" cy="112" r="46" fill="#000" opacity="0.1" />
      <circle cx="90" cy="50" r="28" fill="#fff" opacity="0.08" />
      <g fill="#d48d3a">
      <ellipse cx="76" cy="132" rx="5.5" ry="7.5" />
      <ellipse cx="128" cy="142" rx="5.5" ry="7.5" />
      <ellipse cx="160" cy="124" rx="5.5" ry="7.5" />
      <ellipse cx="50" cy="114" rx="5" ry="7" />
      </g>
    </svg>
  )
}

function Palm() {
  return (
    <svg viewBox="0 0 170 320" focusable="false" className={styles.palmTree}>
      <path d="M86 320 C96 240 74 160 96 72" stroke="#8a7862" strokeWidth="8" fill="none" strokeLinecap="round" />
      <g fill="#7a9078">
      <path d="M96 72 C64 38 28 40 2 66 C34 52 64 58 96 72Z" />
      <path d="M96 72 C80 30 92 8 112 0 C104 26 102 48 96 72Z" />
      <path d="M96 72 C126 36 160 40 170 64 C142 54 120 60 96 72Z" />
      <path d="M96 72 C70 70 40 92 30 126 C52 102 74 88 96 72Z" />
      <path d="M96 72 C124 76 150 100 156 132 C136 108 116 92 96 72Z" />
      </g>
      <g fill="#6b4f36">
      <circle cx="90" cy="80" r="6" />
      <circle cx="101" cy="82" r="6" />
      <circle cx="95" cy="89" r="5.5" />
      </g>
    </svg>
  )
}

export function Sky({ still }: { still: boolean }) {
  return (
    <div aria-hidden="true" className={styles.sky} data-still={still || undefined}>
      <span className={styles.sun} />
      <span className={`${styles.cloud} ${styles.cloudHigh}`} />
      <span className={`${styles.cloud} ${styles.cloudLow}`} />
    </div>
  )
}

// The pointer's lean (-1 to 1) is written to --mx on this element, so only the drawing restyles as the mouse moves.
export function ChurchScene({ still, ref }: { still: boolean; ref: Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} aria-hidden="true" className={styles.scene} data-still={still || undefined}>
      <svg viewBox="0 0 1440 400" preserveAspectRatio="none" focusable="false" className={`${styles.layer} ${styles.mountains}`}>
        <path d="M0 200 C100 120 200 60 300 55 C400 50 440 120 520 135 C600 150 660 148 720 148 C780 148 840 150 920 135 C1000 120 1040 50 1140 55 C1240 60 1340 120 1440 200 V400 H0Z" />
      </svg>
      <svg viewBox="0 0 1440 300" preserveAspectRatio="none" focusable="false" className={`${styles.layer} ${styles.hill}`}>
        <path d="M0 120 C260 160 520 240 720 250 C920 240 1180 160 1440 120 V300 H0Z" />
      </svg>
      <div className={`${styles.layer} ${styles.mango} ${styles.left}`}>
        <Mango />
      </div>
      <div className={`${styles.layer} ${styles.mango} ${styles.right}`}>
        <Mango />
      </div>
      <div className={`${styles.layer} ${styles.church}`}>
        <Church />
      </div>
      <svg viewBox="0 0 1440 140" preserveAspectRatio="none" focusable="false" className={`${styles.layer} ${styles.ground}`}>
        <path d="M0 74 C320 44 540 26 720 24 C900 26 1120 44 1440 74 V140 H0Z" />
      </svg>
      <div className={`${styles.layer} ${styles.palm} ${styles.left}`}>
        <Palm />
      </div>
      <div className={`${styles.layer} ${styles.palm} ${styles.right}`}>
        <Palm />
      </div>
    </div>
  )
}
