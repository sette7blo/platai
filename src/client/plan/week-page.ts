import type { PageContext } from '../app/pages.js'
import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { iconButton, pageHeading } from '../shared/page-chrome.js'
import { loadingRegion, pageError, skeleton } from '../shared/page-states.js'
import { clearRange, getPlanProfile, listPlan, type PlanEntry, type PlanProfile } from './api.js'
import { openAddEntrySheet } from './entry-sheet.js'
import { planEntryCard, type EntryContext } from './entry-view.js'
import { openSuggestMeals } from './suggest-sheet.js'
import { openChef } from '../chef/chef-sheet.js'
import { showPlanForm } from '../chef/plan-view.js'
import { openApplyTemplate, openSaveTemplate } from './templates-sheet.js'
import { addDays, formatDay, formatWeek, groupDay, readWeek, todayIn, weekDays } from './week.js'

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
      const slots = groupDay(entries, date, profile.mealSlots).map((group) => {
        const add = el('button', { type: 'button', class: 'plan-add', 'aria-label': `Add to ${group.label}, ${formatDay(date)}` }, icon(ICONS.plus, 16))
        add.addEventListener('click', () => openAddEntrySheet({
          date, slot: group.key, slots: profile.mealSlots, defaultServings: profile.defaultServings,
          onSaved: () => { say('Added.'); void load() }
        }))
        return el('section', { class: 'plan-slot' },
          el('div', { class: 'plan-slot-head' }, el('h3', { text: group.label }), add),
          group.entries.length ? el('ul', { class: 'plan-entries' }, ...group.entries.map((entry) => planEntryCard(entry, entryContext))) : '')
      })
      return el('article', { class: `plan-day${date === today ? ' plan-day--today' : ''}`, 'aria-label': formatDay(date, 'long') },
        el('h2', { class: 'plan-day-title' }, formatDay(date, 'long'), date === today ? el('span', { class: 'pill pill--accent', text: 'Today' }) : ''),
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
    const previous = iconButton('back', 'Previous week')
    const next = iconButton('chevronRight', 'Next week')
    previous.addEventListener('click', () => goToWeek(addDays(week, -7)))
    next.addEventListener('click', () => goToWeek(addDays(week, 7)))
    const current = readWeek(null, today, profile.weekStart)
    const thisWeek = el('button', { type: 'button', class: 'button button--small', text: 'This week', disabled: week === current })
    thisWeek.addEventListener('click', () => goToWeek(current))

    const suggest = el('button', { type: 'button', class: 'button button--small button--accent' }, icon(ICONS.sparkle, 16), 'Suggest meals')
    suggest.addEventListener('click', () => openSuggestMeals(week, profile.mealSlots, (message) => {
      say(message)
      void load()
    }))
    // Chef plans with AI; Suggest meals is the quick rules-only fill.
    const chef = context.capabilities.ai ? el('button', { type: 'button', class: 'button button--small' }, icon(ICONS.chef, 16), 'Plan with Chef') : null
    chef?.addEventListener('click', () => openChef(context.capabilities, showPlanForm))
    const save = el('button', { type: 'button', class: 'button button--small button--quiet' }, icon(ICONS.download, 16), 'Save as template')
    save.addEventListener('click', () => openSaveTemplate(week, (message) => say(message)))
    const apply = el('button', { type: 'button', class: 'button button--small button--quiet' }, icon(ICONS.copy, 16), 'Apply template')
    apply.addEventListener('click', () => openApplyTemplate(week, (message, skipped) => {
      say(message, skipped.length ? ['Skipped:', ...skipped] : [])
      void load()
    }))
    const clear = el('button', { type: 'button', class: 'button button--small button--quiet recipe-delete' }, icon(ICONS.trash, 16), 'Clear week')
    clear.addEventListener('click', async () => {
      if (!window.confirm(`Remove every meal planned for ${formatWeek(week)}?`)) return
      try {
        const { removed } = await clearRange(week, addDays(week, 6))
        say(`Removed ${removed} meal${removed === 1 ? '' : 's'}.`)
        void load()
      } catch (problem) {
        say(problem instanceof ApiError ? problem.message : 'The week could not be cleared.')
      }
    })

    main.replaceChildren(
      pageHeading(context, { title: 'Plan', eyebrow: formatWeek(week) }),
      el('div', { class: 'plan-toolbar' }, el('div', { class: 'row' }, previous, thisWeek, next), el('div', { class: 'row' }, suggest, chef ?? '', save, apply, clear)),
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
