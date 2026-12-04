import type { PageContext } from '../app/pages.js'
import { parsePreference, setThemePreference, themePreference, type ThemePreference } from '../app/theme.js'
import { disclosure } from '../shared/disclosure.js'
import { el } from '../shared/dom.js'
import { pageHeading } from '../shared/page-chrome.js'
import { choiceGroup } from '../shared/sheet.js'
import { loadingRegion, pageError, skeleton } from '../shared/page-states.js'
import { ApiError } from '../shared/http.js'
import { getProfile, getVersion, updateProfile, type Profile } from './api.js'
import { apiKeysSection } from './api-keys.js'
import { backupSection } from './backup.js'
import { foodsSection } from './foods.js'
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

export function householdSummary(profile: Profile): string {
  const units = { original: 'Units as written', metric: 'Metric', us: 'US units' }[profile.unitSystem]
  const week = profile.weekStart === 'sunday' ? 'weeks start Sunday' : 'weeks start Monday'
  return `${profile.displayName ? `${profile.displayName} \u00b7 ` : ''}${units} \u00b7 ${week} \u00b7 ${profile.defaultServings} servings`
}

export function slotsSummary(profile: Profile): string {
  const shown = profile.mealSlots.filter((slot) => !slot.hidden).map((slot) => slot.label)
  return shown.join(', ') || 'No visible meals'
}

export function pantrySummary(profile: Profile): string {
  const remove = { ask: 'asks before removing used amounts', always: 'removes used amounts', never: 'keeps amounts when cooking' }[profile.removeUsedFromPantry]
  return `${profile.addCheckedGroceriesToPantry ? 'Fills from groceries' : 'Filled by hand'}, ${remove}`
}

const APPEARANCE: Array<[ThemePreference, string]> = [['system', 'Match the device'], ['light', 'Light'], ['dark', 'Dark']]

export function appearanceSummary(preference: ThemePreference): string {
  return APPEARANCE.find(([key]) => key === preference)?.[1] ?? 'Match the device'
}

function appearanceBody(onChange: (preference: ThemePreference) => void): HTMLElement {
  return el('div', { class: 'settings-fields' },
    choiceGroup('Theme', APPEARANCE, themePreference(), (value) => {
      const preference = parsePreference(value)
      setThemePreference(preference)
      onChange(preference)
    }),
    el('p', { class: 'field-hint', text: 'Saved on this device only, so a phone and a laptop can differ.' }))
}

function aiBody(context: PageContext): HTMLElement {
  const { ai, aiVision } = context.capabilities
  const state = (on: boolean): HTMLElement => el('span', { class: on ? 'pill pill--accent' : 'pill', text: on ? 'Available' : 'Off' })
  return el('div', { class: 'settings-fields' },
    el('dl', { class: 'settings-facts' },
      el('dt', { text: 'Text: import from text, Chef' }), el('dd', {}, state(ai)),
      el('dt', { text: 'Vision: import from photos' }), el('dd', {}, state(aiVision)),
      el('dt', { text: 'Pictures: photos of dishes' }), el('dd', {}, state(context.capabilities.aiImage))),
    el('p', { class: 'field-hint', text: 'AI is optional and set up by whoever runs Platai, in the server configuration (AI_ENABLED and related settings in docs/configuration.md). Everything works without it.' }),
    ai ? el('p', { class: 'field-hint', text: 'Chef, the round button in the corner, sends your question to the AI service. With "Use my kitchen" on, it also sends your pantry, recipe names and this week\'s plan, and on a recipe page that recipe. A picture sends the recipe\'s name, description and ingredients.' }) : '')
}

function aboutBody(onVersion: (version: string) => void): HTMLElement {
  const version = el('dd', { text: '...' })
  getVersion().then((value) => {
    version.textContent = value
    onVersion(value)
  }, () => { version.textContent = 'unknown' })
  return el('div', { class: 'settings-fields' },
    el('dl', { class: 'settings-facts' }, el('dt', { text: 'Version' }), version,
      el('dt', { text: 'Source' }), el('dd', {}, el('a', { class: 'recipe-source', href: 'https://github.com/sette7blo/platai', target: '_blank', rel: 'noopener noreferrer', text: 'sette7blo/platai' }))))
}

function settingsSkeleton(): HTMLElement {
  return loadingRegion('Loading settings', 'disclosure-list', ...Array.from({ length: 8 }, () => skeleton({ height: 64 })))
}

export function renderSettings(main: HTMLElement, context: PageContext): void {
  const body = el('div', {}, settingsSkeleton())
  main.append(pageHeading(context, { title: 'Settings' }), body)

  const load = (): void => {
    loadProfile().then((profile) => {
      const household = disclosure('home', 'Household', householdSummary(profile))
      const slots = disclosure('slots', 'Meal slots', slotsSummary(profile))
      const pantry = disclosure('pantry', 'Pantry', pantrySummary(profile))
      const foods = disclosure('plate', 'Foods', 'Rename foods, or merge two names of one thing')
      const appearance = disclosure('contrast', 'Appearance', appearanceSummary(themePreference()))
      const keys = disclosure('key', 'API keys', 'Loading...')
      const ai = disclosure('sparkle', 'AI', context.capabilities.ai ? 'Available' : 'Off. Platai works fully without it.')
      const backup = disclosure('backup', 'Backup', 'Download or restore all Platai data')
      const about = disclosure('info', 'About', 'Platai')
      const sections = profileForm(profile, (saved) => {
        household.setSummary(householdSummary(saved))
        slots.setSummary(slotsSummary(saved))
        pantry.setSummary(pantrySummary(saved))
      })
      household.body.append(sections.household)
      slots.body.append(sections.slots)
      pantry.body.append(sections.pantry)
      keys.body.append(apiKeysSection((count) => keys.setSummary(count ? `${count} key${count === 1 ? '' : 's'}` : 'No keys yet')))
      foods.body.append(foodsSection((count) => foods.setSummary(`${count} food${count === 1 ? '' : 's'}: rename, or merge two names of one thing`)))
      appearance.body.append(appearanceBody((preference) => appearance.setSummary(appearanceSummary(preference))))
      ai.body.append(aiBody(context))
      backup.body.append(backupSection())
      about.body.append(aboutBody((version) => about.setSummary(`Version ${version}`)))
      body.replaceChildren(el('div', { class: 'disclosure-list' },
        household.element, slots.element, pantry.element, foods.element, appearance.element, keys.element, ai.element, backup.element, about.element))
    }, (error) => {
      body.replaceChildren(pageError(error instanceof ApiError ? error.message : 'Settings could not be loaded.', load))
    })
  }
  load()
}
