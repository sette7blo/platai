import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { suggestIdeas, type ChefIdea } from './api.js'
import { errorMessage, errorText, working, type Chef } from './context.js'
import { showCreated } from './create-view.js'

function ideaCard(chef: Chef, idea: ChefIdea): HTMLElement {
  const action = idea.slug
    ? el('button', { type: 'button', class: 'button button--small' }, icon(ICONS.recipes, 16), 'Open recipe')
    : el('button', { type: 'button', class: 'button button--small button--accent' }, icon(ICONS.sparkle, 16), 'Create this')
  action.addEventListener('click', () => {
    if (idea.slug) chef.navigate(`/recipes/${encodeURIComponent(idea.slug)}`)
    else showCreated(chef, { idea: `${idea.name}. ${idea.why}`.slice(0, 300), pantry: 'mostly', useKitchen: true })
  })
  return el('li', { class: 'chef-idea' },
    el('div', { class: 'chef-idea-head' },
      el('h3', { class: 'chef-idea-name', text: idea.name }),
      el('span', { class: idea.library ? 'pill pill--accent' : 'pill', text: idea.library ? 'Your recipe' : 'New idea' })),
    idea.why ? el('p', { class: 'chef-idea-why', text: idea.why }) : '',
    el('p', { class: 'chef-idea-missing', text: idea.missing.length ? `Missing: ${idea.missing.join(', ')}` : 'Nothing missing' }),
    el('div', { class: 'chef-recipe-actions' }, action))
}

// Three things to cook today, from the pantry and the library.
export function showIdeas(chef: Chef): void {
  const body = el('div', { class: 'chef-result' })
  chef.show({ title: 'What can I cook now?', body })

  async function load(): Promise<void> {
    body.replaceChildren(working('Chef is looking in your kitchen...'))
    try {
      const ideas = await suggestIdeas()
      const more = el('button', { type: 'button', class: 'button button--quiet chef-more', text: 'Other ideas' })
      more.addEventListener('click', () => void load())
      body.replaceChildren(el('ul', { class: 'chef-ideas' }, ...ideas.map((idea) => ideaCard(chef, idea))), more)
    } catch (problem) {
      const retry = el('button', { type: 'button', class: 'button', text: 'Try again' })
      retry.addEventListener('click', () => void load())
      body.replaceChildren(errorMessage(errorText(problem, 'Chef could not suggest anything.')), retry)
    }
  }
  void load()
}
