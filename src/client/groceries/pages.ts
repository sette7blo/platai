import type { PageRoute } from '../app/pages.js'
import { renderGroceriesPage } from './groceries-page.js'

export const pages: PageRoute[] = [
  { pattern: '/groceries', render: renderGroceriesPage }
]
