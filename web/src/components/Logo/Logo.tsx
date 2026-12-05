import styles from './Logo.module.css'

type Parts = { line?: string; crown?: string; leaf?: string }

function Lakay({ size, className, parts = {} }: { size: number; className?: string; parts?: Parts }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 52 52" className={className}>
      <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" className={parts.line}>
        <path d="M7 25 L26 9 L45 25" strokeWidth="3.4" />
        <path d="M13 22 V43 H39 V22" strokeWidth="2.4" />
        <path d="M26 43 V30" strokeWidth="2.6" />
      </g>
      <circle cx="26" cy="26" r="6.5" fill="currentColor" className={parts.crown} />
      <circle cx="19.5" cy="31" r="3.2" fill="currentColor" className={parts.leaf} />
      <circle cx="32.5" cy="31" r="3.2" fill="currentColor" className={parts.leaf} />
    </svg>
  )
}

// The Lakay mark (design-notes §2.2), drawn at whatever size the page gives it.
export function Logo({ size, onCover = false }: { size: number; onCover?: boolean }) {
  return (
    <Lakay size={size} className={onCover ? styles.onCover : undefined} parts={{ line: styles.line, crown: styles.crown, leaf: styles.leaf }} />
  )
}

// One colour, from the parent's `color`, like gold tooling on the Members book.
export function LogoMark({ size, className }: { size: number; className: string }) {
  return <Lakay size={size} className={className} />
}
