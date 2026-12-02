import './styles/tokens.css'
import './styles/base.css'
import './styles/controls.css'
import './styles/shell.css'
import '../recipes/styles.css'
import '../recipes/editor.css'
import '../settings/styles.css'

import { loadCapabilities } from './capabilities.js'
import type { Badge, PageRoute } from './pages.js'
import { mountShell } from './shell.js'
import { pages as recipePages } from '../recipes/pages.js'
import { pages as settingsPages } from '../settings/pages.js'

// Each feature exports its pages (and badges) from pages.ts; this is the only
// place features are mounted.
const pages: PageRoute[] = [
  ...recipePages,
  ...settingsPages
]
const badges: Badge[] = []

const root = document.querySelector<HTMLElement>('#app')

if (!root) {
  throw new Error('Platai app root was not found')
}

void loadCapabilities().then((capabilities) => mountShell(root, { capabilities, pages, badges }))
