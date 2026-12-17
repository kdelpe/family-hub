import { api, ApiError, networkErrorStatus } from './client'

type SignedUpload = { media_id: string; url: string; headers: Record<string, string> }

export const mediaKeys = {
  url: (id: string) => ['media', id, 'url'] as const,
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
  let put: Response
  try {
    put = await fetch(signed.url, { method: 'PUT', headers: signed.headers, body: picture })
  } catch {
    throw new ApiError(networkErrorStatus, 'network_error', 'the upload got no answer')
  }
  if (!put.ok) {
    throw new ApiError(put.status, 'upload_failed', 'the upload was refused')
  }
  await api<void>('PUT', path, { body: { media_id: signed.media_id, width: side, height: side } })
  return signed.media_id
}

export const removeAvatar = (personID: string) =>
  api<void>('DELETE', `/persons/${encodeURIComponent(personID)}/avatar`)
