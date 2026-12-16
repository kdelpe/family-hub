import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router'

// The token rides in the URL fragment (#t=…), so it never reaches server logs or a Referer header.
function tokenFrom(hash: string): string {
  return new URLSearchParams(hash.slice(1)).get('t') ?? ''
}

// An emailed link's token, taken off the address bar and this tab's Back button once read (the browser's history list
// has already recorded it). It's kept nowhere else, so a reload has none and the page asks to open the email again.
export function useLinkToken(): string {
  const { hash, pathname, search, state } = useLocation()
  const navigate = useNavigate()
  const navigationType = useNavigationType()
  const [token, setToken] = useState(() => tokenFrom(hash))
  const linkInAddress = tokenFrom(hash)
  // Only the replace that took it off keeps it: Back or Forward lands on an entry whose token isn't known here.
  const tokenRemovedHere = (state as { tokenRead?: boolean } | null)?.tokenRead === true && navigationType !== 'POP'
  // The page stays mounted when only the fragment changes: a pasted new link, or a bare address, replaces the token.
  if (linkInAddress !== token && (linkInAddress !== '' || !tokenRemovedHere)) {
    setToken(linkInAddress)
  }
  useEffect(() => {
    if (hash !== '') {
      void navigate({ pathname, search }, { replace: true, state: { tokenRead: true } })
    }
  }, [hash, pathname, search, navigate])
  return token
}
