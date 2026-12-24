import type { ReactNode } from 'react'

import styles from './PageHead.module.css'

// A page's title in the album look (owner's pick, mockup 1, 2026-12-23), its main action on the right.
export function PageHead({ title, line, children }: { title: string; line?: ReactNode; children?: ReactNode }) {
  return (
    <div className={styles.head}>
      <div>
        <h1 className={styles.title}>{title}</h1>
        {line && <p className={styles.line}>{line}</p>}
      </div>
      {children && <div className={styles.actions}>{children}</div>}
    </div>
  )
}
