export const fullName = (p: { first_name: string; last_name: string | null }) =>
  p.last_name ? `${p.first_name} ${p.last_name}` : p.first_name

// Profile headings only: first, middle, maiden, last, as "Nadège Marie Monestime Pluviose".
// A maiden name already written as the middle or last name isn't said twice.
const same = (a: string | null, b: string | null) => !!a && !!b && foldName(a) === foldName(b)

export function completeName(p: { first_name: string; middle_name: string | null; maiden_name: string | null; last_name: string | null }) {
  const maiden = same(p.maiden_name, p.middle_name) || same(p.maiden_name, p.last_name) ? null : p.maiden_name
  return [p.first_name, p.middle_name, maiden, p.last_name].filter(Boolean).join(' ')
}

// The one Maiden or middle name box: a maiden name on its own shows there, unless it's already the last name.
export const maidenOrMiddle = (p: { middle_name: string | null; maiden_name: string | null; last_name: string | null }) =>
  p.middle_name ?? (same(p.maiden_name, p.last_name) ? null : p.maiden_name)

export const initials = (p: { first_name: string; last_name: string | null }) =>
  (p.first_name.charAt(0) + (p.last_name?.charAt(0) ?? '')).toUpperCase()

// Lowercase, accents and punctuation folded away, so "nadege" finds Nadège and "jean louis" finds Jean-Louis.
export const foldName = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

// The server's limit for each part of a name (internal/family).
export const maxNameLength = 100

// For a name in a line of text or a list: Jean-Robert Pluviose “Ti Bob”.
export const fullNameAndNickname = (p: { first_name: string; last_name: string | null; nickname?: string | null }) =>
  p.nickname ? `${fullName(p)} “${p.nickname}”` : fullName(p)

// The full name and nickname as one set of words: the family may know someone as "Ti Bob", or "Bob Pluviose".
export const personMatches = (p: { first_name: string; last_name: string | null; nickname?: string | null }, query: string) =>
  nameMatches(fullNameAndNickname(p), query)

// Every word typed starts a word of the name, in any order.
export function nameMatches(name: string, query: string): boolean {
  const words = foldName(name).split(' ')
  return foldName(query)
    .split(' ')
    .filter(Boolean)
    .every((typed) => words.some((word) => word.startsWith(typed)))
}
