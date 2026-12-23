import { useEffect } from 'react'

import { ApiError } from '../api/client'
import { reportTimeZone } from '../api/emails'

const sentKey = 'fh-time-zone-sent'

// Tells the server this device's time zone once a session per login and zone, and again when a tab comes back into
// view in another zone (a laptop carried across); the server writes it only when it changed. A failure that may pass
// is left for the next visit: the last zone saved stands in meanwhile.
export function useReportTimeZone(userId: string | null) {
  useEffect(() => {
    if (!userId) {
      return
    }
    const report = () => {
      let zone: string | undefined
      try {
        zone = Intl.DateTimeFormat().resolvedOptions().timeZone
      } catch {
        return
      }
      if (!zone) {
        return
      }
      const sent = `${userId} ${zone}`
      try {
        if (sessionStorage.getItem(sentKey) === sent) {
          return
        }
      } catch {
        // Storage blocked: report on every load instead.
      }
      const remember = () => {
        try {
          sessionStorage.setItem(sentKey, sent)
        } catch {
          // As above.
        }
      }
      // A zone the server refused is refused for good, so it isn't sent again this session either.
      reportTimeZone(zone).then(remember, (error: unknown) => error instanceof ApiError && error.status === 400 && remember())
    }
    report()
    const onShown = () => document.visibilityState === 'visible' && report()
    document.addEventListener('visibilitychange', onShown)
    return () => document.removeEventListener('visibilitychange', onShown)
  }, [userId])
}
