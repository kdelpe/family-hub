import { useEffect } from 'react'

import { ApiError } from '../api/client'
import { reportTimeZone } from '../api/emails'

const sentKey = 'fh-time-zone-sent'
// Zones the server refused, kept apart from the last one sent, so reporting another doesn't forget them.
const refusedKey = 'fh-time-zone-refused'

const refusedList = (): string[] => {
  try {
    const list: unknown = JSON.parse(sessionStorage.getItem(refusedKey) ?? '[]')
    return Array.isArray(list) ? list.filter((z): z is string => typeof z === 'string') : []
  } catch {
    return []
  }
}

// Tells the server this device's time zone once a session per login and zone, and again when a tab comes back into
// view in another zone (a laptop carried across); the server writes it only when it changed. A failure that may pass
// is left for the next visit: the last zone saved stands in meanwhile.
export function useReportTimeZone(userId: string | null) {
  useEffect(() => {
    if (!userId) {
      return
    }
    // One report at a time: one asked for meanwhile runs after it, so the device's latest zone is what's left saved.
    let sending = false
    let askedAgain = false
    // Signed out or another login: a follow-up still queued mustn't report for the one before.
    let stopped = false
    const report = () => {
      if (stopped) {
        return
      }
      if (sending) {
        askedAgain = true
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
        if (sessionStorage.getItem(sentKey) === sent || refusedList().includes(zone)) {
          return
        }
      } catch {
        // Storage blocked: report on every load instead.
      }
      const remember = (key: string, value: string) => {
        try {
          sessionStorage.setItem(key, value)
        } catch {
          // As above.
        }
      }
      // A zone the server refused is refused for good, whoever reports it, so it isn't sent again this session.
      const reported = zone
      sending = true
      reportTimeZone(zone)
        .then(
          () => remember(sentKey, sent),
          (error: unknown) => error instanceof ApiError && error.status === 400 && remember(refusedKey, JSON.stringify([...refusedList(), reported])),
        )
        .finally(() => {
          sending = false
          if (askedAgain) {
            askedAgain = false
            report()
          }
        })
    }
    report()
    const onShown = () => document.visibilityState === 'visible' && report()
    document.addEventListener('visibilitychange', onShown)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', onShown)
    }
  }, [userId])
}
