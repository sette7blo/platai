import type { PageContext } from '../app/pages.js'
import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { iconButton, pageHeading, sectionTitle } from '../shared/page-chrome.js'
import { loadingRegion, pageEmpty, pageError, skeleton } from '../shared/page-states.js'
import { deleteRecipe, getRecipe, getUnitSystem, updateRecipe, uploadImage, type Recipe, type Step } from './api.js'
import { openPictureSheet, pictureFile } from '../chef/picture-sheet.js'
import { estimateCalories } from '../chef/api.js'
import { formatCalories } from './calories.js'
import { getPlanProfile } from '../plan/api.js'
import { openAddEntrySheet } from '../plan/entry-sheet.js'
import { todayIn } from '../plan/week.js'
import { categoryLabel } from './categories.js'
import { readServings } from './cook-query.js'
import { pantryText } from '../shared/cook-pantry.js'
import { openCookedSheet } from './cooked-sheet.js'
import { groupItems } from './groups.js'
import { formatMinutes } from './library-filters.js'
import { ingredientItem } from './ingredient-item.js'
import { createKeepAwake, type KeepAwake } from './keep-awake.js'
import { scaleFactor, scaleLine, stepServings } from './scaling.js'
import type { UnitSystem } from './units-table.js'
import { foldedDescription } from './folded-text.js'
import { openRecipeShareSheet } from './recipe-share.js'

function ingredientsList(recipe: Recipe, servings: number, system: UnitSystem): HTMLElement {
  const factor = scaleFactor(recipe.servings, servings)
  const lines = recipe.ingredients.map((line) => scaleLine(line, factor))
  if (!lines.length) return pageEmpty({ compact: true, title: 'No ingredients yet.' })
  return el('div', { class: 'recipe-groups' }, ...groupItems(lines).map(({ group, items }) =>
    el('div', {},
      group ? el('h3', { class: 'recipe-group', text: group }) : null,
      el('ul', { class: 'ingredients' }, ...items.map((line) => ingredientItem(line, system))))))
}

function stepsList(steps: Step[]): HTMLElement {
  if (!steps.length) return pageEmpty({ compact: true, title: 'No steps yet.' })
  let number = 0
  return el('div', { class: 'recipe-groups' }, ...groupItems(steps).map(({ group, items }) =>
    el('div', {},
      group ? el('h3', { class: 'recipe-group', text: group }) : null,
      el('ol', { class: 'steps' }, ...items.map((step) => {
        number++
        return el('li', { class: 'step' },
          el('span', { class: 'step-number', text: String(number).padStart(2, '0'), 'aria-hidden': 'true' }),
          el('p', { text: step.text }))
      })))))
}

