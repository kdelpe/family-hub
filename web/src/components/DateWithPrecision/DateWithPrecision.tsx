import { m } from 'motion/react'
import type { ReactNode } from 'react'

import { type DateDraft, dateHint, dateOf, precisions } from './dateDraft'
import styles from './DateWithPrecision.module.css'

const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

// A date as exact as it's known (Exact day · Month · Year · About), as New event and Add a story ask for it.
// id names the hint, and the sliding pill's layout, so two on a page don't meet.
// problem: what's wrong with a real date (one in the future, say), shown and announced like the date's own hint.
export function DateWithPrecision({
  id,
  legend,
  draft,
  onChange,
  problem = null,
}: {
  id: string
  legend: ReactNode
  draft: DateDraft
  onChange: (update: (d: DateDraft) => DateDraft) => void
  problem?: string | null
}) {
  const date = dateOf(draft)
  const hint = `${id}-hint`
  const message = date === 'invalid' ? dateHint(draft) : problem
  const invalid = message !== null
  return (
    <fieldset className={styles.when}>
      <legend className={styles.label}>{legend}</legend>
      <div className={styles.whenRow}>
        <div role="group" aria-label="How exact is the date?" className={styles.switch}>
          {precisions.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={draft.precision === p.id}
              // As Edit details does: leaving an exact day keeps its year and month, a cleared one keeps nothing, and one still
              // being picked keeps what was there before. Switching to an exact day from a year waits for the day.
              onClick={() =>
                onChange((d) => {
                  if (d.precision === p.id) {
                    return d
                  }
                  const whole = /^\d{4}-\d{2}-\d{2}$/.test(d.day)
                  const keep = (from: string, kept: string) => (d.precision !== 'day' ? kept : whole ? from : d.dayUnfinished ? kept : '')
                  const year = keep(d.day.slice(0, 4), d.year)
                  const month = keep(d.day.slice(5, 7), d.month)
                  return { precision: p.id, day: '', dayUnfinished: p.id === 'day' && year !== '', month, year }
                })
              }
              className={styles.switchOption}
            >
              {draft.precision === p.id && (
                <m.span layoutId={`${id}-precision`} className={styles.switchPill} transition={{ type: 'spring', stiffness: 420, damping: 34 }} />
              )}
              <span className={styles.switchLabel}>{p.label}</span>
            </button>
          ))}
        </div>
        {draft.precision === 'day' ? (
          <input
            type="date"
            aria-label="Date"
            value={draft.day}
            onChange={(e) => onChange((d) => ({ ...d, day: e.target.value, dayUnfinished: e.target.validity.badInput }))}
            // A half-typed date fires no change event, only input.
            onInput={(e) => {
              const { value, validity } = e.currentTarget
              onChange((d) => ({ ...d, day: value, dayUnfinished: validity.badInput }))
            }}
            aria-invalid={invalid}
            aria-describedby={invalid ? hint : undefined}
            className={`${styles.input} ${styles.dateInput}`}
          />
        ) : (
          <>
            {draft.precision === 'month' && (
              <select
                aria-label="Month"
                value={draft.month}
                onChange={(e) => onChange((d) => ({ ...d, month: e.target.value }))}
                className={`${styles.input} ${styles.monthInput}`}
              >
                <option value="">Month</option>
                {months.map((name, i) => (
                  <option key={name} value={String(i + 1).padStart(2, '0')}>
                    {name}
                  </option>
                ))}
              </select>
            )}
            <input
              type="text"
              inputMode="numeric"
              aria-label={draft.precision === 'circa' ? 'About which year' : 'Year'}
              placeholder={draft.precision === 'circa' ? 'e.g. 1965' : 'Year'}
              maxLength={4}
              value={draft.year}
              onChange={(e) => onChange((d) => ({ ...d, year: e.target.value.replace(/\D/g, '') }))}
              aria-invalid={invalid}
              aria-describedby={invalid ? hint : undefined}
              className={`${styles.input} ${styles.yearInput}`}
            />
          </>
        )}
      </div>
      {invalid && (
        <span id={hint} className={styles.hint}>
          {message}
        </span>
      )}
    </fieldset>
  )
}
