import type { PageRoute } from '../app/pages.js'
import { renderAddRecipe } from './add-page.js'
import { renderImport } from './import-page.js'

export const pages: PageRoute[] = [
  { pattern: '/recipes/add', render: renderAddRecipe },
  { pattern: '/recipes/add/import', render: renderImport }
]
