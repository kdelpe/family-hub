import * as Dialog from '@radix-ui/react-dialog'
import { useIsMutating, useMutation, useQuery } from '@tanstack/react-query'
import { type FormEvent, useId, useRef, useState } from 'react'

import {
  addContact,
  type ContactMethod,
  type ContactOwner,
  editableContactsQuery,
  type NewContact,
  NotYoursError,
  RelinkedError,
  removeContact,
  updateContact,
} from '../../api/contacts'
import { sameSession, sessionGeneration } from '../../api/auth'
import { BrandLogo, hasBrandLogo } from '../../components/BrandLogo/BrandLogo'
import { ContactSwitch, contactSwitchKey } from '../../components/ContactSwitch/ContactSwitch'
import dialog from '../../components/PhotoDialog/PhotoDialog.module.css'
import { errorMessage, refusedMessage } from '../../lib/errorMessage'
import { byType, contactTypes as types, typeName, typeOf } from '../../lib/contactTypes'
import { type Address, countries, emptyAddress, joinAddress, splitAddress } from '../../lib/address'
import { formatPhone } from '../../lib/phone'
import { useContactSaved } from '../../lib/useContactSaved'
import styles from './MyProfile.module.css'

// Your own on My profile, with a hint on who decides what's shared; anyone's on their profile, for an admin, without one
// (owner, 2026-12-20).
export function ContactDetails({ owner, hint }: { owner: ContactOwner; hint?: string }) {
  const contacts = useQuery(editableContactsQuery(owner))
  const [adding, setAdding] = useState(false)
  // Held open while a save runs, so its answer, or its failure, is never missed.
  const addBusy = useIsMutating({ mutationKey: addKey(owner) }) > 0
  // Each open editor stands alone, so opening another never closes one mid-save.
  const [editing, setEditing] = useState<ReadonlySet<string>>(new Set())
  const edit = (id: string, open: boolean) =>
    setEditing((ids) => {
      const next = new Set(ids)
      if (open) {
        next.add(id)
      } else {
        next.delete(id)
      }
      return next
    })

  return (
    <section aria-labelledby="mp-contact" className={styles.contactsSection}>
      {/* In a dialog, so the list never grows, with "Save and add another" for several (owner, 2026-12-19). "+ Add" beside
          the title is its Trigger (owner's pick A1 sunset, 2026-12-20), so closing it hands focus back there. */}
      <Dialog.Root open={adding} onOpenChange={(next) => (next ? setAdding(true) : !addBusy && setAdding(false))}>
        <div className={styles.contactsHead}>
          <div className={styles.cardHeading}>
            <h2 id="mp-contact" className={styles.cardTitle}>
              Contact info
            </h2>
            {hint && <span className={styles.muted}>{hint}</span>}
          </div>
          {contacts.isSuccess && (
            <Dialog.Trigger asChild>
              <button type="button" aria-label="Add a contact" className={`pill ${styles.addSmall}`}>
                <span aria-hidden="true">+</span> Add
              </button>
            </Dialog.Trigger>
          )}
        </div>
        {(contacts.isPending || contacts.error instanceof RelinkedError) && <p className={styles.muted}>Loading…</p>}
        {contacts.isError && !(contacts.error instanceof RelinkedError) && <p role="alert">{errorMessage(contacts.error)}</p>}
        <div className={styles.contactList}>
          {(contacts.data && !(contacts.error instanceof NotYoursError) ? [...contacts.data].sort(byType) : []).map((c) =>
            editing.has(c.id) ? (
              <ContactForm key={c.id} owner={owner} contact={c} onDone={() => edit(c.id, false)} />
            ) : (
              <ContactRow key={c.id} owner={owner} contact={c} onEdit={() => edit(c.id, true)} />
            ),
          )}
        </div>
        <Dialog.Portal>
          <Dialog.Overlay className={dialog.scrim} />
          <Dialog.Content
            aria-describedby={undefined}
            onOpenAutoFocus={(e) => {
              e.preventDefault()
              ;(e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>('input, textarea')?.focus()
            }}
            className={`${dialog.dialog} ${styles.formDialog}`}
          >
            <Dialog.Title className={dialog.title}>Add a contact</Dialog.Title>
            <ContactForm owner={owner} onDone={() => setAdding(false)} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  )
}

const addKey = (owner: ContactOwner) => ['contacts', 'add', owner.personId] as const

function ContactRow({ owner, contact, onEdit }: { owner: ContactOwner; contact: ContactMethod; onEdit: () => void }) {
  const id = useId()
  // Not while the switch saves: the two answers would race to update this row.
  const switching = useIsMutating({ mutationKey: contactSwitchKey(contact.id) }) > 0

  return (
    // An icon, the value, then its type with a pencil to edit (owner's pick, 2026-12-19).
    <div className={styles.contact}>
      <span aria-hidden="true" data-tone={iconTone(contact)} className={styles.contactIcon}>
        <ContactIcon contact={contact} />
      </span>
      <div className={styles.contactText}>
        <span className={styles.contactValue}>{contact.value}</span>
        <span className={styles.labelLine}>
          <span id={`${id}-label`} className={styles.contactLabel}>
            {contact.label ?? typeName(contact)}
          </span>
          <button
            type="button"
            onClick={() => !switching && onEdit()}
            aria-disabled={switching || undefined}
            aria-label={`Edit ${contact.label ?? typeName(contact)}`}
            className={styles.pencil}
          >
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24">
              <path d="M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4" />
            </svg>
          </button>
        </span>
      </div>
      <ContactSwitch owner={owner} contact={contact} labelledBy={`${id}-label`} />
    </div>
  )
}

function ContactForm({ owner, contact: shown, onDone }: { owner: ContactOwner; contact?: ContactMethod; onDone: () => void }) {
  const id = useId()
  // As it was when editing opened: a save sends only what changed since, so it can't undo a newer edit.
  const [contact] = useState(shown)
  const { saved, onError } = useContactSaved(owner)
  const [typeId, setTypeId] = useState(contact ? (typeOf(contact)?.id ?? 'other-kind') : 'phone')
  const [label, setLabel] = useState(contact?.label ?? '')
  const [value, setValue] = useState(contact?.value ?? '')
  const [address, setAddress] = useState(() => (contact?.kind === 'address' && splitAddress(contact.value)) || emptyAddress)
  // One saved before the parts, or not in their shape, is edited as the text it is, never guessed into the boxes.
  const [asText] = useState(() => contact?.kind === 'address' && splitAddress(contact.value) === null)
  // The street and city, checked here: the server only sees the joined text.
  const [incomplete, setIncomplete] = useState(false)
  // A second step, since a removed row and who it was shared with can't be brought back.
  const [confirming, setConfirming] = useState(false)
  // What "Save and add another" last added, said aloud and shown under the buttons.
  const [added, setAdded] = useState('')
  // Set just before a save; saves never overlap, so it's still that save's when the answer comes.
  const another = useRef(false)
  const type = types.find((t) => t.id === typeId) ?? types[0]!
  const addable = types.filter((t) => t.addable !== false)
  const isPhone = type.kind === 'phone' || type.platform === 'whatsapp'
  const isAddress = type.kind === 'address'
  const inParts = isAddress && !asText
  const text = inParts ? joinAddress(address) : value
  // Only a phone's box shows, so one typed before switching type, or saved before, is never sent unseen.
  const labelText = type.kind === 'phone' ? label.trim() || null : (contact?.label ?? null)
  const setPart = (part: keyof Address, to: string) => {
    setAddress((a) => ({ ...a, [part]: to }))
    setIncomplete(false)
  }

  const save = useMutation({
    ...(!contact && { mutationKey: addKey(owner) }),
    mutationFn: () => {
      const fields = { label: labelText, value: text }
      if (contact) {
        return updateContact(owner, contact.id, {
          ...(fields.label !== contact.label && { label: fields.label }),
          ...(fields.value !== contact.value && { value: fields.value }),
        })
      }
      // New rows start hidden (design-notes §5, rule 6), an admin's for someone else too (architecture §5.2).
      const row: NewContact = { kind: type.kind, platform: type.platform, visibility: 'hidden', ...fields }
      return addContact(owner, row)
    },
    onMutate: sessionGeneration,
    onSuccess: (row, _, since) => {
      if (sameSession(since)) {
        saved((rows) => (contact ? rows.map((r) => (r.id === row.id ? row : r)) : [...rows, row]))
        if (!another.current) {
          onDone()
          return
        }
        setValue('')
        setAddress((a) => ({ ...emptyAddress, country: a.country }))
        setLabel('')
        setAdded(`Added ${row.label ?? typeName(row)}.`)
        document.getElementById(`${id}-value`)?.focus()
      }
    },
    onError,
  })
  const remove = useMutation({
    mutationFn: () => removeContact(owner, contact!.id),
    onMutate: sessionGeneration,
    onSuccess: (_, __, since) => {
      if (sameSession(since)) {
        saved((rows) => rows.filter((r) => r.id !== contact!.id))
        onDone()
      }
    },
    onError,
  })
  const busy = save.isPending || remove.isPending
  // Each try clears the other's error, so the one shown is always the latest.
  const failed = save.error ?? remove.error

  const submit = (andAnother: boolean) => {
    if (busy) {
      return
    }
    if (inParts && (!address.street.trim() || !address.city.trim())) {
      setIncomplete(true)
      return
    }
    if (contact && text === contact.value && labelText === contact.label) {
      onDone()
      return
    }
    remove.reset()
    setAdded('')
    another.current = andAnother
    save.mutate()
  }
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    submit(false)
  }

  return (
    // noValidate: the server's message says what's wrong more plainly than the browser's bubble.
    <form
      noValidate
      className={contact ? styles.contactForm : styles.addForm}
      onSubmit={onSubmit}
      aria-label={contact ? `Edit ${typeName(contact)}` : 'Add a contact'}
    >
      {!contact && (
        // Words for phone, email and address; the platforms' logos alone, named on hover and to screen readers.
        <div role="group" aria-label="Type" className={styles.typeChips}>
          {[addable.filter((t) => t.kind !== 'social'), addable.filter((t) => t.kind === 'social')].map((line, i) => (
            <div key={i} className={styles.typeLine}>
              {line.map((t) => {
                const logo = hasBrandLogo(t.platform)
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={t.id === typeId}
                    {...(logo && { 'aria-label': t.name, title: t.name })}
                    onClick={() => {
                      if (busy || t.id === typeId) {
                        return
                      }
                      setTypeId(t.id)
                      setValue('')
                      setAddress(emptyAddress)
                      setIncomplete(false)
                      save.reset()
                    }}
                    className={`pill ${logo ? styles.typeLogo : styles.typeChip}`}
                  >
                    {logo ? <BrandLogo platform={t.platform!} size={22} /> : <ContactIcon contact={t} />}
                    {!logo && t.name}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      )}
      {inParts ? (
        <AddressFields id={id} address={address} adding={!contact} busy={busy} onChange={setPart} />
      ) : isAddress ? (
        <div className={styles.field}>
          <label htmlFor={`${id}-value`} className={styles.label}>
            Address
          </label>
          <textarea
            id={`${id}-value`}
            rows={3}
            required
            readOnly={busy}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className={`${styles.input} ${styles.textarea}`}
          />
        </div>
      ) : (
        <div className={styles.field}>
          <label htmlFor={`${id}-value`} className={styles.label}>
            {contact ? typeName(contact) : type.platform === 'other' ? 'Handle or Link' : type.kind === 'social' ? `${type.name} Handle or Link` : type.name}
          </label>
          <input
            id={`${id}-value`}
            type={type.kind === 'email' ? 'email' : isPhone ? 'tel' : 'text'}
            required
            readOnly={busy}
            value={value}
            placeholder={type.hint}
            // Only while typing at the end: regrouping mid-number would throw the cursor to the end.
            onChange={(e) => {
              const atEnd = e.target.selectionStart === null || e.target.selectionStart === e.target.value.length
              setValue(isPhone && atEnd ? formatPhone(e.target.value) : e.target.value)
            }}
            className={styles.input}
          />
        </div>
      )}
      {/* Only phones: people rarely have two of anything else (owner, 2026-12-19). A label saved before stays. */}
      {type.kind === 'phone' && (
        <div className={styles.field}>
          <label htmlFor={`${id}-label`} className={styles.label}>
            Label <span className={styles.optional}>(optional)</span>
          </label>
          <input
            id={`${id}-label`}
            readOnly={busy}
            value={label}
            placeholder="Like Mobile or Work"
            onChange={(e) => setLabel(e.target.value)}
            className={styles.input}
          />
        </div>
      )}
      {incomplete && (
        <p role="alert" className={styles.formError}>
          Enter the street and the city.
        </p>
      )}
      {failed && !incomplete && (
        <p role="alert" className={styles.formError}>
          {refusedMessage(failed)}
        </p>
      )}
      {confirming ? (
        <div role="group" aria-label="Remove this contact?" className={styles.actions}>
          <span className={styles.confirm}>Remove this {typeName(contact!).toLowerCase()}?</span>
          <button
            type="button"
            onClick={() => {
              if (!busy) {
                save.reset()
                remove.mutate()
              }
            }}
            aria-disabled={busy || undefined}
            className={`pill ${styles.save}`}
          >
            Yes, remove
          </button>
          <button
            type="button"
            onClick={() => !busy && setConfirming(false)}
            aria-disabled={busy || undefined}
            className={`pill ${styles.cancel}`}
          >
            Keep it
          </button>
        </div>
      ) : (
      <div className={styles.actions}>
        <button type="submit" aria-disabled={busy || undefined} className={`pill ${styles.save}`}>
          Save
        </button>
        {!contact && (
          <button type="button" onClick={() => submit(true)} aria-disabled={busy || undefined} className={`pill ${styles.cancel}`}>
            Save and add another
          </button>
        )}
        {/* Held while a save runs, so its answer, or its failure, is never missed. */}
        <button
          type="button"
          onClick={() => !busy && onDone()}
          aria-disabled={busy || undefined}
          className={`pill ${styles.cancel}`}
        >
          {added ? 'Done' : 'Cancel'}
        </button>
        {contact && (
          <button type="button" onClick={() => !busy && setConfirming(true)} aria-disabled={busy || undefined} className={styles.remove}>
            Remove
          </button>
        )}
      </div>
      )}
      {!contact && (
        <p role="status" className={styles.small}>
          {added}
        </p>
      )}
    </form>
  )
}

// Asked in parts, kept as one text (lib/address), so every page shows it as before (owner, 2026-12-19).
function AddressFields({
  id,
  address,
  adding,
  busy,
  onChange,
}: {
  id: string
  address: Address
  adding: boolean
  busy: boolean
  onChange: (part: keyof Address, to: string) => void
}) {
  // need: 'yes', 'marked' (says "(optional)") or 'quiet' (may stay blank, unmarked: not every country has them).
  const box = (part: keyof Address, label: string, autoComplete: string, need: 'yes' | 'marked' | 'quiet' = 'yes', fieldId = `${id}-${part}`) => (
    <div className={styles.field}>
      <label htmlFor={fieldId} className={styles.label}>
        {label} {need === 'marked' && <span className={styles.optional}>(optional)</span>}
      </label>
      <input
        id={fieldId}
        required={need === 'yes'}
        readOnly={busy}
        autoComplete={autoComplete}
        value={address[part]}
        onChange={(e) => onChange(part, e.target.value)}
        className={styles.input}
      />
    </div>
  )
  // Optional as a whole, being private (owner, 2026-12-21); one started still needs its street and city.
  return (
    <fieldset className={styles.addressFields}>
      {adding && (
        <legend className={styles.label}>
          Address <span className={styles.optional}>(optional)</span>
        </legend>
      )}
      {box('street', 'Street Address', 'address-line1', 'yes', `${id}-value`)}
      {box('apt', 'Apt, Suite, Unit', 'address-line2', 'marked')}
      <div className={styles.nameFields}>
        {box('city', 'City', 'address-level2')}
        {box('region', 'State, Province or Region', 'address-level1', 'quiet')}
      </div>
      <div className={styles.nameFields}>
        {box('postal', 'ZIP or Postal Code', 'postal-code', 'quiet')}
        <div className={styles.field}>
          <label htmlFor={`${id}-country`} className={styles.label}>
            Country
          </label>
          <select
            id={`${id}-country`}
            disabled={busy}
            autoComplete="country-name"
            value={address.country}
            onChange={(e) => onChange('country', e.target.value)}
            className={styles.input}
          >
            {countries.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>
    </fieldset>
  )
}

// Plain line icons for now; the platforms' own logos may come later (owner, 2026-11-21).
// Which tinted circle a contact's icon sits in (owner's pick A1 sunset, 2026-12-20): a brand's logo on white.
export const iconTone = (contact: Pick<ContactMethod, 'kind' | 'platform'>) =>
  hasBrandLogo(contact.platform) ? 'logo' : contact.kind === 'phone' || contact.kind === 'email' || contact.kind === 'address' ? contact.kind : undefined

export function ContactIcon({ contact }: { contact: Pick<ContactMethod, 'kind' | 'platform'> }) {
  if (hasBrandLogo(contact.platform)) {
    return <BrandLogo platform={contact.platform!} size={20} />
  }
  const shape =
    contact.kind === 'phone' ? (
      <path d="M6 3h4l2 5-2.5 1.5a11 11 0 0 0 5 5L16 12l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2z" />
    ) : contact.kind === 'email' ? (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="M3 7l9 6 9-6" />
      </>
    ) : contact.kind === 'address' ? (
      <path d="M3 11l9-7 9 7 M5 10v10h14V10 M10 20v-6h4v6" />
    ) : contact.kind === 'social' ? (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1" />
      </>
    ) : (
      <circle cx="12" cy="12" r="3" />
    )
  return (
    <svg width="18" height="18" viewBox="0 0 24 24">
      {shape}
    </svg>
  )
}
