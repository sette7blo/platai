import './styles/tokens.css'
import './styles/base.css'
import './styles/controls.css'
import './styles/shell.css'
import '../shared/page.css'
import '../recipes/styles.css'
import '../recipes/editor.css'
import '../inbox/styles.css'
import '../settings/styles.css'
import '../plan/styles.css'
import '../pantry/styles.css'
import '../groceries/styles.css'
import '../chef/styles.css'

import { loadCapabilities } from './capabilities.js'
import type { Badge, PageRoute } from './pages.js'
import { mountShell } from './shell.js'
import { startTheme } from './theme.js'
import { mountChefButton } from '../chef/chef-sheet.js'
import { badges as inboxBadges, pages as inboxPages } from '../inbox/pages.js'
import { pages as groceryPages } from '../groceries/pages.js'
import { pages as pantryPages } from '../pantry/pages.js'
import { pages as planPages } from '../plan/pages.js'
import { pages as recipePages } from '../recipes/pages.js'
import { pages as settingsPages } from '../settings/pages.js'

// Each feature exports its pages (and badges) from pages.ts; this is the only
// place features are mounted.
const pages: PageRoute[] = [
  ...planPages,
  ...groceryPages,
  ...pantryPages,
  ...recipePages,
  ...inboxPages,
  ...settingsPages
]
const badges: Badge[] = [
  ...inboxBadges
]

const root = document.querySelector<HTMLElement>('#app')

if (!root) {
  throw new Error('Platai app root was not found')
}

startTheme()
void loadCapabilities().then((capabilities) => {
  mountShell(root, { capabilities, pages, badges })
  if (capabilities.ai) mountChefButton(capabilities)
})
