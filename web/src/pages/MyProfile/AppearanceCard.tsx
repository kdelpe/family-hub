import { useTheme } from '../../lib/theme'
import styles from './MyProfile.module.css'
import { OnOffSwitch } from './OnOffSwitch'

// Light or dark for the whole site, saved in this browser (design-notes §1).
export function AppearanceCard() {
  const [theme, setTheme] = useTheme()
  const dark = theme === 'dark'
  return (
    <section aria-labelledby="mp-appearance" className={styles.card}>
      <h2 id="mp-appearance" className={styles.cardTitle}>
        Appearance
      </h2>
      <div className={styles.settingRow}>
        <div className={styles.settingText}>
          <span id="mp-dark" className={styles.settingLabel}>
            Dark mode
          </span>
          <span id="mp-dark-hint" className={styles.muted}>
            Off keeps everything light. For now, only the sign-in pages have a dark look. Saved on this device.
          </span>
        </div>
        <OnOffSwitch on={dark} labelledBy="mp-dark" describedBy="mp-dark-hint" onToggle={() => setTheme(dark ? 'light' : 'dark')} />
      </div>
    </section>
  )
}
