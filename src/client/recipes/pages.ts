import type { PageRoute } from '../app/pages.js'
import { renderLibrary } from './library-page.js'
import { renderRecipePage } from './recipe-page.js'

export const pages: PageRoute[] = [
  { pattern: '/recipes', render: renderLibrary },
  { pattern: '/recipes/:slug', render: renderRecipePage }
]
