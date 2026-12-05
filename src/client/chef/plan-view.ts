import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { addEntries, getPlanProfile, type MealSlot, type NewEntry } from '../plan/api.js'
import { addDays, formatDay, startOfWeek, todayIn } from '../plan/week.js'
import { planMeals, swapMeal, type PlannedMeal, type PlanRequest } from './api.js'
import { showCreated } from './create-view.js'
import { errorMessage, errorText, working, type Chef } from './context.js'

const KIND_LABEL: Record<PlannedMeal['kind'], string> = { recipe: 'Your recipe', new: 'New idea', leftovers: 'Leftovers', open: 'Open' }

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`

function chip(text: string, pressed: boolean, onToggle: (on: boolean) => void): HTMLButtonElement {
  const button = el('button', { type: 'button', class: 'chip', 'aria-pressed': String(pressed), text })
  button.addEventListener('click', () => {
    const on = button.getAttribute('aria-pressed') !== 'true'
    button.setAttribute('aria-pressed', String(on))
    onToggle(on)
  })
  return button
}

function toggle(label: string, hint: string, checked: boolean, onChange: (on: boolean) => void): HTMLElement {
  const box = el('input', { type: 'checkbox', checked })
  box.addEventListener('change', () => onChange(box.checked))
  return el('label', { class: 'check' }, box, el('span', {}, el('strong', { text: label }), el('span', { class: 'field-hint', text: hint })))
}

// The days left this week and all of next week. With two days or fewer
// left, next week is chosen; otherwise the rest of this one.
function dayRows(today: string, weekStart: 'monday' | 'sunday'): { rows: Array<[string, string[]]>, chosen: Set<string> } {
  const start = startOfWeek(today, weekStart)
  const thisWeek: string[] = []
  for (let day = today; day < addDays(start, 7); day = addDays(day, 1)) thisWeek.push(day)
  const nextWeek = Array.from({ length: 7 }, (_, index) => addDays(start, 7 + index))
  return {
    rows: [['This week', thisWeek], ['Next week', nextWeek]],
    chosen: new Set(thisWeek.length > 2 ? thisWeek : nextWeek)
  }
}

// One planned meal, with Swap and Remove while the plan is open, and
// Write it for a new dish.
function mealRow(chef: Chef, meal: PlannedMeal, slots: MealSlot[], actions?: { swap: () => Promise<void>, remove: () => void }): HTMLElement {
  const slot = slots.find((item) => item.key === meal.slot)?.label ?? meal.slot
  const problem = el('div', { role: 'status' })
  const buttons: HTMLElement[] = []
  if (meal.kind === 'new') {
    const write = el('button', { type: 'button', class: 'button button--small button--accent' }, icon(ICONS.sparkle, 16), 'Write it')
    write.addEventListener('click', () => showCreated(chef, { idea: `${meal.name}. ${meal.why}`.slice(0, 300), pantry: 'mostly', useKitchen: true }))
    buttons.push(write)
  }
  if (actions) {
    const label = meal.kind === 'open' ? 'Fill it' : 'Swap'
    const swap = el('button', { type: 'button', class: 'button button--small', text: label })
    swap.addEventListener('click', async () => {
      swap.disabled = true
      swap.textContent = 'Swapping...'
      try {
        await actions.swap()
      } catch (error) {
        problem.replaceChildren(errorMessage(errorText(error, 'Chef could not find another meal.')))
        swap.disabled = false
        swap.textContent = label
      }
    })
    const remove = el('button', { type: 'button', class: 'icon-button', 'aria-label': `Remove ${meal.name}` }, icon(ICONS.close, 16))
    remove.addEventListener('click', actions.remove)
    remove.setAttribute('aria-label', meal.kind === 'open' ? 'Leave it open' : `Remove ${meal.name}`)
    buttons.push(swap, remove)
  }
  let name: HTMLElement = el('p', { class: 'chef-plan-name', text: meal.kind === 'open' ? 'Not planned yet' : meal.name })
  const slug = meal.kind === 'recipe' ? meal.slug : null
  if (slug) {
    name = el('a', { class: 'chef-plan-name', href: `/recipes/${encodeURIComponent(slug)}`, text: meal.name })
    name.addEventListener('click', (event) => {
      event.preventDefault()
      chef.navigate(`/recipes/${encodeURIComponent(slug)}`)
    })
  }
  const why = [meal.why, meal.totalMinutes ? `${meal.totalMinutes} min` : ''].filter(Boolean).join(' · ')
  return el('li', { class: `chef-plan-meal chef-plan-meal--${meal.kind}` },
    el('div', { class: 'chef-plan-head' },
      el('span', { class: 'chef-plan-slot', text: slot }),
      el('span', { class: meal.kind === 'recipe' ? 'pill pill--accent' : 'pill', text: KIND_LABEL[meal.kind] })),
    name,
    why ? el('p', { class: 'chef-plan-why', text: why }) : '',
    meal.kind === 'new' ? el('p', { class: 'field-hint', text: 'Not added to the plan: write it, save it to the inbox and plan it once approved.' }) : '',
    buttons.length ? el('div', { class: 'chef-recipe-actions' }, ...buttons) : '',
    problem)
}

function showPlan(chef: Chef, request: PlanRequest, slots: MealSlot[], weekStart: 'monday' | 'sunday'): void {
  const body = el('div', { class: 'chef-result' })
  const add = el('button', { type: 'button', class: 'button button--accent chef-submit', text: 'Add to plan', disabled: true })
  const footer = el('div', { class: 'chef-plan-footer' }, add)
  let meals: PlannedMeal[] = []
  let note = ''
  let servings = 2
  let skipped = 0
  chef.show({ title: 'Your meal plan', body, footer })

  const addable = (): PlannedMeal[] => meals.filter((meal) => meal.kind === 'recipe' || meal.kind === 'leftovers')

  function draw(): void {
    const days = [...new Set(meals.map((meal) => meal.date))]
    const count = addable().length
    add.disabled = !count
    add.textContent = count ? `Add ${plural(count, 'meal')} to plan` : 'Nothing to add'
    body.replaceChildren(
      note ? el('p', { class: 'chef-recipe-note', text: note }) : '',
      skipped ? el('p', { class: 'field-hint', text: `${plural(skipped, 'meal')} already planned ${skipped === 1 ? 'was' : 'were'} left as ${skipped === 1 ? 'it is' : 'they are'}.` }) : '',
      meals.length
        ? el('div', { class: 'chef-plan' }, ...days.map((date) => el('section', { class: 'chef-plan-day' },
          el('h4', { class: 'chef-plan-date', text: formatDay(date, 'long') }),
          el('ul', { class: 'chef-plan-meals' }, ...meals.filter((meal) => meal.date === date).map((meal) => mealRow(chef, meal, slots, {
            swap: async () => {
              const next = await swapMeal(request, meal, meals)
              meals = meals.map((item) => item === meal ? next : item)
              draw()
            },
            remove: () => {
              meals = meals.filter((item) => item !== meal)
              draw()
            }
          }))))))
        : el('p', { class: 'muted', text: 'Every meal was removed. Go back to plan again.' }))
  }

  async function load(): Promise<void> {
    add.disabled = true
    body.replaceChildren(working('Chef is planning your meals, about 10 seconds...'))
    try {
      const answer = await planMeals(request)
      ;({ note, servings, skipped } = answer)
      const open: PlannedMeal[] = answer.open.map((cell) => ({ ...cell, kind: 'open', name: '', why: '', slug: null, totalMinutes: null }))
      const order = (meal: PlannedMeal): string => `${meal.date}|${slots.findIndex((slot) => slot.key === meal.slot)}`
      meals = [...answer.meals, ...open].sort((a, b) => order(a).localeCompare(order(b)))
      draw()
    } catch (problem) {
      const retry = el('button', { type: 'button', class: 'button', text: 'Try again' })
      retry.addEventListener('click', () => void load())
      body.replaceChildren(errorMessage(errorText(problem, 'Chef could not plan those meals.')), retry)
    }
  }

  add.addEventListener('click', async () => {
    const entries: NewEntry[] = addable().map((meal) => meal.kind === 'recipe' && meal.slug
      ? { date: meal.date, slot: meal.slot, recipe: meal.slug, servings }
      : { date: meal.date, slot: meal.slot, note: meal.name })
    add.disabled = true
    try {
      await addEntries(entries)
      const first = entries.map((entry) => entry.date).sort()[0]
      const left = meals.filter((meal) => meal.kind === 'new')
      const open = el('button', { type: 'button', class: 'button button--accent' }, icon(ICONS.plan, 16), 'Open the plan')
      open.addEventListener('click', () => chef.navigate(`/plan?week=${startOfWeek(first, weekStart)}`))
      meals = left
      body.replaceChildren(
        el('p', { class: 'message message--success', text: `Added ${plural(entries.length, 'meal')} to the plan.` }),
        left.length ? el('p', { class: 'muted', text: 'Still to write:' }) : '',
        left.length ? el('div', { class: 'chef-plan' }, el('ul', { class: 'chef-plan-meals' }, ...left.map((meal) => mealRow(chef, meal, slots)))) : '',
        el('div', { class: 'row' }, open))
      footer.replaceChildren()
    } catch (problem) {
      body.prepend(errorMessage(errorText(problem, 'The meals could not be added.')))
      add.disabled = false
    }
  })

  void load()
}

// Days, meals, a few rules and wishes; Chef plans the empty ones.
export function showPlanForm(chef: Chef): void {
  const body = el('div', { class: 'chef-result' }, working('Loading your plan settings...'))
  chef.show({ title: 'Plan my meals', body })
  getPlanProfile().then((profile) => {
    const today = todayIn(profile.timeZone)
    const slots = profile.mealSlots.filter((slot) => !slot.hidden)
    const { rows, chosen } = dayRows(today, profile.weekStart)
    const meals = new Set([slots.some((slot) => slot.key === 'dinner') ? 'dinner' : slots[0]?.key].filter(Boolean) as string[])
    const request: PlanRequest = { days: [], slots: [], usePantry: true, quickWeeknights: true, tryNew: false }
    const notes = el('input', { class: 'input', id: 'chef-plan-notes', type: 'text', maxlength: 300, autocomplete: 'off', placeholder: 'Pizza on Friday, no fish, kids eat early Wednesday' })
    const problem = el('div', { role: 'status' })
    const submit = el('button', { type: 'submit', class: 'button button--accent chef-submit' }, icon(ICONS.sparkle, 18), 'Plan my meals')

    const form = el('form', { class: 'stack chef-form-view' },
      el('div', { class: 'field' }, el('span', { class: 'field-label', text: 'Days' }),
        ...rows.filter(([, days]) => days.length).map(([label, days]) => el('div', { class: 'chef-plan-week' },
          el('span', { class: 'field-hint', text: label }),
          el('div', { class: 'chef-chips', role: 'group', 'aria-label': label }, ...days.map((day) => chip(formatDay(day), chosen.has(day), (on) => {
            if (on) chosen.add(day)
            else chosen.delete(day)
          })))))),
      el('div', { class: 'field' }, el('span', { class: 'field-label', text: 'Meals' }),
        el('div', { class: 'chef-chips', role: 'group', 'aria-label': 'Meals' }, ...slots.map((slot) => chip(slot.label, meals.has(slot.key), (on) => {
          if (on) meals.add(slot.key)
          else meals.delete(slot.key)
        })))),
      toggle('Use what I have', 'Plan around the pantry and use fresh food first.', request.usePantry, (on) => { request.usePantry = on }),
      toggle('Quick on weeknights', 'At most 30 minutes Monday to Thursday.', request.quickWeeknights, (on) => { request.quickWeeknights = on }),
      toggle('Include 1 new recipe to try', 'Chef suggests it; you write it and approve it in the inbox.', request.tryNew, (on) => { request.tryNew = on }),
      el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'chef-plan-notes', text: 'Anything else?' }), notes),
      el('p', { class: 'field-hint', text: 'Chef uses your recipes first and fills only meals that are not planned yet.' }),
      problem,
      submit)

    form.addEventListener('submit', (event) => {
      event.preventDefault()
      if (!chosen.size || !meals.size) {
        problem.replaceChildren(errorMessage(!chosen.size ? 'Pick at least one day.' : 'Pick at least one meal.'))
        return
      }
      problem.replaceChildren()
      showPlan(chef, { ...request, days: [...chosen].sort(), slots: [...meals], notes: notes.value.trim() || undefined }, slots, profile.weekStart)
    })
    body.replaceChildren(form)
  }, (error) => {
    body.replaceChildren(errorMessage(errorText(error, 'The plan settings could not be loaded.')))
  })
}
