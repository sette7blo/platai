import './styles/tokens.css'
import './styles/base.css'
import './styles/shell.css'

import { loadCapabilities } from './capabilities.js'
import { mountShell } from './shell.js'

const root = document.querySelector<HTMLElement>('#app')

if (!root) {
  throw new Error('Platai app root was not found')
}

void loadCapabilities().then((capabilities) => mountShell(root, capabilities))
