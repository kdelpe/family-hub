import styles from './Logo.module.css'

// Lakay: a tree under a roof (design-notes §2.2), drawn at whatever size the page gives it.
export function Logo({ size, onCover = false }: { size: number; onCover?: boolean }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 52 52" className={onCover ? styles.onCover : undefined}>
      <path d="M7 25 L26 9 L45 25" className={styles.stem} strokeWidth="3.4" />
      <path d="M13 22 V43 H39 V22" className={styles.stem} strokeWidth="2.4" />
      <path d="M26 43 V30" className={styles.stem} strokeWidth="2.6" />
      <circle cx="26" cy="26" r="6.5" className={styles.top} />
      <circle cx="19.5" cy="31" r="3.2" className={styles.leaf} />
      <circle cx="32.5" cy="31" r="3.2" className={styles.leaf} />
    </svg>
  )
}