function sourceLink(recipe: Recipe): HTMLElement | null {
  if (!recipe.sourceUrl) return null
  let url: URL
  try {
    url = new URL(recipe.sourceUrl)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  return el('a', { class: 'recipe-source', href: url.href, target: '_blank', rel: 'noopener noreferrer' },
    icon(ICONS.link, 15), recipe.sourceName || url.hostname.replace(/^www\./, ''))
}

function facts(recipe: Recipe, extra: HTMLElement | null): HTMLElement | null {
  const pill = (name: keyof typeof ICONS | null, text: string): HTMLElement =>
    el('span', { class: 'pill' }, name ? icon(ICONS[name], 13) : null, text)
  const items = [
    recipe.prepMinutes !== null ? pill('clock', `Prep ${formatMinutes(recipe.prepMinutes)}`) : null,
    recipe.cookMinutes !== null ? pill('clock', `Cook ${formatMinutes(recipe.cookMinutes)}`) : null,
    recipe.totalMinutes !== null && recipe.totalMinutes !== recipe.prepMinutes && recipe.totalMinutes !== recipe.cookMinutes ? pill('clock', `Total ${formatMinutes(recipe.totalMinutes)}`) : null,
    recipe.calories ? pill('flame', formatCalories(recipe.calories, recipe.caloriesEstimated)) : extra,
    recipe.yieldText ? pill(null, recipe.yieldText) : null,
    recipe.rating ? pill('star', `${recipe.rating} of 5`) : null,
    recipe.cookCount ? pill('check', `Cooked ${recipe.cookCount === 1 ? 'once' : `${recipe.cookCount} times`}, last ${recipe.lastCooked}`) : null
  ].filter((item): item is HTMLElement => item !== null)
  return items.length ? el('div', { class: 'recipe-facts' }, ...items) : null
}

// Cook mode keeps the screen on; it belongs to the page, so it survives the
// page redrawing itself and ends when the reader leaves.
function cookSwitch(awake: KeepAwake, state: { on: boolean }, say: (text: string) => void): HTMLButtonElement {
  const button = el('button', { type: 'button', class: 'button cook-switch', 'aria-pressed': 'false' })
  const show = (): void => {
    button.setAttribute('aria-pressed', String(state.on))
    button.title = state.on ? 'The screen stays on. Tap to turn off.' : 'Keep the screen on while cooking'
    button.replaceChildren(icon(state.on ? ICONS.check : ICONS.plate, 18), 'Cook mode')
  }
  // Opened from Today, the phone may refuse until the next tap; cook mode
  // then stays on and the first tap on the page starts it. A refusal of a
  // tap on the switch itself means this browser cannot do it.
  const turnOn = async (automatic: boolean): Promise<void> => {
    state.on = true
    show()
    const kept = await awake.start()
    if (kept || automatic) return
    awake.stop()
    state.on = false
    show()
    say('This browser cannot keep the screen on.')
  }
  button.addEventListener('click', () => {
    if (state.on) {
      awake.stop()
      state.on = false
      show()
    } else {
      say('')
      void turnOn(false)
    }
  })
  show()
  if (state.on) {
    state.on = false
    void turnOn(true)
  }
  return button
}

function render(main: HTMLElement, context: PageContext, initial: Recipe, system: UnitSystem, awake: KeepAwake, cooking: { on: boolean }, startServings?: number): void {
  let recipe = initial
  let servings = startServings ?? recipe.servings
  const error = el('div', { role: 'status' })
  const showError = (problem: unknown): void => {
    error.replaceChildren(el('p', { class: 'message message--error', text: problem instanceof ApiError ? problem.message : 'Something went wrong.' }))
  }

  const ingredients = el('div')
  const servingsValue = el('output', { class: 'stepper-value', 'aria-live': 'polite' })
  const less = el('button', { type: 'button', class: 'stepper-button', 'aria-label': 'Fewer servings' }, icon(ICONS.minus, 16))
  const more = el('button', { type: 'button', class: 'stepper-button', 'aria-label': 'More servings' }, icon(ICONS.plus, 16))
  const reset = el('button', { type: 'button', class: 'button button--small button--quiet', text: 'Reset' })
  const renderIngredients = (): void => {
    servingsValue.textContent = `${Number(servings.toFixed(2))} serving${servings === 1 ? '' : 's'}`
    reset.hidden = servings === recipe.servings
    ingredients.replaceChildren(ingredientsList(recipe, servings, system))
  }
  less.addEventListener('click', () => { servings = stepServings(servings, -1); renderIngredients() })
  more.addEventListener('click', () => { servings = stepServings(servings, 1); renderIngredients() })
  reset.addEventListener('click', () => { servings = recipe.servings; renderIngredients() })

  const favourite = iconButton('star', 'Favourite', { pressed: recipe.favourite })
  favourite.addEventListener('click', async () => {
    try {
      recipe = await updateRecipe(recipe.slug, { favourite: !recipe.favourite })
      favourite.setAttribute('aria-pressed', String(recipe.favourite))
    } catch (problem) {
      showError(problem)
    }
  })
  const edit = iconButton('edit', 'Edit recipe', { href: `/recipes/${recipe.slug}/edit` })
  const share = iconButton('upload', 'Share recipe')
  share.addEventListener('click', () => openRecipeShareSheet(recipe, servings, system, (text) => {
    error.replaceChildren(el('p', { class: 'message message--success', text }))
  }))

  const archive = el('button', { type: 'button', class: 'button button--small button--quiet' }, icon(ICONS.archive, 16), recipe.archived ? 'Unarchive' : 'Archive')
  archive.addEventListener('click', async () => {
    if (!recipe.archived && !window.confirm(`Archive "${recipe.name}"? It is hidden from the library and from planning, and kept for history.`)) return
    try {
      recipe = await updateRecipe(recipe.slug, { archived: !recipe.archived })
      main.replaceChildren()
      render(main, context, recipe, system, awake, cooking, servings)
    } catch (problem) {
      showError(problem)
    }
  })
  const remove = el('button', { type: 'button', class: 'button button--small button--quiet recipe-delete' }, icon(ICONS.trash, 16), 'Delete')
  remove.addEventListener('click', async () => {
    if (!window.confirm(`Delete "${recipe.name}" for good? This cannot be undone. Archiving keeps it out of sight instead.`)) return
    try {
      await deleteRecipe(recipe.slug)
      context.navigate('/recipes', { replace: true })
    } catch (problem) {
      showError(problem)
    }
  })

  const cook = cookSwitch(awake, cooking, (text) => {
    error.replaceChildren(text ? el('p', { class: 'message message--error', text }) : '')
  })
  const cooked = el('button', { type: 'button', class: 'button' }, icon(ICONS.check, 18), 'Mark cooked')
  cooked.addEventListener('click', () => openCookedSheet(recipe, servings, async (entry, pantry) => {
    try {
      recipe = await getRecipe(recipe.slug)
    } catch {
      // The entry is saved; the page only misses the new count until reloaded.
    }
    main.replaceChildren()
    render(main, context, recipe, system, awake, cooking, servings)
    main.querySelector('.recipe-intro [role="status"]')?.replaceChildren(
      el('p', { class: `message ${pantry?.error ? 'message--warning' : 'message--success'}`, text: `Marked cooked on ${entry.date}. ${pantryText(pantry)}`.trim() }))
  }))

  // Planned for today in the profile's time zone and first visible slot;
  // both can be changed in the sheet.
  const plan = el('button', { type: 'button', class: 'button', disabled: recipe.archived }, icon(ICONS.plan, 18), 'Add to plan')
  plan.addEventListener('click', async () => {
    try {
      const profile = await getPlanProfile()
      const slot = profile.mealSlots.find((item) => item.key === 'dinner' && !item.hidden) ?? profile.mealSlots.find((item) => !item.hidden)
      openAddEntrySheet({
        date: todayIn(profile.timeZone),
        slot: slot?.key ?? profile.mealSlots[0].key,
        slots: profile.mealSlots,
        defaultServings: profile.defaultServings,
        recipe: { slug: recipe.slug, name: recipe.name, image: recipe.image, servings: recipe.servings },
        onSaved: (entry) => {
          error.replaceChildren(el('p', { class: 'message message--success' }, `Planned for ${entry.date}. `, el('a', { href: `/plan?week=${entry.date}`, text: 'Open the plan' })))
        }
      })
    } catch (problem) {
      showError(problem)
    }
  })

  // Without calories, Chef can estimate them; the estimate is saved marked.
  const caloriesButton = (): HTMLElement | null => {
    if (!context.capabilities.ai || recipe.calories) return null
    const button = el('button', { type: 'button', class: 'pill pill--button' }, icon(ICONS.flame, 13), 'Estimate calories')
    button.addEventListener('click', async () => {
      button.disabled = true
      button.lastChild!.textContent = 'Estimating...'
      try {
        const calories = await estimateCalories(recipe.slug)
        recipe = await updateRecipe(recipe.slug, { calories, caloriesEstimated: true })
        main.replaceChildren()
        render(main, context, recipe, system, awake, cooking, servings)
      } catch (problem) {
        button.disabled = false
        button.lastChild!.textContent = 'Estimate calories'
        showError(problem)
      }
    })
    return button
  }

  // Without a photo, Chef can make one when the server has an image model.
  const pictureButton = (): HTMLElement | string => {
    if (!context.capabilities.aiImage) return ''
    const make = el('button', { type: 'button', class: 'button button--small' }, icon(ICONS.sparkle, 16), 'Make a picture')
    make.addEventListener('click', () => openPictureSheet(recipe.slug, recipe.name, async (image) => {
      recipe = await uploadImage(recipe.slug, await pictureFile(image))
      main.replaceChildren()
      render(main, context, recipe, system, awake, cooking, servings)
    }))
    return el('div', { class: 'recipe-picture-empty' }, el('p', { class: 'muted', text: 'No photo yet.' }), make)
  }

  const eyebrow = [categoryLabel(recipe.category), recipe.cuisine].filter(Boolean).join(' \u00b7 ')
  const tags = recipe.tags.length ? el('div', { class: 'row' }, ...recipe.tags.map((tag) => el('a', { class: 'chip', href: `/recipes?tag=${encodeURIComponent(tag)}`, text: `#${tag}` }))) : null

  main.append(
    pageHeading(context, { title: recipe.name, eyebrow, back: { href: '/recipes', label: 'Recipes' }, actions: [favourite, share, edit] }),
    el('div', { class: 'recipe-intro' },
      recipe.archived ? el('p', { class: 'message message--warning', text: 'Archived: hidden from the library and from planning.' }) : '',
      facts(recipe, caloriesButton()) ?? '',
      recipe.description ? foldedDescription(recipe.description) : '',
      el('div', { class: 'recipe-main-actions' }, cook, plan, cooked),
      error),
    recipe.image ? el('img', { class: 'recipe-hero', src: recipe.image, alt: '' }) : pictureButton(),
    el('div', { class: 'recipe-columns' },
      el('section', { class: 'card recipe-ingredients', 'aria-labelledby': 'recipe-ingredients' },
        sectionTitle('Ingredients', 'recipe-ingredients'),
        el('div', { class: 'stepper-row' }, el('div', { class: 'stepper' }, less, servingsValue, more), reset),
        ingredients),
      el('section', { class: 'card', 'aria-labelledby': 'recipe-steps' },
        sectionTitle('Steps', 'recipe-steps'),
        stepsList(recipe.steps))),
    recipe.notes || tags || recipe.sourceUrl ? el('section', { class: 'card', 'aria-labelledby': 'recipe-more' },
      sectionTitle(recipe.notes ? 'Notes' : 'Tags and source', 'recipe-more'),
      recipe.notes ? el('p', { class: 'recipe-notes', text: recipe.notes }) : '',
      tags ?? '',
      sourceLink(recipe) ?? '') : '',
    el('div', { class: 'recipe-actions' },
      el('a', { class: 'button button--small button--quiet', href: `/api/recipes/${recipe.slug}/export`, download: `${recipe.slug}.json` }, icon(ICONS.download, 16), 'Export JSON'),
      archive,
      remove))
  renderIngredients()
}

function pageSkeleton(): HTMLElement {
  return loadingRegion('Loading recipe', 'recipe-loading',
    skeleton({ height: 14, width: '30%', radius: 'pill' }),
    skeleton({ height: 36, width: '70%', radius: 'md' }),
    skeleton({ aspect: '16 / 7' }),
    el('div', { class: 'recipe-columns' }, skeleton({ height: 260 }), skeleton({ height: 260 })))
}

export function renderRecipePage(main: HTMLElement, context: PageContext): () => void {
  context.setBack({ href: '/recipes', label: 'Recipes' })
  main.append(pageSkeleton())
  const awake = createKeepAwake()
  // Today's Cook opens the page with ?cook=1 and the planned servings.
  const cooking = { on: context.query.get('cook') === '1' }
  let left = false
  Promise.all([getRecipe(context.params.slug), getUnitSystem()]).then(([recipe, system]) => {
    if (left) return
    main.replaceChildren()
    render(main, context, recipe, system, awake, cooking, readServings(context.query.get('servings'), recipe.servings))
  }, (error) => {
    if (left) return
    const missing = error instanceof ApiError && error.status === 404
    main.replaceChildren(
      pageHeading(context, { title: missing ? 'Recipe not found' : 'Recipe', back: { href: '/recipes', label: 'Recipes' } }),
      missing
        ? pageEmpty({ title: 'This recipe is not here', description: 'It may have been deleted.', action: { label: 'Back to recipes', href: '/recipes' } })
        : pageError(error instanceof ApiError ? error.message : 'The recipe could not be loaded.', () => context.navigate(context.path, { replace: true })))
  })
  return () => {
    left = true
    awake.stop()
  }
}
