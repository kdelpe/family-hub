import { useMutation } from '@tanstack/react-query'

import { sameSession, sessionGeneration } from '../../api/auth'
import { type ContactMethod, type ContactOwner, kindOf, updateContact } from '../../api/contacts'
import { refusedMessage } from '../../lib/errorMessage'
import { useContactSaved } from '../../lib/useContactSaved'
import styles from './ContactSwitch.module.css'

// Lets other controls wait while a switch saves (useIsMutating): one row's, or with no id, any row's.
export const contactSwitchKey = (contactId?: string) => (contactId ? (['contact-switch', contactId] as const) : (['contact-switch'] as const))

const statuses = { on_request: 'Family can ask', family: 'Visible to family' }

// A contact row off ("Only me", or "Hidden" when an admin edits someone else's) or on for the family. A phone or
// WhatsApp is then only asked for, never shown (§5.2); an address is always off (owner, 2026-12-21). Saves as soon as
// it's flipped.
export function ContactSwitch({
  owner,
  contact,
  labelledBy,
  size = 'regular',
}: {
  owner: ContactOwner
  contact: ContactMethod
  labelledBy: string
  // First setup's mockup draws it a little tighter than My profile's.
  size?: 'regular' | 'small'
}) {
  const { saved, onError } = useContactSaved(owner)
  const on = contact.visibility !== 'hidden'
  const fixed = contact.kind === 'address' && !on
  // Turning off always works; only turning a phone or WhatsApp on needs someone to answer requests.
  const cantAsk = !on && owner.askable === false && kindOf(contact) !== null
  const toggle = useMutation({
    mutationKey: contactSwitchKey(contact.id),
    mutationFn: () => updateContact(owner, contact.id, { visibility: on ? 'hidden' : kindOf(contact) ? 'on_request' : 'family' }),
    onMutate: sessionGeneration,
    onSuccess: (row, _, since) => sameSession(since) && saved((rows) => rows.map((r) => (r.id === row.id ? row : r))),
    onError,
  })
  const statusId = `${labelledBy}-status`

  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={labelledBy}
        aria-describedby={statusId}
        aria-disabled={toggle.isPending || cantAsk || fixed || undefined}
        title={fixed ? (owner.mine ? 'Only you see your address' : 'An address is never shared') : undefined}
        onClick={() => !toggle.isPending && !cantAsk && !fixed && toggle.mutate()}
        className={[styles.switch, size === 'small' && styles.small, fixed && styles.fixed].filter(Boolean).join(' ')}
      >
        <span aria-hidden="true" className={styles.track}>
          <span className={styles.knob} />
        </span>
        {/* The tone lets a page draw the status as a coloured pill (My profile's, 2026-12-20). */}
        <span id={statusId} data-tone={cantAsk || !on ? 'off' : contact.visibility === 'family' ? 'family' : 'ask'} className={styles.status}>
          {cantAsk
            ? 'Hidden: needs a login to ask'
            : contact.visibility === 'hidden'
              ? owner.mine
                ? 'Only me'
                : 'Hidden'
              : statuses[contact.visibility]}
        </span>
      </button>
      {toggle.isError && (
        <p role="alert" className={styles.error}>
          {refusedMessage(toggle.error)}
        </p>
      )}
    </>
  )
}
