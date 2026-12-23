import { useEffect } from 'react'

import { reportTimeZone } from '../api/emails'

const sentKey = 'fh-time-zone-sent'

// Tells the server this device's time zone once a session per login and zone; the server writes it only when it
// changed. A failure is left for the next visit: the family's zone stands in meanwhile.
export function useReportTimeZone(userId: string | null) {
  useEffect(() => {
    if (!userId) {
      return
    }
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
    reportTimeZone(zone).then(
      () => {
        try {
          sessionStorage.setItem(sentKey, sent)
        } catch {
          // As above.
        }
      },
      () => {},
    )
  }, [userId])
}
