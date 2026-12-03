import type { PageRoute } from '../app/pages.js'
import { renderCookMode } from './cook-mode.js'
import { renderEditRecipe, renderNewRecipe } from './editor-page.js'
import { renderLibrary } from './library-page.js'
import { renderRecipePage } from './recipe-page.js'

export const pages: PageRoute[] = [
  { pattern: '/recipes', render: renderLibrary },
  { pattern: '/recipes/new', render: renderNewRecipe },
  { pattern: '/recipes/:slug', render: renderRecipePage },
  { pattern: '/recipes/:slug/edit', render: renderEditRecipe },
  { pattern: '/recipes/:slug/cook', render: renderCookMode }
]
