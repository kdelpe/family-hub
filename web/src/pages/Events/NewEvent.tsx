import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, m, useIsPresent } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

import { sameSession, sessionGeneration } from '../../api/auth'
import { createEvent, createEventKey, eventKeys, type NewEvent as NewEventBody, type FamilyEvent } from '../../api/events'
import { dateOf, emptyDate } from '../../components/DateWithPrecision/dateDraft'
import { DateWithPrecision } from '../../components/DateWithPrecision/DateWithPrecision'
import { refusedMessage } from '../../lib/errorMessage'
import { useMotionPaused, useReducedMotion } from '../../lib/motion'
import styles from './Events.module.css'

const savedHold = 700

// The + New event panel (design-notes §4.5): admins only, inline above the timeline.
export function NewEvent({ onClose, onSaved }: { onClose: () => void; onSaved: (saved: FamilyEvent) => void }) {
  const queryClient = useQueryClient()
  const [title, setTitle] = useState('')
  const [place, setPlace] = useState('')
  const [draft, setDraft] = useState(emptyDate)
  const [story, setStory] = useState('')
  const first = useRef<HTMLInputElement>(null)

  useEffect(() => first.current?.focus(), [])

  // The saved event's title, once saved.
  const [done, setDone] = useState<FamilyEvent | null>(null)
  // Closed during the hold some other way, it no longer reports the save as closing it.
  const hold = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(hold.current), [])
  // Closing, it stays mounted for the slide away: the hold ends now, and its controls take no more input.
  const present = useIsPresent()
  useEffect(() => {
    if (!present) {
      clearTimeout(hold.current)
    }
  }, [present])
  const reduced = useReducedMotion()
  const [motionPaused] = useMotionPaused()
  const save = useMutation({
    mutationKey: createEventKey,
    mutationFn: (body: NewEventBody) => createEvent(body),
    onMutate: sessionGeneration,
    // Saved once the list has it, so Events can show its chapter; nothing of it once someone else is signed in.
    onSuccess: async (saved, _, since) => {
      if (!sameSession(since)) {
        return
      }
      await queryClient.invalidateQueries({ queryKey: eventKeys.all })
      if (sameSession(since)) {
        setDone(saved)
      }
    },
  })

  const date = dateOf(draft)
  const canSave = title.trim() !== '' && date !== 'invalid' && !save.isPending && !done

  const submit = () => {
    if (!canSave) {
      return
    }
    save.mutate({
      title: title.trim(),
      ...(date && { date, date_precision: draft.precision }),
      ...(place.trim() && { location: place.trim() }),
      ...(story.trim() && { description: story.trim() }),
      // People are tagged on photos instead, once they arrive (owner's call, 2026-11-25).
      person_ids: [],
    })
  }

  return (
    <section aria-labelledby="ev-new" aria-busy={save.isPending} inert={!present} className={styles.panel}>
      {/* Locked while saving: an edit made now would be lost when the saved panel closes. */}
      <fieldset disabled={save.isPending || done !== null} className={styles.locked}>
        <div className={styles.panelHead}>
          <h2 id="ev-new" className={styles.panelTitle}>
            New event
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className={`pill ${styles.close}`}>
            ×
          </button>
        </div>
        <div className={styles.pair}>
          <div className={styles.field}>
            <label htmlFor="ev-title" className={styles.label}>
              What happened?
            </label>
            <input
              ref={first}
              id="ev-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Rose’s 90th birthday"
              maxLength={200}
              className={styles.input}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="ev-place" className={styles.label}>
              Where?
            </label>
            <input id="ev-place" type="text" value={place} onChange={(e) => setPlace(e.target.value)} maxLength={200} className={styles.input} />
          </div>
        </div>
        <DateWithPrecision id="ev-date" legend="When?" draft={draft} onChange={setDraft} />
      <div className={styles.field}>
        <label htmlFor="ev-text" className={styles.label}>
          Tell the story <span className={styles.optional}>(optional)</span>
        </label>
        <textarea id="ev-text" rows={2} value={story} onChange={(e) => setStory(e.target.value)} maxLength={5000} className={styles.textarea} />
      </div>
      {save.isError && <p role="alert">{refusedMessage(save.error)}</p>}
      <div className={styles.actions}>
        <button type="button" onClick={onClose} className={`pill ${styles.cancel}`}>
          Cancel
        </button>
        <button type="button" onClick={submit} disabled={!canSave} className={`pill ${styles.save} ${done ? styles.saveDone : ''}`}>
          <AnimatePresence mode="wait" initial={false}>
            {done ? (
              <m.span key="done" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className={styles.saveFace}>
                {/* The check shows for its full moment, counted from when it's on screen, before the panel closes. */}
                <OnShown
                  run={() => {
                    // StrictMode runs this twice in development; only one hold may be left to close the panel.
                    clearTimeout(hold.current)
                    hold.current = setTimeout(() => onSaved(done), savedHold)
                  }}
                />
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                  <m.path
                    d="M5 12l5 5 9-10"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: reduced || motionPaused ? 0 : 0.35 }}
                  />
                </svg>
                Saved
              </m.span>
            ) : save.isPending ? (
              <m.span key="saving" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className={styles.saveFace}>
                <span className="visually-hidden">Saving…</span>
                {[0, 1, 2].map((i) => (
                  <m.i
                    key={i}
                    aria-hidden="true"
                    className={styles.saveDot}
                    animate={{ y: [0, -5, 0] }}
                    transition={{ duration: 0.6, repeat: Infinity, delay: i * 0.12 }}
                  />
                ))}
              </m.span>
            ) : (
              <m.span key="idle" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className={styles.saveFace}>
                Save event
              </m.span>
            )}
          </AnimatePresence>
        </button>
      </div>
      </fieldset>
    </section>
  )
}

function OnShown({ run }: { run: () => void }) {
  const once = useRef(run)
  useEffect(() => once.current(), [])
  return null
}
