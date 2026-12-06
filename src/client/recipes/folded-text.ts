import { el } from '../shared/dom.js'

// A recipe's description, folded to three lines when it runs longer (blog
// intros), with More and Less. The button shows only when the text is cut.
export function foldedDescription(text: string): HTMLElement {
  const body = el('p', { class: 'recipe-description recipe-description--folded', id: 'recipe-description', text })
  const toggle = el('button', { type: 'button', class: 'recipe-description-more', 'aria-controls': 'recipe-description', 'aria-expanded': 'false', text: 'More', hidden: true })
  toggle.addEventListener('click', () => {
    const folded = body.classList.toggle('recipe-description--folded')
    toggle.textContent = folded ? 'More' : 'Less'
    toggle.setAttribute('aria-expanded', String(!folded))
  })
  // Measured once laid out: whether the folded text hides anything.
  requestAnimationFrame(() => { toggle.hidden = body.scrollHeight <= body.clientHeight + 1 })
  return el('div', { class: 'recipe-description-wrap' }, body, toggle)
}
