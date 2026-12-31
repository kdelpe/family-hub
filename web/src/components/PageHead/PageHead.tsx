import type { ReactNode } from 'react'

import styles from './PageHead.module.css'

// A page's title in the album look (owner's pick, mockup 1, 2026-12-23), its main action on the right.
// quiet keeps the title for screen readers only, so the page starts with its content (Events, owner 2026-12-30).
export function PageHead({ title, line, quiet, children }: { title: string; line?: ReactNode; quiet?: boolean; children?: ReactNode }) {
  if (quiet && !children) {
    return <h1 className="visually-hidden">{title}</h1>
  }
  return (
    <div className={quiet ? `${styles.head} ${styles.quiet}` : styles.head}>
      <div>
        <h1 className={quiet ? 'visually-hidden' : styles.title}>{title}</h1>
        {line && <p className={styles.line}>{line}</p>}
      </div>
      {children && <div className={styles.actions}>{children}</div>}
    </div>
  )
}
