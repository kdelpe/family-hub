import type { DatePrecision } from '../../api/events'

export const precisions: { id: DatePrecision; label: string }[] = [
  { id: 'day', label: 'Exact day' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
  { id: 'circa', label: 'About' },
]

// dayUnfinished: the date picker holds part of a date, which it reports as an empty value.
export type DateDraft = { precision: DatePrecision; day: string; dayUnfinished: boolean; month: string; year: string }

export const emptyDate = (precision: DatePrecision = 'day'): DateDraft => ({ precision, day: '', dayUnfinished: false, month: '', year: '' })

// A saved date back into the field: "YYYY-MM-DD", "YYYY-MM" or "YYYY", read with its precision.
export function dateDraft(date: string | null, precision: DatePrecision | null, fallback: DatePrecision = 'day'): DateDraft {
  const [year = '', month = '', day = ''] = date?.split('-') ?? []
  if (!date || !precision) {
    return emptyDate(fallback)
  }
  return { precision, day: precision === 'day' ? `${year}-${month}-${day}` : '', dayUnfinished: false, month: precision === 'month' ? month : '', year }
}

// The date as the API takes it, null when none was given, or 'invalid' when what's typed isn't one yet.
export function dateOf({ precision, day, dayUnfinished, month, year }: DateDraft): string | null | 'invalid' {
  if (precision === 'day') {
    // The picker can report a five-digit year the API won't take.
    return dayUnfinished || (day !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(day)) ? 'invalid' : day || null
  }
  if (year === '' && (precision !== 'month' || month === '')) {
    return null
  }
  if (!/^\d{4}$/.test(year) || year === '0000') {
    return 'invalid'
  }
  if (precision === 'month') {
    return month ? `${year}-${month}` : 'invalid'
  }
  return year
}

// What to fix in a date dateOf calls 'invalid'.
export const dateHint = ({ precision, month }: DateDraft) =>
  precision === 'day'
    ? 'Finish the date, or clear it.'
    : precision === 'month' && month === ''
      ? 'Pick the month too.'
      : 'Write the year with four digits, like 1965.'
