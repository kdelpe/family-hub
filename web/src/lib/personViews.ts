import type { QueryClient } from '@tanstack/react-query'

import { adminKeys } from '../api/admin'
import { directoryKeys } from '../api/contacts'
import { eventKeys } from '../api/events'
import { familyKeys } from '../api/family'
import { homeKeys } from '../api/home'
import { personKeys } from '../api/persons'
import { storyKeys } from '../api/stories'
import { treeKeys } from '../api/tree'

// Every read that shows a person's name or dates, after one of them changed. The person's own read too:
// one that left before the save mustn't land after it.
export function refreshPersonViews(queryClient: QueryClient, id: string) {
  for (const queryKey of [
    personKeys.one(id),
    personKeys.some([]),
    treeKeys.all,
    directoryKeys.all,
    familyKeys.summary,
    adminKeys.members,
    homeKeys.all,
    eventKeys.all,
    storyKeys.all,
  ]) {
    void queryClient.invalidateQueries({ queryKey })
  }
}
