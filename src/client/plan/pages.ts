import type { PageRoute } from '../app/pages.js'
import { renderTodayPage } from './today-page.js'
import { renderWeekPage } from './week-page.js'

export const pages: PageRoute[] = [
  { pattern: '/', render: renderTodayPage },
  { pattern: '/today', render: renderTodayPage },
  { pattern: '/plan', render: renderWeekPage }
]
