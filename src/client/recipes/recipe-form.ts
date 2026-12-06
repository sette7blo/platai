import type { PageContext } from '../app/pages.js'
import { append, el } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { pageHeading, sectionTitle } from '../shared/page-chrome.js'
import { CATEGORIES } from './categories.js'
import type { ChefRecipe } from '../chef/api.js'
import { draftToPayload, type Draft, type EditableLine, type Problems } from './editor-model.js'
import { caloriesField } from './calories-field.js'
import { imageField, type ImageChange } from './image-field.js'
import { ingredientEditor } from './ingredient-editor.js'
import { stepEditor } from './step-editor.js'

// The recipe form, shared by the editor pages and an import being finished.
export interface RecipeFormOptions {
  title: string
  draft: Draft
  image: string | null | undefined
  saveLabel: string
  cancelHref: string
  back: { href: string, label: string }
  intro?: HTMLElement | null
  // Asked on leaving even without edits: the recipe is not stored yet.
  leaveText?: string
  // Saves the payload and returns where to go next.
  save(payload: Record<string, unknown>, image: ImageChange): Promise<string>
}

// A form line as text, for a picture prompt.
const lineText = (line: EditableLine): string => [line.amount, line.unit, line.food, line.note].map((part) => part.trim()).filter(Boolean).join(' ')

type TextKey = { [K in keyof Draft]: Draft[K] extends string ? K : never }[keyof Draft]

const FIELDS = ['name', 'description', 'servings', 'yieldText', 'prepMinutes', 'cookMinutes', 'totalMinutes', 'calories', 'category',
  'cuisine', 'tags', 'rating', 'sourceUrl', 'sourceName', 'notes', 'ingredients', 'steps']

