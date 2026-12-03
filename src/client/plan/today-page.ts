import type { PageContext } from '../app/pages.js'
import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { pageHeading, sectionTitle } from '../shared/page-chrome.js'
import { loadingRegion, pageEmpty, pageError, skeleton } from '../shared/page-states.js'
import { getPlanProfile, getToday, type MealSlot, type PlanEntry } from './api.js'
import { todayEntryCard } from './entry-view.js'
import { filledSlots, formatDay } from './week.js'

function dayEntries(entries: PlanEntry[], date: string, slots: MealSlot[], context: PageContext, changed: (message?: string) => void): HTMLElement {
  return el('div', { class: 'today-slots' }, ...filledSlots(entries, date, slots).map((group) =>
    el('section', { class: 'plan-slot' },
      el('div', { class: 'plan-slot-head' }, el('h3', { text: group.label })),
      el('ul', { class: 'plan-entries' }, ...group.entries.map((entry) => todayEntryCard(entry, { navigate: (path) => context.navigate(path), changed }))))))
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
      } else if (today.next) {
        parts.push(
          pageEmpty({ compact: true, title: 'Nothing planned today.' }),
          el('section', { class: 'stack' },
            sectionTitle(`Next: ${formatDay(today.next.date, 'long')}`),
            dayEntries(today.next.entries, today.next.date, profile.mealSlots, context, changed)))
      } else {
        parts.push(pageEmpty({ title: 'Nothing planned yet', description: 'Plan a few meals for the week and they show up here.', action: { label: 'Open the plan', href: '/plan' } }))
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
