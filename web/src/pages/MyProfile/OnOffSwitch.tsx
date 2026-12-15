import switchStyles from '../../components/ContactSwitch/ContactSwitch.module.css'
import styles from './MyProfile.module.css'

// A setting's On/Off switch on My profile, in the contact rows' look.
export function OnOffSwitch({
  on,
  pending = false,
  labelledBy,
  describedBy,
  onToggle,
}: {
  on: boolean
  pending?: boolean
  labelledBy: string
  describedBy: string
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-disabled={pending || undefined}
      onClick={() => !pending && onToggle()}
      className={switchStyles.switch}
    >
      <span aria-hidden="true" className={switchStyles.track}>
        <span className={switchStyles.knob} />
      </span>
      <span className={`${switchStyles.status} ${styles.settingStatus}`}>{on ? 'On' : 'Off'}</span>
    </button>
  )
}
