import type { Story } from '../../api/stories'
import { bornOn } from '../../lib/dates'

// The same person or story always gets the same colour.
export const pick = <T,>(list: T[], id: string) => list[[...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0) % list.length]!
export const stories = (n: number) => `${n} ${n === 1 ? 'story' : 'stories'}`
export const recorded = (s: Story) => bornOn(s.recorded_on, s.recorded_on_precision)

// "4:05", or "1:02:09" past an hour.
export function timestamp(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = String(seconds % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

// "Your father", from the tree's "Father"; "You" stays as it is.
export const yourRelation = (relation: string) => (relation === 'You' ? relation : `Your ${relation.toLowerCase()}`)

// "8:15" or "1:02:09" as seconds; null when it isn't a time.
export function seconds(time: string): number | null {
  // Minutes run past 59 only without hours ("105:30").
  const m = time.trim().match(/^(\d+):(\d{1,2}):(\d{2})$/) ?? time.trim().match(/^()(\d+):(\d{2})$/)
  if (!m) {
    return null
  }
  const [h, min, s] = [Number(m[1] || 0), Number(m[2]), Number(m[3])]
  const at = h * 3600 + min * 60 + s
  // The server takes up to a day.
  if (s > 59 || (m[1] !== '' && min > 59) || at > 86400) {
    return null
  }
  return at
}

// The box's rows: a textarea keeps Unicode line separators and lone carriage returns as breaks too.
export const transcriptRows = (text: string) => text.split(/\r\n|[\n\r\u2028\u2029]/)

// One line for each thing said; a line may start with its time ("8:15 Papa had gone ahead…"), or follow one on a line
// of its own, as copied transcripts often do. A line without one keeps the time before it.
export function parseTranscript(text: string): { at: number; text: string }[] {
  const lines: { at: number; text: string }[] = []
  let at = 0
  for (const raw of transcriptRows(text)) {
    const line = raw.trim()
    const alone = line ? seconds(line) : null
    if (alone !== null) {
      at = alone
      continue
    }
    const m = line.match(/^(\d+(?::\d{1,2})?:\d{2})\s+(.*)$/)
    const time = m ? seconds(m[1]!) : null
    if (m && time !== null) {
      at = time
      lines.push({ at, text: m[2]!.trim() })
    } else if (line) {
      lines.push({ at, text: line })
    }
  }
  return lines
}

// The lines back as Add a story shows them to edit; a line holding a break joins up, as each row is one line.
export const flatLine = (text: string) => text.replace(/\s*[\r\n\u2028\u2029]+\s*/g, ' ').trim()

export const transcriptText = (lines: { at: number; text: string }[]) => lines.map((l) => `${timestamp(l.at)} ${flatLine(l.text)}`).join('\n')

// The Add a story guide's topics (design-notes §4.7b), in its order.
export const topicOrder = ['Growing up', 'Moving & immigration', 'Weddings', 'Work', 'Recipes', 'Holidays']

// The lines under their chapters, in one pass: the server sends both in order. Lines before the first chapter have none.
export function byChapter(story: Pick<Story, 'chapters' | 'transcript'>) {
  const chapters = story.chapters ?? []
  const groups: { chapter: number; lines: { at: number; text: string }[] }[] = [{ chapter: -1, lines: [] }]
  let next = 0
  for (const line of story.transcript ?? []) {
    while (next < chapters.length && chapters[next]!.at <= line.at) {
      groups.push({ chapter: next++, lines: [] })
    }
    groups.at(-1)!.lines.push(line)
  }
  while (next < chapters.length) {
    groups.push({ chapter: next++, lines: [] })
  }
  return groups
}

type Line = { at: number; text: string }

// The transcript to save from the box, which shows each line's breaks as spaces. Left as stored (original non-null),
// it goes back exactly as stored. Edited, a row with an original's time and words takes that original's text. Rows
// retimed take, in order, the originals left with their words, but only when as many are left as rows want them:
// otherwise which is which is a guess, and a row is saved as typed rather than with another line's breaks.
export function transcriptFor(text: string, original: Line[] | null): Line[] {
  if (original && text === transcriptText(original)) {
    return original
  }
  const stored = original ?? []
  const flat = stored.map((l) => flatLine(l.text))
  const used = new Set<number>()
  const sameTime = new Map<string, number[]>()
  stored.forEach((l, i) => {
    const k = `${l.at} ${flat[i]}`
    sameTime.set(k, [...(sameTime.get(k) ?? []), i])
  })
  const rows = parseTranscript(text)
  const texts: (string | null)[] = rows.map((row) => {
    const i = sameTime.get(`${row.at} ${row.text}`)?.find((j) => !used.has(j))
    if (i === undefined) {
      return null
    }
    used.add(i)
    return stored[i]!.text
  })
  const leftByWords = new Map<string, number[]>()
  stored.forEach((_, i) => {
    if (!used.has(i)) {
      const list = leftByWords.get(flat[i]!)
      if (list) {
        list.push(i)
      } else {
        leftByWords.set(flat[i]!, [i])
      }
    }
  })
  const wanting = new Map<string, number[]>()
  rows.forEach((row, k) => {
    if (texts[k] === null) {
      const list = wanting.get(row.text)
      if (list) {
        list.push(k)
      } else {
        wanting.set(row.text, [k])
      }
    }
  })
  for (const [words, ks] of wanting) {
    const left = leftByWords.get(words) ?? []
    if (left.length === ks.length) {
      ks.forEach((k, n) => (texts[k] = stored[left[n]!]!.text))
    }
  }
  return rows.map((row, k) => ({ ...row, text: texts[k] ?? row.text }))
}
