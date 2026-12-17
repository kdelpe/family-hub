import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { getMediaURL, mediaKeys } from '../../api/media'
import styles from './Picture.module.css'

// Before the link's hour runs out, so an open page never asks the bucket with a stale one.
const linkFresh = 50 * 60_000

// A person's circle: their photo once it loads, their initials until then or without one. className sizes it;
// hidden from screen readers, since a name always sits beside it.
export function Picture({ mediaID, initials, className }: { mediaID: string | null; initials: string; className?: string }) {
  const link = useQuery({
    queryKey: mediaKeys.url(mediaID ?? ''),
    queryFn: ({ signal }) => getMediaURL(mediaID!, { signal }),
    enabled: mediaID !== null,
    staleTime: linkFresh,
    gcTime: linkFresh,
  })
  const [failed, setFailed] = useState<string | null>(null)
  const src = link.data !== undefined && failed !== link.data ? link.data : null
  return (
    <span aria-hidden="true" className={`${styles.picture} ${className ?? ''}`}>
      {initials}
      {src && <img src={src} alt="" onError={() => setFailed(src)} className={styles.photo} />}
    </span>
  )
}
