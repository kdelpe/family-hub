import { useIsMutating, useMutation, useQuery } from '@tanstack/react-query'
import { type FormEvent, useId, useState } from 'react'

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
import { ContactSwitch, contactSwitchKey } from '../../components/ContactSwitch/ContactSwitch'
import { errorMessage, refusedMessage } from '../../lib/errorMessage'
import { byType, contactTypes as types, typeName, typeOf } from '../../lib/contactTypes'
import { formatPhone } from '../../lib/phone'
import { useContactSaved } from '../../lib/useContactSaved'
import styles from './MyProfile.module.css'

// Your own on My profile; anyone's on an admin's Manage profile. hint says who decides what's shared.
export function ContactDetails({ owner, hint }: { owner: ContactOwner; hint: string }) {
  const contacts = useQuery(editableContactsQuery(owner))
  const [adding, setAdding] = useState(false)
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
    <section aria-labelledby="mp-contact" className={styles.card}>
      <div className={styles.cardHeading}>
        <h2 id="mp-contact" className={styles.cardTitle}>
          Contact details
        </h2>
        <span className={styles.muted}>{hint}</span>
      </div>
      {(contacts.isPending || contacts.error instanceof RelinkedError) && <p className={styles.muted}>Loading…</p>}
      {contacts.isError && !(contacts.error instanceof RelinkedError) && <p role="alert">{errorMessage(contacts.error)}</p>}
      {(contacts.data && !(contacts.error instanceof NotYoursError) ? [...contacts.data].sort(byType) : []).map((c) =>
        editing.has(c.id) ? (
          <ContactForm key={c.id} owner={owner} contact={c} onDone={() => edit(c.id, false)} />
        ) : (
          <ContactRow key={c.id} owner={owner} contact={c} onEdit={() => edit(c.id, true)} />
        ),
      )}
      {adding ? (
        <ContactForm owner={owner} onDone={() => setAdding(false)} />
      ) : (
        contacts.isSuccess && (
          <button type="button" onClick={() => setAdding(true)} className={`pill ${styles.add}`}>
            + Add a phone, email, address or social account
          </button>
        )
      )}
    </section>
  )
}

function ContactRow({ owner, contact, onEdit }: { owner: ContactOwner; contact: ContactMethod; onEdit: () => void }) {
  const id = useId()
  // Not while the switch saves: the two answers would race to update this row.
  const switching = useIsMutating({ mutationKey: contactSwitchKey(contact.id) }) > 0

  return (
    // An icon, the value, then its type with a pencil to edit (owner's pick, 2026-12-19).
    <div className={styles.contact}>
      <span aria-hidden="true" className={styles.contactIcon}>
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
  // A second step, since a removed row and who it was shared with can't be brought back.
  const [confirming, setConfirming] = useState(false)
  const type = types.find((t) => t.id === typeId) ?? types[0]!
  const isPhone = type.kind === 'phone' || type.platform === 'whatsapp'

  const save = useMutation({
    mutationFn: () => {
      const fields = { label: label.trim() || null, value }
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
        onDone()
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

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) {
      return
    }
    if (contact && value === contact.value && (label.trim() || null) === contact.label) {
      onDone()
      return
    }
    remove.reset()
    save.mutate()
  }

  return (
    // noValidate: the server's message says what's wrong more plainly than the browser's bubble.
    <form noValidate className={styles.contactForm} onSubmit={onSubmit} aria-label={contact ? `Edit ${typeName(contact)}` : 'Add a contact'}>
      {!contact && (
        <div className={styles.field}>
          <label htmlFor={`${id}-type`} className={styles.label}>
            Type
          </label>
          <select
            id={`${id}-type`}
            value={typeId}
            disabled={busy}
            onChange={(e) => {
              setTypeId(e.target.value)
              setValue('')
              save.reset()
            }}
            className={styles.input}
          >
            {types.filter((t) => t.addable !== false).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className={styles.field}>
        <label htmlFor={`${id}-value`} className={styles.label}>
          {contact ? typeName(contact) : type.kind === 'social' ? 'Handle or link' : type.name}
        </label>
        {type.kind === 'address' ? (
          <textarea
            id={`${id}-value`}
            rows={3}
            required
            readOnly={busy}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className={`${styles.input} ${styles.textarea}`}
          />
        ) : (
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
        )}
      </div>
      <div className={styles.field}>
        <label htmlFor={`${id}-label`} className={styles.label}>
          Label <span className={styles.optional}>(optional)</span>
        </label>
        <input
          id={`${id}-label`}
          readOnly={busy}
          value={label}
          placeholder={type.platform === 'other' ? 'Like Mastodon' : 'Like Mobile or Work'}
          onChange={(e) => setLabel(e.target.value)}
          className={styles.input}
        />
      </div>
      {failed && (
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
        {/* Held while a save runs, so its answer, or its failure, is never missed. */}
        <button
          type="button"
          onClick={() => !busy && onDone()}
          aria-disabled={busy || undefined}
          className={`pill ${styles.cancel}`}
        >
          Cancel
        </button>
        {contact && (
          <button type="button" onClick={() => !busy && setConfirming(true)} aria-disabled={busy || undefined} className={styles.remove}>
            Remove
          </button>
        )}
      </div>
      )}
    </form>
  )
}

// Plain line icons for now; the platforms' own logos may come later (owner, 2026-11-21).
function ContactIcon({ contact }: { contact: ContactMethod }) {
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
    ) : contact.platform === 'whatsapp' ? (
      <path d="M4 20l1.5-4A8 8 0 1 1 9 19.5z" />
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
