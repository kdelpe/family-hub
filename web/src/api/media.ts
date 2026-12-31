import { sameSession } from './auth'
import { api, ApiError, networkErrorStatus } from './client'

// Thrown when someone else signs in mid-upload, so nothing more goes in under their name.
export class SessionChanged extends Error {}

type SignedUpload = { media_id: string; url: string; headers: Record<string, string> }

export const mediaKeys = {
  url: (id: string) => ['media', id, 'url'] as const,
  albums: ['media', 'album'] as const,
  album: (eventID: string) => ['media', 'album', eventID] as const,
  covers: ['media', 'covers'] as const,
}

// Kept a little under the links' hour, so an open page never uses a stale one.
export const linksFresh = 50 * 60_000
// A photo that fails once its link is this old may have outlived it (a laptop waking up): a fresh one is asked for.
export const linksRetryAfter = 5 * 60_000

export type TaggedPerson = { id: string; first_name: string; last_name: string | null; nickname: string | null }

// url is the display copy's link, good for an hour (architecture §9.2).
export type AlbumItem = {
  id: string
  kind: 'photo' | 'video'
  caption: string | null
  width: number | null
  height: number | null
  people: TaggedPerson[]
  url: string
}

// Oldest first: the first is the event's cover.
export const getAlbum = (eventID: string, { signal }: { signal?: AbortSignal } = {}) =>
  api<{ media: AlbumItem[] }>('GET', `/media?event_id=${encodeURIComponent(eventID)}`, { signal }).then((r) => r.media)

// Each event's first photo or video, with how many of each it has and everyone tagged in them; events without any are left out.
export type EventCover = { event_id: string; kind: 'photo' | 'video'; url: string; photos: number; videos: number; people: TaggedPerson[] }

export const coversQuery = {
  queryKey: mediaKeys.covers,
  queryFn: async ({ signal }: { signal?: AbortSignal }) => (await api<{ covers: EventCover[] }>('GET', '/media/covers', { signal })).covers,
  staleTime: linksFresh,
  gcTime: linksFresh,
}

export type PreparedPhoto = { name: string; original: Blob; display: Blob | null; width: number; height: number }

// Signs both objects, puts them straight in the bucket, then confirms; the photo shows only once confirmed. since is
// the session it was started in, checked before each step.
export async function uploadEventPhoto(eventID: string, photo: PreparedPhoto, since: number) {
  const stillSame = () => {
    if (!sameSession(since)) {
      throw new SessionChanged()
    }
  }
  stillSame()
  const signed = await api<SignedUpload & { display_url?: string; display_headers?: Record<string, string> }>('POST', '/media/upload-url', {
    body: {
      filename: photo.name,
      mime_type: photo.original.type,
      size_bytes: photo.original.size,
      display_size_bytes: photo.display?.size,
      event_id: eventID,
    },
  })
  stillSame()
  await put(signed.url, signed.headers, photo.original)
  if (photo.display && signed.display_url && signed.display_headers) {
    stillSame()
    await put(signed.display_url, signed.display_headers, photo.display)
  }
  stillSame()
  await api('POST', `/media/${encodeURIComponent(signed.media_id)}/confirm`, { body: { width: photo.width, height: photo.height } })
}

async function put(url: string, headers: Record<string, string>, body: Blob) {
  let answer: Response
  try {
    answer = await fetch(url, { method: 'PUT', headers, body })
  } catch {
    throw new ApiError(networkErrorStatus, 'network_error', 'the upload got no answer')
  }
  if (!answer.ok) {
    throw new ApiError(answer.status, 'upload_failed', 'the upload was refused')
  }
}

// A link that works for an hour (architecture §9.2).
export const getMediaURL = (id: string, { signal }: { signal?: AbortSignal } = {}) =>
  api<{ url: string }>('GET', `/media/${encodeURIComponent(id)}/url?variant=display`, { signal }).then((r) => r.url)

// Signs, uploads straight to the bucket, then makes it the person's picture. A failure leaves the old one.
export async function uploadAvatar(personID: string, picture: Blob, side: number) {
  const path = `/persons/${encodeURIComponent(personID)}/avatar`
  const signed = await api<SignedUpload>('POST', `${path}/upload-url`, {
    body: { mime_type: picture.type, size_bytes: picture.size },
  })
  await put(signed.url, signed.headers, picture)
  await api<void>('PUT', path, { body: { media_id: signed.media_id, width: side, height: side } })
  return signed.media_id
}

export const removeAvatar = (personID: string) =>
  api<void>('DELETE', `/persons/${encodeURIComponent(personID)}/avatar`)

// Only what's sent changes; person_ids replaces everyone tagged. Answers with the photo, without its link.
export const updateMedia = (id: string, body: { caption?: string | null; person_ids?: string[] }) =>
  api<Omit<AlbumItem, 'url'>>('PATCH', `/media/${encodeURIComponent(id)}`, { body })

export const deleteMedia = (id: string) => api<void>('DELETE', `/media/${encodeURIComponent(id)}`)
