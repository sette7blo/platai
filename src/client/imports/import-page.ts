import type { PageContext } from '../app/pages.js'
import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { pageHeading } from '../shared/page-chrome.js'
import { pageEmpty } from '../shared/page-states.js'
import { createRecipe } from '../recipes/api.js'
import { applyImage } from '../recipes/editor-page.js'
import { draftFromImport } from '../recipes/editor-model.js'
import { mountRecipeForm } from '../recipes/recipe-form.js'
import type { ImportDraft } from './api.js'
import { dropImport, heldImport } from './pending.js'

export function sourceLabel(item: Pick<ImportDraft, 'sourceType' | 'sourceUrl'>): string {
  if (item.sourceUrl) {
    try {
      return new URL(item.sourceUrl).hostname.replace(/^www\./, '')
    } catch {
      return item.sourceUrl
    }
  }
  const labels: Record<string, string> = { text: 'Pasted text', photo: 'Photo' }
  return labels[item.sourceType] ?? item.sourceType
}

export const isDuplicateWarning = (warning: string): boolean => /duplicate/i.test(warning)

// Where the recipe came from and what to check, above the form.
function intro(item: ImportDraft): HTMLElement {
  const source = item.sourceUrl && /^https?:\/\//i.test(item.sourceUrl)
    ? el('a', { class: 'recipe-source', href: item.sourceUrl, target: '_blank', rel: 'noopener noreferrer' }, icon(ICONS.link, 15), sourceLabel(item))
    : el('span', { class: 'pill', text: sourceLabel(item) })
  return el('section', { class: 'card import-check', 'aria-label': 'Import details' },
    el('p', { class: 'muted', text: 'Check it over, then save it to add it to your recipes.' }),
    source,
    item.warnings.length ? el('ul', { class: 'import-warnings' },
      ...item.warnings.map((warning) => el('li', { class: isDuplicateWarning(warning) ? 'import-warning--duplicate' : '', text: warning }))) : null)
}

// An import, filled into the recipe form. Nothing is stored until Save.
export function renderImport(main: HTMLElement, context: PageContext): void {
  const back = { href: '/recipes/add', label: 'Add a recipe' }
  const item = heldImport()
  if (!item) {
    main.append(
      pageHeading(context, { title: 'Imported recipe', back }),
      pageEmpty({ title: 'Nothing to finish', description: 'The import was saved or closed already.', action: { label: 'Add a recipe', href: '/recipes/add' } }))
    return
  }
  mountRecipeForm(main, context, {
    title: 'Imported recipe',
    draft: draftFromImport(item.draft),
    image: item.image,
    saveLabel: 'Save recipe',
    cancelHref: '/recipes/add',
    back,
    intro: intro(item),
    leaveText: 'Leave without saving? This recipe is not in your library yet.',
    async save(payload, change) {
      const recipe = await createRecipe(payload, change.kind === 'none' ? item.image : null)
      dropImport()
      return applyImage(recipe, change.kind === 'remove' ? { kind: 'none' } : change)
    }
  })
}
