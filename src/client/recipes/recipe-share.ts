// Share a recipe as text to cook from, or as a picture card to show it off.
// Both are made in the browser; nothing new is reachable from outside.
import { el, icon } from '../shared/dom.js'
import { ICONS, type IconName } from '../shared/icons.js'
import { shareImage } from '../shared/image-share.js'
import { shareText } from '../shared/share-text.js'
import { openSheet } from '../shared/sheet.js'
import type { Recipe } from './api.js'
import { recipeCardFile } from './recipe-card-image.js'
import { recipeShareText } from './recipe-text.js'
import type { UnitSystem } from './units-table.js'

function choice(iconName: IconName, title: string, hint: string): HTMLButtonElement {
  return el('button', { type: 'button', class: 'share-choice' },
    icon(ICONS[iconName], 20),
    el('span', { class: 'share-choice-text' }, el('strong', { text: title }), el('span', { class: 'muted', text: hint })))
}

// The card is drawn first and shown as a preview; sharing it is a second tap,
// because phones only open the share menu straight after a tap.
export function openRecipeShareSheet(recipe: Recipe, servings: number, system: UnitSystem, say: (text: string) => void): void {
  const status = el('div', { role: 'status' })
  const asText = choice('recipes', 'As text', 'Ingredients and steps, ready to cook from.')
  const asCard = choice('plate', 'As a card', 'A picture with the photo and the ingredients.')
  const body = el('div', { class: 'stack' }, asText, asCard)
  const shareCard = el('button', { type: 'button', class: 'button button--accent', hidden: true, disabled: true }, icon(ICONS.upload, 16), 'Share card')
  let previewUrl = ''
  const sheet = openSheet({
    title: 'Share recipe',
    content: el('div', { class: 'stack' }, body, status),
    footer: [shareCard],
    onClose: () => { if (previewUrl) URL.revokeObjectURL(previewUrl) }
  })
  let card: File | null = null

  asText.addEventListener('click', async () => {
    sheet.close()
    const result = await shareText(recipe.name, recipeShareText(recipe, servings, system))
    if (result === 'copied') say('Copied the recipe.')
  })
  asCard.addEventListener('click', async () => {
    body.replaceChildren(el('p', { class: 'field-hint', text: 'Making the card...' }))
    shareCard.hidden = false
    try {
      card = await recipeCardFile(recipe, servings, system)
      previewUrl = URL.createObjectURL(card)
      body.replaceChildren(el('img', { class: 'share-preview', src: previewUrl, alt: `The ${recipe.name} card` }))
      shareCard.disabled = false
    } catch (problem) {
      body.replaceChildren()
      status.replaceChildren(el('p', { class: 'message message--error', text: problem instanceof Error ? problem.message : 'The card could not be made.' }))
    }
  })
  shareCard.addEventListener('click', async () => {
    if (!card) return
    const result = await shareImage(card)
    if (result === 'cancelled') return
    sheet.close()
    if (result === 'downloaded') say('Saved the card to your downloads.')
  })
}
