import { openPictureSheet, pictureFile } from '../chef/picture-sheet.js'
import type { ChefRecipe } from '../chef/api.js'
import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024

// The pending image change, applied by the page after the recipe is saved
// (a new recipe has no slug to upload to before that).
export type ImageChange = { kind: 'none' } | { kind: 'upload', file: File } | { kind: 'remove' }

export interface ImageField {
  element: HTMLElement
  change(): ImageChange
  reset(image: string | null): void
}

export function imageProblem(file: { type: string, size: number }): string | null {
  if (!IMAGE_TYPES.includes(file.type)) return 'Choose a JPEG, PNG or WebP image.'
  if (file.size > MAX_IMAGE_BYTES) return 'The image must be 10 MB or smaller.'
  return null
}

// `describe` gives the recipe as it stands in the form, for Make a picture;
// without it (no image model) the button is not shown.
export function imageField(current: string | null, onChange: () => void, describe?: () => ChefRecipe | null): ImageField {
  let image = current
  let pending: ImageChange = { kind: 'none' }
  let previewUrl = ''
  const preview = el('div', { class: 'editor-image-preview' })
  const error = el('p', { class: 'field-error', role: 'alert', hidden: true })
  const input = el('input', { type: 'file', accept: IMAGE_TYPES.join(','), class: 'visually-hidden', id: 'editor-image-file' })
  const choose = el('label', { class: 'button', for: 'editor-image-file' })
  const remove = el('button', { type: 'button', class: 'button button--quiet', text: 'Remove image' })
  const paint = describe ? el('button', { type: 'button', class: 'button' }, icon(ICONS.sparkle, 16), 'Make a picture') : null
  paint?.addEventListener('click', () => {
    const recipe = describe?.()
    if (!recipe) {
      error.hidden = false
      error.textContent = 'Give the recipe a name and ingredients first.'
      return
    }
    error.hidden = true
    openPictureSheet(recipe, recipe.name, async (image) => {
      pending = { kind: 'upload', file: await pictureFile(image) }
      render()
      onChange()
    })
  })

  function render(): void {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    previewUrl = pending.kind === 'upload' ? URL.createObjectURL(pending.file) : ''
    const src = pending.kind === 'upload' ? previewUrl : pending.kind === 'remove' ? null : image
    preview.replaceChildren(src
      ? el('img', { src, alt: 'Recipe image preview' })
      : el('div', { class: 'recipe-image-empty editor-image-empty', 'aria-hidden': 'true' }, icon(ICONS.plate, 30)))
    choose.textContent = src ? 'Replace image' : 'Choose image'
    remove.hidden = !src
  }

  input.addEventListener('change', () => {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    const problem = imageProblem(file)
    error.hidden = !problem
    error.textContent = problem ?? ''
    if (problem) return
    pending = { kind: 'upload', file }
    render()
    onChange()
  })
  remove.addEventListener('click', () => {
    pending = image ? { kind: 'remove' } : { kind: 'none' }
    render()
    onChange()
  })

  render()
  return {
    element: el('div', { class: 'editor-image' }, preview, el('div', { class: 'stack' }, el('div', { class: 'row' }, choose, paint ?? '', remove, input), error,
      el('p', { class: 'field-hint', text: 'JPEG, PNG or WebP, up to 10 MB. Saved with the recipe.' }))),
    change: () => pending,
    reset(next) {
      image = next
      pending = { kind: 'none' }
      render()
    }
  }
}
