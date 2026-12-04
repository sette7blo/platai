import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { openSheet } from '../shared/sheet.js'
import { makePicture, type RecipeRef } from './api.js'
import { errorMessage, errorText, working } from './context.js'

// A stored picture as a file, to upload like an image the user chose.
export async function pictureFile(image: string): Promise<File> {
  const blob = await (await fetch(image)).blob()
  return new File([blob], image.split('/').pop() ?? 'picture.jpg', { type: blob.type || 'image/jpeg' })
}

// Makes a picture of a recipe (a library slug, or the recipe as it stands in
// a form) and shows it; `onUse` gets the stored picture's path. Nothing
// changes until the user chooses Use this picture.
export function openPictureSheet(recipe: RecipeRef, name: string, onUse: (image: string) => Promise<void>): void {
  let image: string | null = null
  const body = el('div', { class: 'stack' })
  const again = el('button', { type: 'button', class: 'button' }, icon(ICONS.sparkle, 16), 'Another picture')
  const use = el('button', { type: 'button', class: 'button button--accent', text: 'Use this picture', disabled: true })
  const sheet = openSheet({ title: `A picture of ${name}`, content: body, footer: [again, use] })

  async function make(): Promise<void> {
    again.disabled = true
    use.disabled = true
    body.replaceChildren(el('div', { class: 'chef-picture chef-picture--empty' }, working('Making a picture, about 5 seconds...')))
    try {
      image = await makePicture(recipe)
      body.replaceChildren(
        el('img', { class: 'chef-picture', src: image, alt: `${name}, a picture made by Chef` }),
        el('p', { class: 'field-hint', text: 'Made from the recipe by the AI service. Nothing changes until you choose Use this picture.' }))
      use.disabled = false
    } catch (problem) {
      body.replaceChildren(errorMessage(errorText(problem, 'The picture could not be made.')))
    }
    again.disabled = false
  }

  again.addEventListener('click', () => void make())
  use.addEventListener('click', async () => {
    if (!image) return
    use.disabled = true
    again.disabled = true
    try {
      await onUse(image)
      sheet.close()
    } catch (problem) {
      body.append(errorMessage(errorText(problem, 'The picture could not be used.')))
      use.disabled = false
      again.disabled = false
    }
  })
  void make()
}
