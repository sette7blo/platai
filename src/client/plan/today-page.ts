import type { PageContext } from '../app/pages.js'
import { openChef } from '../chef/chef-sheet.js'
import { showIdeas } from '../chef/ideas-view.js'
import { listRecipes, type RecipeSummary } from '../recipes/api.js'
import { formatMinutes } from '../recipes/library-filters.js'
import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { pageHeading, sectionTitle } from '../shared/page-chrome.js'
import { loadingRegion, pageEmpty, pageError, skeleton } from '../shared/page-states.js'
import { getPlanProfile, getToday, type MealSlot, type PlanEntry } from './api.js'
import { todayEntryCard } from './entry-view.js'
import { cookAgain } from './today-picks.js'
import { filledSlots, formatDay } from './week.js'

function dayEntries(entries: PlanEntry[], date: string, slots: MealSlot[], context: PageContext, changed: (message?: string) => void): HTMLElement {
  return el('div', { class: 'today-slots' }, ...filledSlots(entries, date, slots).map((group) =>
    el('section', { class: 'plan-slot' },
      el('div', { class: 'plan-slot-head' }, el('h3', { text: group.label })),
      el('ul', { class: 'plan-entries' }, ...group.entries.map((entry) => todayEntryCard(entry, { navigate: (path) => context.navigate(path), changed }))))))
}

// A few recipes worth cooking again, for a day with nothing planned.
function cookAgainList(recipes: RecipeSummary[]): HTMLElement | string {
  if (!recipes.length) return ''
  return el('section', { class: 'stack' },
    sectionTitle(recipes.some((recipe) => recipe.lastCooked) ? 'Cook again' : 'From your recipes'),
    el('ul', { class: 'today-picks' }, ...recipes.map((recipe) => el('li', {},
      el('a', { class: 'today-pick', href: `/recipes/${recipe.slug}` },
        recipe.image
          ? el('img', { class: 'plan-thumb', src: recipe.image, alt: '', loading: 'lazy' })
          : el('span', { class: 'plan-thumb plan-thumb--empty', 'aria-hidden': 'true' }, icon(ICONS.plate, 18)),
        el('span', { class: 'plan-entry-text' },
          el('span', { class: 'plan-entry-name', text: recipe.name }),
          el('span', { class: 'plan-entry-meta', text: [recipe.favourite ? 'Favourite' : null, recipe.totalMinutes !== null ? formatMinutes(recipe.totalMinutes) : null,
            recipe.lastCooked ? `last cooked ${formatDay(recipe.lastCooked.slice(0, 10))}` : null].filter(Boolean).join(' · ') })),
        icon(ICONS.chevronRight, 16))))))
}

export function renderTodayPage(main: HTMLElement, context: PageContext): () => void {
  let left = false
  const status = el('div', { role: 'status' })
  const body = el('div', { class: 'today' }, loadingRegion('Loading today', 'plan-week', skeleton({ height: 80 }), skeleton({ height: 80 })))

  const changed = (message?: string): void => {
    status.replaceChildren(message ? el('p', { class: 'message message--success', text: message }) : '')
    void load()
  }

  function inbox(): HTMLElement | string {
    const count = context.badgeCount('/recipes')
    if (!count) return ''
    return el('a', { class: 'today-inbox', href: '/recipes/inbox' }, icon(ICONS.inbox, 18),
      `${count} recipe${count === 1 ? '' : 's'} waiting in the inbox`, icon(ICONS.chevronRight, 16))
  }

  async function load(): Promise<void> {
    try {
      const [today, profile] = await Promise.all([getToday(), getPlanProfile()])
      if (left) return
      context.setTitle('Today')
      heading.querySelector('.eyebrow')?.replaceChildren(formatDay(today.date, 'long'))
      const parts: Array<HTMLElement | string> = [inbox()]
      if (today.entries.length) {
        parts.push(dayEntries(today.entries, today.date, profile.mealSlots, context, changed))
      } else {
        // Nothing today: offer a next step rather than an empty page.
        const ideas = context.capabilities.ai ? { label: 'What can I cook now?', onClick: () => openChef(context.capabilities, showIdeas) } : undefined
        const plan = { label: today.next ? 'Open the plan' : 'Plan the week', href: '/plan', primary: !ideas }
        parts.push(pageEmpty({
          compact: Boolean(today.next),
          title: 'Nothing planned today',
          description: today.next ? undefined : 'Ask Chef what the pantry can make, cook an old favourite, or plan a few meals.',
          action: ideas ?? plan,
          secondary: ideas ? plan : undefined
        }))
        const picks = await listRecipes(new URLSearchParams({ limit: '200' })).then(({ recipes }) => cookAgain(recipes, today.date)).catch(() => [])
        if (left) return
        parts.push(cookAgainList(picks))
        if (today.next) {
          parts.push(el('section', { class: 'stack' },
            sectionTitle(`Next: ${formatDay(today.next.date, 'long')}`),
            dayEntries(today.next.entries, today.next.date, profile.mealSlots, context, changed)))
        }
      }
      body.replaceChildren(...parts)
    } catch (problem) {
      if (!left) body.replaceChildren(pageError(problem instanceof ApiError ? problem.message : 'Today could not be loaded.', () => void load()))
    }
  }

  const heading = pageHeading(context, { title: 'Today', eyebrow: ' ', actions: [] })
  main.append(heading, status, body)
  void load()
  return () => { left = true }
}
