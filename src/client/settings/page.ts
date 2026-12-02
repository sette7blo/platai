import type { PageContext } from '../app/pages.js'
import { el } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { getProfile, getVersion, updateProfile, type Profile } from './api.js'
import { apiKeysSection } from './api-keys.js'
import { backupSection } from './backup.js'
import { browserTimeZone } from './meal-slots.js'
import { profileForm } from './profile-form.js'

// The profile time zone starts empty; the first visit fills it from the
// browser, so "today" is right without asking.
async function loadProfile(): Promise<Profile> {
  const profile = await getProfile()
  const zone = browserTimeZone()
  if (profile.timeZone || !zone) return profile
  try {
    return await updateProfile({ timeZone: zone })
  } catch {
    return profile
  }
}

function aiSection(context: PageContext): HTMLElement {
  const { ai, aiVision } = context.capabilities
  const state = (on: boolean): string => (on ? 'available' : 'off')
  return el('section', { class: 'card stack', 'aria-labelledby': 'settings-ai' },
    el('h2', { id: 'settings-ai', text: 'AI' }),
    el('dl', { class: 'settings-facts' },
      el('dt', { text: 'Text (import from text, suggestions)' }), el('dd', { text: state(ai) }),
      el('dt', { text: 'Vision (import from photos)' }), el('dd', { text: state(aiVision) })),
    el('p', { class: 'muted', text: 'AI is optional and set up by whoever runs Platai, in the server configuration (AI_ENABLED and related settings in docs/configuration.md). Everything works without it.' }))
}

function aboutSection(): HTMLElement {
  const version = el('dd', { text: '...' })
  getVersion().then((value) => { version.textContent = value }, () => { version.textContent = 'unknown' })
  return el('section', { class: 'card stack', 'aria-labelledby': 'settings-about' },
    el('h2', { id: 'settings-about', text: 'About' }),
    el('dl', { class: 'settings-facts' }, el('dt', { text: 'Version' }), version),
    el('p', { class: 'muted' }, 'Platai on GitHub: ',
      el('a', { href: 'https://github.com/sette7blo/platai', target: '_blank', rel: 'noopener noreferrer', text: 'sette7blo/platai' })))
}

export function renderSettings(main: HTMLElement, context: PageContext): void {
  context.setTitle('Settings')
  const body = el('div', { class: 'stack' }, el('p', { class: 'muted', text: 'Loading settings...' }))
  main.append(el('h1', { text: 'Settings' }), body)

  loadProfile().then((profile) => {
    body.replaceChildren(profileForm(profile), apiKeysSection(), aiSection(context), backupSection(), aboutSection())
  }, (error) => {
    body.replaceChildren(el('p', { class: 'message message--error', text: error instanceof ApiError ? error.message : 'Settings could not be loaded.' }))
  })
}
