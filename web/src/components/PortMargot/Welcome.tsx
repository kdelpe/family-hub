import styles from './Welcome.module.css'

export function Welcome() {
  return (
    <>
      <h1 lang="ht" className={styles.title}>Lakay <span>Se Lakay</span></h1>
      <p className={styles.place}>Our family’s roots from Port-Margot, Haiti</p>
    </>
  )
}
