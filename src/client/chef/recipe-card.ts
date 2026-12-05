import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { changeRecipe, makePicture, saveRecipe, stepLines, type ChefRecipe } from './api.js'
import { errorMessage, errorText, working, type Chef } from './context.js'

const QUICK_CHANGES = ['Less spicy', 'Make it vegetarian', 'Fewer ingredients', 'Instant Pot', 'Halve it', 'Double it']

export interface CardOptions {
  recipe: ChefRecipe
  note?: string
  changes?: string[]
  // "Try another": a new recipe for the same request.
  onAnother?: () => void
  // Told the inbox item when the recipe is saved.
  onSaved?: (inboxId: number) => void
  savedText?: string
}

function minutes(duration: unknown): string | null {
  const match = typeof duration === 'string' ? /^PT(?:(\d+)H)?(?:(\d+)M)?$/i.exec(duration) : null
  if (!match) return null
  const total = Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0)
  return total ? `${total} min` : null
}

// A full recipe from Chef: picture, ingredients and steps, with Save to
// inbox, Change something, Try another and Ask about this. Changing it
// replaces the card's recipe; the picture goes, as it showed the old dish.
export function recipeCard(chef: Chef, options: CardOptions): HTMLElement {
  let recipe = options.recipe
  let note = options.note ?? ''
  let changes = options.changes ?? []
  let image: string | null = null
  let savedId: number | null = null
  let busy = ''
  let problem = ''
  let changing = false
  const card = el('article', { class: 'chef-recipe' })

  async function run(label: string, action: () => Promise<void>, fallback: string): Promise<void> {
    busy = label
    problem = ''
    draw()
    try {
      await action()
    } catch (error) {
      problem = errorText(error, fallback)
    }
    busy = ''
    draw()
  }

  function picture(): HTMLElement | string {
    if (busy === 'picture') return el('div', { class: 'chef-picture chef-picture--empty' }, working('Making a picture, about 5 seconds...'))
    if (image) return el('img', { class: 'chef-picture', src: image, alt: `${recipe.name}, a picture made by Chef` })
    return ''
  }

  function changeForm(): HTMLElement {
    const input = el('input', { class: 'input', type: 'text', maxlength: 500, placeholder: 'Describe a change', 'aria-label': 'Change to make' })
    const apply = (text: string): void => {
      if (!text.trim()) return
      changing = false
      void run('change', async () => {
        const result = await changeRecipe(recipe, text.trim(), chef.useKitchen())
        recipe = result.recipe
        changes = result.changes
        note = ''
        image = null
        savedId = null
      }, 'The recipe could not be changed.')
    }
    const form = el('form', { class: 'chef-change-form' }, input, el('button', { type: 'submit', class: 'button button--small button--accent', text: 'Change' }))
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      apply(input.value)
    })
    return el('div', { class: 'chef-change' },
      el('div', { class: 'chef-chips' }, ...QUICK_CHANGES.map((text) => {
        const chip = el('button', { type: 'button', class: 'chip', text })
        chip.addEventListener('click', () => apply(text))
        return chip
      })),
      form)
  }

  function actions(): HTMLElement {
    const row = el('div', { class: 'chef-recipe-actions' })
    if (savedId) {
      const open = el('button', { type: 'button', class: 'button button--small' }, icon(ICONS.inbox, 16), 'Open in inbox')
      open.addEventListener('click', () => chef.navigate(`/recipes/inbox/${savedId}`))
      row.append(open)
    } else {
      const save = el('button', { type: 'button', class: 'button button--small button--accent', disabled: Boolean(busy) }, icon(ICONS.inbox, 16), 'Save to inbox')
      save.addEventListener('click', () => void run('save', async () => {
        savedId = (await saveRecipe(recipe, image)).id
        options.onSaved?.(savedId)
        document.dispatchEvent(new CustomEvent('platai:refresh-badges'))
      }, 'It could not be saved.'))
      row.append(save)
    }
    if (chef.capabilities.aiImage) {
      const paint = el('button', { type: 'button', class: 'button button--small', disabled: Boolean(busy) || Boolean(savedId) }, icon(ICONS.sparkle, 16), image ? 'Another picture' : 'Make a picture')
      paint.addEventListener('click', () => void run('picture', async () => { image = await makePicture(recipe) }, 'The picture could not be made.'))
      row.append(paint)
    }
    const change = el('button', { type: 'button', class: 'button button--small', disabled: Boolean(busy), 'aria-expanded': String(changing) }, icon(ICONS.edit, 16), 'Change something')
    change.addEventListener('click', () => {
      changing = !changing
      draw()
    })
    row.append(change)
    if (options.onAnother) {
      const another = el('button', { type: 'button', class: 'button button--small button--quiet', disabled: Boolean(busy), text: 'Try another' })
      another.addEventListener('click', () => options.onAnother?.())
      row.append(another)
    }
    const ask = el('button', { type: 'button', class: 'button button--small button--quiet', disabled: Boolean(busy), text: 'Ask about this' })
    ask.addEventListener('click', () => chef.openChat([{ role: 'assistant', content: `Here is ${recipe.name}. What would you like to know?`, recipe }]))
    row.append(ask)
    return row
  }

  function draw(): void {
    if (busy === 'change') {
      card.replaceChildren(working('Changing the recipe...'))
      return
    }
    const category = typeof recipe.recipeCategory === 'string' && recipe.recipeCategory ? recipe.recipeCategory[0].toUpperCase() + recipe.recipeCategory.slice(1) : null
    const kcal = /\d+/.exec(String((recipe.nutrition as { calories?: unknown } | undefined)?.calories ?? ''))?.[0]
    const facts = [recipe.recipeYield, minutes(recipe.totalTime), category, kcal ? `about ${kcal} kcal a serving` : null].filter(Boolean).join(' · ')
    const steps = stepLines(recipe)
    card.replaceChildren(
      picture(),
      el('h3', { class: 'chef-recipe-name', text: recipe.name }),
      facts ? el('p', { class: 'chef-recipe-facts', text: facts }) : '',
      recipe.description ? el('p', { class: 'chef-recipe-description', text: recipe.description }) : '',
      changes.length ? el('div', { class: 'chef-recipe-changes' }, el('p', { class: 'chef-recipe-label', text: 'What changed' }), el('ul', {}, ...changes.map((line) => el('li', { text: line })))) : '',
      note ? el('p', { class: 'chef-recipe-note', text: note }) : '',
      el('p', { class: 'chef-recipe-label', text: 'Ingredients' }),
      el('ul', { class: 'chef-recipe-list' }, ...(recipe.recipeIngredient ?? []).map((line) => el('li', { text: line }))),
      steps.length ? el('p', { class: 'chef-recipe-label', text: 'Steps' }) : '',
      steps.length ? el('ol', { class: 'chef-recipe-steps' }, ...steps.map((step) => el('li', { text: step }))) : '',
      savedId ? el('p', { class: 'message message--success', text: options.savedText ?? 'Saved to the inbox. Review it there to add it to your recipes.' }) : '',
      actions(),
      changing ? changeForm() : '',
      problem ? errorMessage(problem) : '')
  }

  draw()
  return card
}
