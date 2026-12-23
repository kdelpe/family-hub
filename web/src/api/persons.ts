import { api } from './client'

// The fields the pages use so far; the API also sends side (architecture §4).
// A birth date masked by the server (§5.2): "1960-11-19", "1960-11", "1960", or "--11-19" / "--11" without the year.
export type Person = {
  id: string
  first_name: string
  middle_name: string | null
  last_name: string | null
  nickname: string | null
  maiden_name: string | null
  birth_place: string | null
  gender: 'male' | 'female' | 'other' | 'unknown' | null
  birth_date: string | null
  birth_date_precision: 'day' | 'month' | 'year' | 'circa' | null
  death_date: string | null
  death_date_precision: 'day' | 'month' | 'year' | 'circa' | null
  is_deceased: boolean
  bio: string | null
  avatar_media_id: string | null
}

// The server's limit for the Headline (internal/family): a line under the name, not a life story.
export const maxBioLength = 150
export const maxPlaceLength = 200

export const personKeys = {
  one: (id: string) => ['persons', id] as const,
  some: (ids: string[]) => ['persons', 'ids', ...ids] as const,
}

export const getPerson = (id: string, { signal }: { signal?: AbortSignal } = {}) =>
  api<Person>('GET', `/persons/${encodeURIComponent(id)}`, { signal })

// The server answers at most this many ids at a time.
const idsPerRequest = 100

// Just these people, with masked dates: the family is too big to fetch everyone for a few names.
export const getPersons = async (ids: string[], { signal }: { signal?: AbortSignal } = {}) => {
  const batches: string[][] = []
  for (let i = 0; i < ids.length; i += idsPerRequest) {
    batches.push(ids.slice(i, i + idsPerRequest))
  }
  const answers = await Promise.all(
    batches.map((batch) =>
      api<{ persons: Person[] }>('GET', `/persons?ids=${batch.map(encodeURIComponent).join(',')}`, { signal }),
    ),
  )
  return answers.flatMap((answer) => answer.persons)
}

// A member may change only their own names (maiden name too), nickname, birthday and bio (architecture §5.2); null clears one.
export const updateOwnProfile = (
  id: string,
  fields: Partial<Pick<Person, 'first_name' | 'middle_name' | 'maiden_name' | 'last_name' | 'nickname' | 'birth_date' | 'birth_date_precision' | 'bio'>>,
) => api<Person>('PATCH', `/persons/${encodeURIComponent(id)}`, { body: fields })

export type PersonChanges = Partial<Omit<Person, 'id' | 'avatar_media_id'>>

// Admins may change anything about anyone; null clears a field.
export const updatePerson = (id: string, changes: PersonChanges) =>
  api<Person>('PATCH', `/persons/${encodeURIComponent(id)}`, { body: changes })

export const sexes: { id: NonNullable<Person['gender']>; label: string }[] = [
  { id: 'female', label: 'Female' },
  { id: 'male', label: 'Male' },
  { id: 'other', label: 'Other' },
  { id: 'unknown', label: 'Not known' },
]
