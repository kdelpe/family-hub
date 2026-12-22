import { m } from 'motion/react'
import type { ReactNode } from 'react'

import { type DateDraft, dateHint, dateOf, precisions } from './dateDraft'
import styles from './DateWithPrecision.module.css'

const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

// A date as exact as it's known (Exact day · Month · Year · About), as New event and Add a story ask for it.
// id names the hint, and the sliding pill's layout, so two on a page don't meet.
export function DateWithPrecision({ id, legend, draft, onChange }: { id: string; legend: ReactNode; draft: DateDraft; onChange: (update: (d: DateDraft) => DateDraft) => void }) {
  const date = dateOf(draft)
  const hint = `${id}-hint`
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
              // Switching away drops a half-typed day the picker never reported, so its flag goes too. Switching to an exact
              // day from a year already given waits for the day, rather than clearing the date unasked.
              // Leaving an exact day keeps its year and month for the coarser boxes.
              onClick={() =>
                onChange((d) => ({
                  ...d,
                  ...(d.precision === 'day' && p.id !== 'day' && /^\d{4}-\d{2}-\d{2}$/.test(d.day) && { year: d.day.slice(0, 4), month: d.day.slice(5, 7) }),
                  precision: p.id,
                  dayUnfinished: d.precision === p.id ? d.dayUnfinished : p.id === 'day' && d.day === '' && d.year !== '',
                }))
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
            aria-invalid={date === 'invalid'}
            aria-describedby={date === 'invalid' ? hint : undefined}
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
              aria-invalid={date === 'invalid'}
              aria-describedby={date === 'invalid' ? hint : undefined}
              className={`${styles.input} ${styles.yearInput}`}
            />
          </>
        )}
      </div>
      {date === 'invalid' && (
        <span id={hint} className={styles.hint}>
          {dateHint(draft)}
        </span>
      )}
    </fieldset>
  )
}
