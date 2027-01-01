import type { QueryClient } from '@tanstack/react-query'

import { adminKeys } from '../api/admin'
import { directoryKeys } from '../api/contacts'
import { eventKeys } from '../api/events'
import { familyKeys } from '../api/family'
import { homeKeys } from '../api/home'
import { mediaKeys } from '../api/media'
import { storyKeys } from '../api/stories'
import { treeKeys } from '../api/tree'

// Every read that shows people's names or dates, after one changed. Each person read too: one that left
// before the save mustn't land after it.
export function refreshPersonViews(queryClient: QueryClient) {
  for (const queryKey of [
    ['persons'],
    treeKeys.all,
    directoryKeys.all,
    familyKeys.summary,
    adminKeys.members,
    homeKeys.all,
    eventKeys.all,
    storyKeys.all,
    // Albums and covers name who's in their photos.
    mediaKeys.albums,
    mediaKeys.covers,
  ]) {
    void queryClient.invalidateQueries({ queryKey })
  }
}