export function mountRecipeForm(main: HTMLElement, context: PageContext, options: RecipeFormOptions): void {
  const draft: Draft = { ...options.draft }
  const errors = new Map<string, HTMLElement>()
  let saved = false
  let snapshot = ''
  const current = (): string => JSON.stringify([draft, ingredients.value(), steps.value(), image.change().kind])
  // The leave guard compares snapshots, so edits need no notification.
  const changed = (): void => {}

  function errorSlot(field: string): HTMLElement {
    const slot = el('p', { class: 'field-error', role: 'alert', hidden: true })
    errors.set(field, slot)
    return slot
  }

  function field(label: string, control: HTMLElement, key: string, hint?: string): HTMLElement {
    const id = `recipe-${key}`
    control.id = id
    return el('div', { class: 'field' },
      el('label', { class: 'field-label', for: id, text: label }),
      control,
      hint ? el('span', { class: 'field-hint', text: hint }) : null,
      errorSlot(key))
  }

  function text(key: TextKey, attributes: Record<string, string | number | boolean> = {}): HTMLInputElement {
    const input = el('input', { class: 'input', type: 'text', value: draft[key], ...attributes })
    input.addEventListener('input', () => { draft[key] = input.value })
    return input
  }

  function area(key: TextKey, rows: number, maxlength: number): HTMLTextAreaElement {
    const element = el('textarea', { class: 'textarea', rows, maxlength })
    element.value = draft[key]
    element.addEventListener('input', () => { draft[key] = element.value })
    return element
  }

  function select(key: TextKey, choices: Array<[string, string]>): HTMLSelectElement {
    const element = el('select', { class: 'select' }, ...choices.map(([value, label]) => el('option', { value, text: label, selected: value === draft[key] })))
    element.addEventListener('change', () => { draft[key] = element.value })
    return element
  }

  const favourite = el('input', { type: 'checkbox', checked: draft.favourite })
  favourite.addEventListener('change', () => { draft.favourite = favourite.checked })

  const ingredients = ingredientEditor(draft.ingredients, changed)
  // The recipe as it stands, for a picture made by Chef.
  const describe = (): ChefRecipe | null => {
    const lines = ingredients.value().map(lineText).filter(Boolean)
    if (!draft.name.trim() || !lines.length) return null
    return { name: draft.name.trim(), description: draft.description.trim() || undefined, recipeIngredient: lines }
  }
  const steps = stepEditor(draft.steps, changed)
  const image = imageField(options.image ?? null, changed, context.capabilities.aiImage ? describe : undefined)
  const formError = el('div', { role: 'alert' })
  const minutes = { inputmode: 'numeric', maxlength: 5, placeholder: 'min' }

  function section(id: string, title: string, ...children: Array<HTMLElement | null>): HTMLElement {
    return el('section', { class: 'card', 'aria-labelledby': id }, sectionTitle(title, id), ...children)
  }

  function showProblems(problems: Problems): void {
    for (const [key, slot] of errors) {
      slot.hidden = !problems[key]
      slot.textContent = problems[key] ?? ''
    }
    ingredients.showError(problems.ingredients ?? null)
    steps.showError(problems.steps ?? null)
    const first = main.querySelector<HTMLElement>('.field-error:not([hidden])')
    first?.closest('.field, section')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }

  const saveButton = el('button', { type: 'submit', class: 'button button--accent', text: options.saveLabel })
  const form = el('form', { class: 'recipe-form stack', novalidate: true })
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    formError.replaceChildren()
    draft.ingredients = ingredients.value()
    draft.steps = steps.value()
    const { payload, problems } = draftToPayload(draft)
    showProblems(problems)
    if (Object.keys(problems).length) return
    saveButton.disabled = true
    try {
      const next = await options.save(payload, image.change())
      saved = true
      context.navigate(next)
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'The recipe could not be saved.'
      const key = error instanceof ApiError ? error.field(FIELDS) : null
      if (key) showProblems({ [key]: message.charAt(0).toUpperCase() + message.slice(1) + '.' })
      else formError.replaceChildren(el('p', { class: 'message message--error', text: message }))
      if (!key) formError.scrollIntoView({ block: 'center', behavior: 'smooth' })
    } finally {
      saveButton.disabled = false
    }
  })

  append(form,
    formError,
    section('recipe-basics', 'Recipe',
      field('Name', text('name', { maxlength: 200, autocomplete: 'off', required: true }), 'name'),
      field('Description', area('description', 3, 2000), 'description'),
      el('div', { class: 'editor-grid' },
        field('Category', select('category', CATEGORIES.map((item): [string, string] => [item.key, item.label])), 'category'),
        field('Cuisine', text('cuisine', { maxlength: 60, placeholder: 'Italian' }), 'cuisine'),
        field('Servings', text('servings', { inputmode: 'decimal', maxlength: 6 }), 'servings', 'The base for scaling.'),
        field('Yield', text('yieldText', { maxlength: 100, placeholder: '1 loaf, 24 cookies' }), 'yieldText')),
      field('Tags', text('tags', { maxlength: 400, placeholder: 'quick, vegetarian' }), 'tags', 'Separate tags with commas.'),
      el('div', { class: 'editor-grid' },
        field('Rating', select('rating', [['', 'No rating'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5']]), 'rating'),
        el('div', { class: 'field editor-favourite' }, el('label', { class: 'check' }, favourite, el('span', { text: 'Favourite' }))))),
    section('recipe-time', 'Time',
      el('div', { class: 'editor-grid editor-grid--3' },
        field('Prep', text('prepMinutes', minutes), 'prepMinutes'),
        field('Cook', text('cookMinutes', minutes), 'cookMinutes'),
        field('Total', text('totalMinutes', minutes), 'totalMinutes', 'Empty: prep + cook.'))),
    section('recipe-energy', 'Calories',
      caloriesField(draft, errorSlot('calories'), context.capabilities.ai ? () => {
        const recipe = describe()
        return recipe && { ...recipe, recipeYield: `${draft.servings.trim() || '4'} servings` }
      } : null)),
    section('recipe-image', 'Image', image.element),
    section('recipe-ingredients', 'Ingredients', ingredients.element),
    section('recipe-steps', 'Steps', steps.element),
    section('recipe-source', 'Source and notes',
      el('div', { class: 'editor-grid' },
        field('Source link', text('sourceUrl', { type: 'url', inputmode: 'url', maxlength: 2000, placeholder: 'https://' }), 'sourceUrl'),
        field('Source name', text('sourceName', { maxlength: 200 }), 'sourceName')),
      field('Notes', area('notes', 4, 5000), 'notes', 'Personal notes. Not included in exports for other apps.')),
    el('div', { class: 'editor-savebar' },
      el('a', { class: 'button button--quiet', href: options.cancelHref, text: 'Cancel' }),
      saveButton))

  append(main, pageHeading(context, { title: options.title, back: options.back }), options.intro, form)
  snapshot = current()
  context.setLeaveGuard(() => {
    if (saved) return null
    if (options.leaveText) return options.leaveText
    return current() !== snapshot ? 'Leave without saving? Your changes to this recipe will be lost.' : null
  })
}
