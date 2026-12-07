import { useQueryClient } from '@tanstack/react-query'

import { onSessionEnded } from '../api/auth'
import { contactKeys, type ContactMethod, type ContactOwner, directoryKeys, editableKey } from '../api/contacts'

// After saving a contact row: the cached list updated, and every read of it refreshed.
export function useContactSaved(owner: ContactOwner) {
  const queryClient = useQueryClient()
  return {
    saved: (update: (rows: ContactMethod[]) => ContactMethod[]) => {
      queryClient.setQueryData<ContactMethod[]>(editableKey(owner), (rows) => rows && update(rows))
      // The edited list too: a refresh that read it before this save mustn't land after it.
      for (const queryKey of [editableKey(owner), contactKeys.of(owner.personId), directoryKeys.all]) {
        void queryClient.invalidateQueries({ queryKey })
      }
    },
    onError: onSessionEnded(queryClient),
  }
}
