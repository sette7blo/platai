import type { PageContext } from '../app/pages.js'
import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { iconButton, pageHeading } from '../shared/page-chrome.js'
import { openWeekMenu } from './week-menu.js'
import { loadingRegion, pageError, skeleton } from '../shared/page-states.js'
import { clearRange, getPlanProfile, listPlan, type PlanEntry, type PlanProfile } from './api.js'
import { openAddEntrySheet } from './entry-sheet.js'
import { planEntryCard, type EntryContext } from './entry-view.js'
import { openSuggestMeals } from './suggest-sheet.js'
import { openChef } from '../chef/chef-sheet.js'
import { openPlan } from '../chef/plan-view.js'
import { openApplyTemplate, openSaveTemplate } from './templates-sheet.js'
import { addDays, formatDay, formatWeek, groupDay, readWeek, relativeWeek, todayIn, weekDays } from './week.js'

function weekSkeleton(): HTMLElement {
  return loadingRegion('Loading the week', 'plan-week', ...Array.from({ length: 4 }, () =>
    el('div', { class: 'plan-day' }, skeleton({ height: 16, width: '35%', radius: 'pill' }), skeleton({ height: 64 }))))
}

export function renderWeekPage(main: HTMLElement, context: PageContext): () => void {
  let left = false
  const status = el('div', { role: 'status', class: 'plan-status' })
  const grid = el('div', { class: 'plan-week' })
  let profile: PlanProfile
  let week = ''
  let today = ''

  const say = (message?: string, details: string[] = []): void => {
    status.replaceChildren(message ? el('div', { class: 'message message--success' },
      el('p', { text: message }),
      details.length ? el('ul', { class: 'plan-skipped' }, ...details.map((line) => el('li', { text: line }))) : '') : '')
  }

  const goToWeek = (from: string): void => context.navigate(from === readWeek(null, today, profile.weekStart) ? '/plan' : `/plan?week=${from}`)

  function drawWeek(entries: PlanEntry[]): void {
    const entryContext: EntryContext = {
      slots: profile.mealSlots,
      week,
      navigate: (path) => context.navigate(path),
      changed: (message) => { say(message); void load() }
    }
    grid.replaceChildren(...weekDays(week).map((date) => {
      const groups = groupDay(entries, date, profile.mealSlots)
      const openAdd = (slot: string): void => openAddEntrySheet({
        date, slot, slots: profile.mealSlots, defaultServings: profile.defaultServings,
        onSaved: () => { say('Added.'); void load() }
      })
      const todayPill = date === today ? el('span', { class: 'pill pill--accent', text: 'Today' }) : ''
      const dayClass = `plan-day${date === today ? ' plan-day--today' : ''}`
      // A day with nothing planned is one slim row, so a planned meal stands
      // out and an empty week fits on a phone screen.
      if (groups.every((group) => !group.entries.length)) {
        return el('article', { class: `${dayClass} plan-day--empty`, 'aria-label': formatDay(date, 'long') },
          el('h2', { class: 'plan-day-title' }, formatDay(date, 'long'), todayPill),
          el('div', { class: 'plan-day-adds' }, ...groups.map((group) => {
            const add = el('button', { type: 'button', class: 'plan-add-chip', 'aria-label': `Add to ${group.label}, ${formatDay(date)}` }, icon(ICONS.plus, 14), group.label)
            add.addEventListener('click', () => openAdd(group.key))
            return add
          })))
      }
      const slots = groups.map((group) => {
        const add = el('button', { type: 'button', class: 'plan-add', 'aria-label': `Add to ${group.label}, ${formatDay(date)}` }, icon(ICONS.plus, 16))
        add.addEventListener('click', () => openAdd(group.key))
        return el('section', { class: 'plan-slot' },
          el('div', { class: 'plan-slot-head' }, el('h3', { text: group.label }), add),
          group.entries.length ? el('ul', { class: 'plan-entries' }, ...group.entries.map((entry) => planEntryCard(entry, entryContext))) : '')
      })
      return el('article', { class: dayClass, 'aria-label': formatDay(date, 'long') },
        el('h2', { class: 'plan-day-title' }, formatDay(date, 'long'), todayPill),
        ...slots)
    }))
  }

  async function load(): Promise<void> {
    try {
      const { entries } = await listPlan(week, addDays(week, 6))
      if (!left) drawWeek(entries)
    } catch (problem) {
      if (!left) grid.replaceChildren(pageError(problem instanceof ApiError ? problem.message : 'The plan could not be loaded.', () => void load()))
    }
  }

  function draw(): void {
    const current = readWeek(null, today, profile.weekStart)
    const previous = iconButton('back', 'Previous week')
    const next = iconButton('chevronRight', 'Next week')
    previous.addEventListener('click', () => goToWeek(addDays(week, -7)))
    next.addEventListener('click', () => goToWeek(addDays(week, 7)))
    // The dates between the arrows; away from this week, a tap goes back.
    const away = week !== current
    const range = el('button', { type: 'button', class: 'plan-range', disabled: !away, title: away ? 'Go to this week' : null },
      el('span', { class: 'plan-range-dates', text: formatWeek(week) }),
      el('span', { class: 'plan-range-when', text: away ? `${relativeWeek(week, current)} · back to this week` : 'This week' }))
    range.addEventListener('click', () => goToWeek(current))

    const suggest = el('button', { type: 'button', class: 'button button--accent' }, icon(ICONS.sparkle, 18), 'Suggest meals')
    suggest.addEventListener('click', () => openSuggestMeals(week, profile.mealSlots, (message) => {
      say(message)
      void load()
    }))
    // Chef plans with AI; Suggest meals is the quick rules-only fill.
    const chef = context.capabilities.ai ? el('button', { type: 'button', class: 'button' }, icon(ICONS.chef, 18), 'Plan with Chef') : null
    chef?.addEventListener('click', () => openChef(context.capabilities, openPlan))

    const clearWeek = async (): Promise<void> => {
      if (!window.confirm(`Remove every meal planned for ${formatWeek(week)}?`)) return
      try {
        const { removed } = await clearRange(week, addDays(week, 6))
        say(`Removed ${removed} meal${removed === 1 ? '' : 's'}.`)
        void load()
      } catch (problem) {
        say(problem instanceof ApiError ? problem.message : 'The week could not be cleared.')
      }
    }
    const more = iconButton('more', 'More for this week')
    more.addEventListener('click', () => openWeekMenu(formatWeek(week), {
      save: () => openSaveTemplate(week, (message) => say(message)),
      apply: () => openApplyTemplate(week, (message, skipped) => {
        say(message, skipped.length ? ['Skipped:', ...skipped] : [])
        void load()
      }),
      clear: () => void clearWeek()
    }))

    main.replaceChildren(
      pageHeading(context, { title: 'Plan', actions: [more] }),
      el('div', { class: 'plan-toolbar' },
        el('div', { class: 'plan-weekbar' }, previous, range, next),
        el('div', { class: `plan-fill${chef ? '' : ' plan-fill--one'}` }, suggest, chef ?? '')),
    status,
      grid)
    grid.replaceChildren(weekSkeleton())
    void load()
  }

  main.append(pageHeading(context, { title: 'Plan' }), weekSkeleton())
  getPlanProfile().then((loaded) => {
    if (left) return
    profile = loaded
    today = todayIn(profile.timeZone)
    week = readWeek(context.query.get('week'), today, profile.weekStart)
    draw()
  }, (problem) => {
    if (!left) main.replaceChildren(pageHeading(context, { title: 'Plan' }), pageError(problem instanceof ApiError ? problem.message : 'The plan could not be loaded.', () => context.navigate(context.path, { replace: true })))
  })
  return () => { left = true }
}
