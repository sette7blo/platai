import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { openSheet } from '../shared/sheet.js'
import { makePicture } from './api.js'
import { errorMessage, errorText, working } from './context.js'

// Makes a picture for one of the user's recipes; `onUse` receives it as a
// file to upload like any chosen image, so nothing changes until then.
export function openPictureSheet(recipe: { slug: string, name: string }, onUse: (file: File) => Promise<void>): void {
  let image: string | null = null
  const body = el('div', { class: 'stack' })
  const again = el('button', { type: 'button', class: 'button' }, icon(ICONS.sparkle, 16), 'Another picture')
  const use = el('button', { type: 'button', class: 'button button--accent', text: 'Use this picture', disabled: true })
  const sheet = openSheet({ title: `A picture of ${recipe.name}`, content: body, footer: [again, use] })

  async function make(): Promise<void> {
    again.disabled = true
    use.disabled = true
    body.replaceChildren(el('div', { class: 'chef-picture chef-picture--empty' }, working('Making a picture, about 5 seconds...')))
    try {
      image = await makePicture(recipe.slug)
      body.replaceChildren(
        el('img', { class: 'chef-picture', src: image, alt: `${recipe.name}, a picture made by Chef` }),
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
      const blob = await (await fetch(image)).blob()
      await onUse(new File([blob], image.split('/').pop() ?? 'picture.jpg', { type: blob.type || 'image/jpeg' }))
      sheet.close()
    } catch (problem) {
      body.append(errorMessage(errorText(problem, 'The picture could not be used.')))
      use.disabled = false
      again.disabled = false
    }
  })
  void make()
}
