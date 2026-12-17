import { useQuery, useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { getMediaURL, linksFresh, linksRetryAfter, mediaKeys } from '../../api/media'
import styles from './Picture.module.css'

// A person's circle: their photo once it loads, their initials (and placeholder, like the mockups' fade) until
// then, without one or when it fails to load. className sizes it;
// hidden from screen readers, since a name always sits beside it.
export function Picture({
  mediaID,
  initials,
  className,
  placeholder,
}: {
  mediaID: string | null | undefined
  initials: string
  className?: string
  placeholder?: ReactNode
}) {
  const link = useQuery({
    queryKey: mediaKeys.url(mediaID ?? ''),
    queryFn: ({ signal }) => getMediaURL(mediaID!, { signal }),
    enabled: !!mediaID,
    staleTime: linksFresh,
    gcTime: linksFresh,
  })
  const queryClient = useQueryClient()
  const [failed, setFailed] = useState<string | null>(null)
  // The link comes before the photo itself: the placeholder stays until the photo is on screen.
  const [loaded, setLoaded] = useState<string | null>(null)
  const onError = (src: string) => {
    setFailed(src)
    if (mediaID && Date.now() - link.dataUpdatedAt > linksRetryAfter) {
      void queryClient.invalidateQueries({ queryKey: mediaKeys.url(mediaID) })
    }
  }
  const src = link.data !== undefined && failed !== link.data ? link.data : null
  return (
    <span aria-hidden="true" className={`${styles.picture} ${className ?? ''}`}>
      {initials}
      {(!src || loaded !== src) && placeholder}
      {/* Not draggable: a drag on a portrait turns the Members book's page or moves the tree. */}
      {src && (
        <img src={src} alt="" draggable={false} onLoad={() => setLoaded(src)} onError={() => onError(src)} className={styles.photo} />
      )}
    </span>
  )
}
