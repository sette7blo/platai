import type { PageRoute } from '../app/pages.js'
import { renderPantryPage } from './pantry-page.js'

export const pages: PageRoute[] = [
  { pattern: '/pantry', render: renderPantryPage }
]
