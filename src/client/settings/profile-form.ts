import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { ApiError } from '../shared/http.js'
import { updateProfile, type MealSlot, type Profile } from './api.js'
import { moveSlot, renameSlot, slotProblem, timeZones, toggleSlot } from './meal-slots.js'

// A small status line next to each setting: "Saving", "Saved" or the error.
function statusLine(): { element: HTMLElement, show: (text: string, error?: boolean) => void } {
  const element = el('span', { class: 'settings-status', role: 'status' })
  let timer = 0
  return {
    element,
    show(text, error = false) {
      window.clearTimeout(timer)
      element.textContent = text
      element.classList.toggle('settings-status--error', error)
      if (text && !error) timer = window.setTimeout(() => { element.textContent = '' }, 2500)
    }
  }
}

export interface ProfileSections {
  household: HTMLElement
  slots: HTMLElement
  pantry: HTMLElement
}

// The profile settings, as the bodies of three Settings rows. `onSaved`
// gets each saved profile so the rows can update their summaries.
export function profileForm(initial: Profile, onSaved: (profile: Profile) => void): ProfileSections {
  let profile = initial

  async function save(changes: Partial<Profile>, status: ReturnType<typeof statusLine>): Promise<boolean> {
    status.show('Saving')
    try {
      profile = await updateProfile(changes)
      onSaved(profile)
      status.show('Saved')
      return true
    } catch (error) {
      status.show(error instanceof ApiError ? error.message : 'Could not save', true)
      return false
    }
  }

  function field(label: string, control: HTMLElement, hint?: string): { element: HTMLElement, status: ReturnType<typeof statusLine> } {
    const status = statusLine()
    const id = `setting-${label.toLowerCase().replace(/[^a-z]+/g, '-')}`
    control.id = id
    const element = el('div', { class: 'field' },
      el('label', { class: 'field-label', for: id, text: label }),
      control,
      hint ? el('span', { class: 'field-hint', text: hint }) : null,
      status.element)
    return { element, status }
  }

  function select(options: Array<[string, string]>, value: string): HTMLSelectElement {
    const element = el('select', { class: 'select' })
    for (const [optionValue, text] of options) {
      element.append(el('option', { value: optionValue, text, selected: optionValue === value }))
    }
    return element
  }

  const name = el('input', { class: 'input', type: 'text', maxlength: 80, value: profile.displayName, autocomplete: 'off' })
  const nameField = field('Household name', name, 'Shown on Today. Optional.')
  name.addEventListener('change', () => void save({ displayName: name.value }, nameField.status))

  const zone = select(timeZones(profile.timeZone).map((value) => [value, value.replace(/_/g, ' ')]), profile.timeZone || 'UTC')
  const zoneField = field('Time zone', zone, 'Decides which day a meal belongs to.')
  zone.addEventListener('change', () => void save({ timeZone: zone.value }, zoneField.status))

  const units = select([['original', 'As written'], ['metric', 'Metric (g, ml)'], ['us', 'US (cups, oz)']], profile.unitSystem)
  const unitsField = field('Units', units, 'How amounts are shown: as each recipe wrote them, or converted. Recipes keep their own units either way.')
  units.addEventListener('change', () => void save({ unitSystem: units.value as Profile['unitSystem'] }, unitsField.status))

  const week = select([['monday', 'Monday'], ['sunday', 'Sunday']], profile.weekStart)
  const weekField = field('Week starts on', week)
  week.addEventListener('change', () => void save({ weekStart: week.value as Profile['weekStart'] }, weekField.status))

  const servings = el('input', { class: 'input', type: 'number', min: 1, max: 50, step: 1, inputmode: 'numeric', value: profile.defaultServings })
  const servingsField = field('Default servings', servings, 'Used for new meal plan entries.')
  servings.addEventListener('change', async () => {
    const value = Number(servings.value)
    if (!(await save({ defaultServings: value }, servingsField.status))) servings.value = String(profile.defaultServings)
  })

  const groceries = el('input', { type: 'checkbox', checked: profile.addCheckedGroceriesToPantry })
  const groceriesStatus = statusLine()
  groceries.addEventListener('change', () => void save({ addCheckedGroceriesToPantry: groceries.checked }, groceriesStatus))

  const pantry = select([['ask', 'Ask each time'], ['always', 'Always'], ['never', 'Never']], profile.removeUsedFromPantry)
  const pantryField = field('Remove used amounts from the pantry when cooked', pantry)
  pantry.addEventListener('change', () => void save({ removeUsedFromPantry: pantry.value as Profile['removeUsedFromPantry'] }, pantryField.status))

  return {
    household: el('div', { class: 'settings-fields' },
      nameField.element, zoneField.element,
      el('div', { class: 'settings-pair' }, unitsField.element, weekField.element),
      servingsField.element),
    slots: el('div', { class: 'settings-fields' },
      el('p', { class: 'field-hint', text: 'The meals of a day in the plan. Rename, reorder or hide them.' }),
      mealSlotEditor(profile.mealSlots, async (slots, status) => {
        const ok = await save({ mealSlots: slots }, status)
        return ok ? profile.mealSlots : null
      })),
    pantry: el('div', { class: 'settings-fields' },
      el('div', { class: 'field' },
        el('label', { class: 'check' }, groceries, el('span', { text: 'Add checked groceries to the pantry' })),
        groceriesStatus.element),
      pantryField.element)
  }
}

type SaveSlots = (slots: MealSlot[], status: ReturnType<typeof statusLine>) => Promise<MealSlot[] | null>

function mealSlotEditor(initial: MealSlot[], saveSlots: SaveSlots): HTMLElement {
  let slots = initial
  const list = el('ol', { class: 'settings-slots' })
  const status = statusLine()

  async function commit(next: MealSlot[]): Promise<void> {
    const problem = slotProblem(next)
    if (problem) {
      status.show(problem, true)
      render()
      return
    }
    const previous = slots
    slots = next
    render()
    slots = (await saveSlots(next, status)) ?? previous
    render()
  }

  function render(): void {
    list.replaceChildren(...slots.map((slot, index) => {
      const label = el('input', { class: 'input', type: 'text', maxlength: 30, value: slot.label, 'aria-label': `Name of meal slot ${index + 1}` })
      label.addEventListener('change', () => void commit(renameSlot(slots, index, label.value)))
      const visible = el('input', { type: 'checkbox', checked: !slot.hidden })
      visible.addEventListener('change', () => void commit(toggleSlot(slots, index, !visible.checked)))
      const up = el('button', { type: 'button', class: 'row-action', 'aria-label': `Move ${slot.label} up`, disabled: index === 0 }, icon(ICONS.arrowUp, 16))
      up.addEventListener('click', () => void commit(moveSlot(slots, index, -1)))
      const down = el('button', { type: 'button', class: 'row-action', 'aria-label': `Move ${slot.label} down`, disabled: index === slots.length - 1 }, icon(ICONS.arrowDown, 16))
      down.addEventListener('click', () => void commit(moveSlot(slots, index, 1)))
      return el('li', { class: 'settings-slot' },
        label,
        el('label', { class: 'check settings-slot-visible' }, visible, el('span', { text: 'Shown' })),
        el('span', { class: 'settings-slot-move' }, up, down))
    }))
  }

  render()
  return el('div', { class: 'stack' }, list, status.element)
}
