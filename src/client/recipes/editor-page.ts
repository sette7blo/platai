import type { PageContext } from '../app/pages.js'
import { el } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { createRecipe, getRecipe, removeImage, updateRecipe, uploadImage, type Recipe } from './api.js'
import { draftFromRecipe, emptyDraft } from './editor-model.js'
import type { ImageChange } from './image-field.js'
import { mountRecipeForm } from './recipe-form.js'

// The image goes up after the recipe is saved. A failed upload keeps the
// saved recipe and says so on its page rather than losing the edit.
async function applyImage(recipe: Recipe, change: ImageChange): Promise<string> {
  const path = `/recipes/${recipe.slug}`
  try {
    if (change.kind === 'upload') await uploadImage(recipe.slug, change.file)
    if (change.kind === 'remove') await removeImage(recipe.slug)
    return path
  } catch (error) {
    const reason = error instanceof ApiError ? error.message : 'the upload failed'
    window.alert(`The recipe was saved, but the image was not: ${reason}.`)
    return path
  }
}

export function renderNewRecipe(main: HTMLElement, context: PageContext): void {
  mountRecipeForm(main, context, {
    title: 'New recipe',
    draft: emptyDraft(),
    image: undefined,
    saveLabel: 'Create recipe',
    cancelHref: '/recipes',
    async save(payload, image) {
      return applyImage(await createRecipe(payload), image)
    }
  })
}

export function renderEditRecipe(main: HTMLElement, context: PageContext): void {
  const slug = context.params.slug
  main.append(el('p', { class: 'muted', text: 'Loading recipe...' }))
  getRecipe(slug).then((recipe) => {
    main.replaceChildren()
    mountRecipeForm(main, context, {
      title: `Edit ${recipe.name}`,
      draft: draftFromRecipe(recipe),
      image: recipe.image,
      saveLabel: 'Save changes',
      cancelHref: `/recipes/${recipe.slug}`,
      async save(payload, image) {
        return applyImage(await updateRecipe(recipe.slug, payload), image)
      }
    })
  }, (error) => {
    main.replaceChildren(
      el('h1', { text: 'Edit recipe' }),
      el('p', { class: 'message message--error', text: error instanceof ApiError ? error.message : 'The recipe could not be loaded.' }),
      el('a', { class: 'button', href: '/recipes', text: 'Back to recipes' }))
  })
}
