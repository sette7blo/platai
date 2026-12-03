import type { PageRoute } from '../app/pages.js'
import { cookHref } from './cook-query.js'
import { renderEditRecipe, renderNewRecipe } from './editor-page.js'
import { renderLibrary } from './library-page.js'
import { renderRecipePage } from './recipe-page.js'

export const pages: PageRoute[] = [
  { pattern: '/recipes', render: renderLibrary },
  { pattern: '/recipes/new', render: renderNewRecipe },
  { pattern: '/recipes/:slug', render: renderRecipePage },
  { pattern: '/recipes/:slug/edit', render: renderEditRecipe },
  // The old step-by-step cook mode address now opens the recipe in cook mode.
  {
    pattern: '/recipes/:slug/cook',
    render: (_main, context) => {
      const servings = Number(context.query.get('servings'))
      // After this render returns, so the shell keeps the recipe page's cleanup.
      queueMicrotask(() => context.navigate(cookHref(context.params.slug, servings > 0 ? servings : null), { replace: true }))
    }
  }
]
