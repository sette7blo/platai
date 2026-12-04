import type { Badge, PageRoute } from '../app/pages.js'
import { countPending } from './api.js'
import { renderAddRecipe } from './add-page.js'
import { renderInbox } from './inbox-page.js'
import { renderReview } from './review-page.js'

export const pages: PageRoute[] = [
  { pattern: '/recipes/add', render: renderAddRecipe },
  { pattern: '/recipes/inbox', render: renderInbox },
  { pattern: '/recipes/inbox/:id', render: renderReview }
]

// Pending imports show as a count on Recipes.
export const badges: Badge[] = [
  { path: '/recipes', count: countPending }
]
