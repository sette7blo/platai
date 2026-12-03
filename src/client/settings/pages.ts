import type { PageRoute } from '../app/pages.js'
import { renderSettings } from './page.js'

export const pages: PageRoute[] = [
  { pattern: '/settings', render: renderSettings }
]
