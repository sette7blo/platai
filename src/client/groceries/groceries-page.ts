import type { PageContext } from '../app/pages.js'
import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { pageHeading } from '../shared/page-chrome.js'
import { loadingRegion, pageEmpty, pageError, skeleton } from '../shared/page-states.js'
import { getPlanProfile, listPlan, type PlanProfile } from '../plan/api.js'
import { addDays, formatDay, startOfWeek, todayIn } from '../plan/week.js'
import { addGroceryLine, clearCheckedGroceries, clearGroceries, confirmPantry, exportGroceries, getGroceries, needGroceryLine, updateGroceryLine, type GroceryLine, type GroceryList } from './api.js'
import { createCheckQueue } from './check-queue.js'
import { detailText, groupLines, isStale, lineText, pantryLines, sourceNames } from './groups.js'
import { disclosure } from '../shared/disclosure.js'
import { openGenerateSheet, openLineSheet } from './sheets.js'
import { shareText } from '../shared/share-text.js'

function listSkeleton(): HTMLElement {
  return loadingRegion('Loading the grocery list', 'groceries-groups', ...Array.from({ length: 3 }, () =>
    el('div', { class: 'groceries-group' }, skeleton({ height: 14, width: '30%', radius: 'pill' }), skeleton({ height: 52 }), skeleton({ height: 52 }))))
}

function actionButton(label: string, onClick: () => void): HTMLElement {
  const button = el('button', { type: 'button', class: 'button button--small', text: label })
  button.addEventListener('click', onClick)
  return button
}

const rangeText = (from: string, to: string): string => (from === to ? formatDay(from) : `${formatDay(from)} \u2013 ${formatDay(to)}`)

export function renderGroceriesPage(main: HTMLElement, context: PageContext): () => void {
  let left = false
  let list: GroceryList | null = null
  let profile: PlanProfile | null = null
  let names = new Map<number, string>()
  // Plan entries in the list's range, once loaded: lines for others are stale.
  let planned: Set<number> | null = null
  // The pantry section stays as the user left it across redraws.
  let pantryOpen = false
  const notice = el('div', { class: 'groceries-notice' })
  const status = el('div', { role: 'status', class: 'groceries-status' })
  const body = el('div', { class: 'groceries-groups' }, listSkeleton())
  const eyebrow = el('p', { class: 'eyebrow groceries-range-text' })

  const say = (text: string, tone: 'success' | 'error' = 'success'): void => {
    status.replaceChildren(text ? el('p', { class: `message message--${tone}`, text }) : '')
  }

  const queue = createCheckQueue({
    send: async (id, checked) => { await updateGroceryLine(id, { checked }) },
    retryable: (error) => !(error instanceof ApiError) || error.status === 0 || error.status >= 500,
    onChange: () => { if (!left) draw() },
    onDropped: (_id, error) => {
      if (left) return
      say(error instanceof ApiError ? error.message : 'A check could not be saved.', 'error')
      void load()
    }
  })
  const isChecked = (line: GroceryLine): boolean => queue.wanted(line.id) ?? line.checked

  function defaultRange(): { from: string, to: string } {
    const today = todayIn(profile?.timeZone ?? '')
    return { from: today, to: addDays(startOfWeek(today, profile?.weekStart ?? 'monday'), 6) }
  }

  const generate = (): void => openGenerateSheet(defaultRange(), (generated) => {
    list = generated
    say(generated.lines.length ? 'The list is ready.' : '')
    draw()
    void loadNames()
  })

  function lineRow(line: GroceryLine): HTMLElement {
    const checked = isChecked(line)
    const box = el('input', { type: 'checkbox', class: 'groceries-box', checked })
    box.addEventListener('change', () => {
      // Kept locally too, so the row stays as tapped once the save is done.
      line.checked = box.checked
      queue.set(line.id, box.checked)
    })
    const stale = planned !== null && isStale(line, planned)
    const detail = detailText(line, stale ? ['No longer planned'] : sourceNames(line, names))
    const state = queue.state(line.id)
    return el('li', { class: `groceries-line${checked ? ' groceries-line--checked' : ''}` },
      el('label', { class: 'groceries-check' }, box,
        el('span', { class: 'groceries-text' },
          el('span', { class: 'groceries-name', text: lineText(line) }),
          detail ? el('span', { class: `groceries-sources${stale ? ' groceries-sources--stale' : ''}`, text: detail }) : null),
        state === 'unsaved' ? el('span', { class: 'pill pill--warning groceries-unsaved', text: 'Not saved' }) : null),
      line.pantry ? needButton(line) : editButton(line))
  }

  function editButton(line: GroceryLine): HTMLElement {
    const menu = el('button', { type: 'button', class: 'icon-button groceries-menu', 'aria-label': `Edit ${lineText(line)}` }, icon(ICONS.edit, 18))
    menu.addEventListener('click', () => openLineSheet(line, (message) => {
      say(message)
      void load()
    }))
    return menu
  }

  // "Need it": not in the pantry after all, so it goes on the list to buy.
  function needButton(line: GroceryLine): HTMLElement {
    const button = el('button', { type: 'button', class: 'button button--small groceries-need', text: 'Need it', 'aria-label': `Need ${lineText(line)}` })
    button.addEventListener('click', async () => {
      button.disabled = true
      try {
        list = await needGroceryLine(line.id)
        say(`${line.food ?? line.text} is on the list and out of the pantry.`)
        draw()
      } catch (problem) {
        say(problem instanceof ApiError ? problem.message : 'It could not be moved to the list.', 'error')
        button.disabled = false
      }
    })
    return button
  }

  // What the pantry should have, for a quick look before shopping: tick what
  // is there, "Need it" for what is not.
  function pantrySection(lines: GroceryLine[]): HTMLElement {
    const open = lines.filter((line) => !isChecked(line)).length
    const section = disclosure('pantry', 'From the pantry', open ? `${open} to check` : 'All checked', { open: pantryOpen })
    section.element.classList.add('groceries-pantry')
    section.element.addEventListener('toggle', () => { pantryOpen = (section.element as HTMLDetailsElement).open })
    const allGood = actionButton('All good', async () => {
      try {
        const { confirmed } = await confirmPantry()
        say(confirmed ? 'The pantry has everything.' : '')
        await load()
      } catch (problem) {
        say(problem instanceof ApiError ? problem.message : 'The pantry lines could not be checked.', 'error')
      }
    })
    section.body.replaceChildren(
      el('p', { class: 'groceries-pantry-hint', text: 'The pantry should have these. Tick what is there; Need it puts the rest on the list.' }),
      el('ul', { class: 'groceries-lines' }, ...lines.map(lineRow)),
      open ? el('div', { class: 'groceries-pantry-actions' }, allGood) : '')
    return section.element
  }

  function draw(): void {
    if (!list) return
    const range = list.range
    eyebrow.textContent = range ? rangeText(range.from, range.to) : ''
    // Shown only when there is something to clear or share.
    clear.hidden = !list.lines.some(isChecked)
    const toBuy = list.lines.filter((line) => !line.pantry)
    share.hidden = !toBuy.length
    clearAll.hidden = !list.lines.length
    const current = planned
    const stale = current !== null && list.lines.some((line) => isStale(line, current))
    notice.replaceChildren(stale ? el('div', { class: 'message message--warning groceries-stale' },
      el('p', { text: 'The plan changed since this list was made: some lines are for meals no longer planned.' }),
      actionButton('Make the list again', generate)) : '')
    if (!list.lines.length) {
      body.replaceChildren(range
        ? pageEmpty({
          title: 'Nothing to buy',
          description: 'Nothing planned in these days needs buying: plan some meals, or the pantry already covers them.',
          action: { label: 'Go to the plan', href: '/plan' },
          compact: true
        })
        : pageEmpty({
          eyebrow: 'Groceries',
          title: 'No grocery list yet',
          description: 'Make one from the meals you planned this week. What the pantry should have is set apart for a quick check.',
          action: { label: 'Make the list', onClick: generate },
          compact: true
        }))
      return
    }
    const fromPantry = pantryLines(list.lines, isChecked)
    body.replaceChildren(
      fromPantry.length ? pantrySection(fromPantry) : '',
      toBuy.length ? '' : el('p', { class: 'groceries-nothing', text: 'Nothing to buy: the pantry should cover it all.' }),
      ...groupLines(list.lines, isChecked).map((group) => el('section', { class: 'groceries-group', 'aria-label': group.label },
        el('h2', { class: 'groceries-group-title', text: group.label }),
        el('ul', { class: 'groceries-lines' }, ...group.items.map(lineRow)))))
  }

  // Recipe names for each line's sources, from the plan of the list's range.
  async function loadNames(): Promise<void> {
    const range = list?.range
    planned = null
    if (!range) return
    try {
      const { entries } = await listPlan(range.from, range.to)
      if (left) return
      names = new Map(entries.filter((entry) => entry.recipe).map((entry) => [entry.id, entry.recipe?.name ?? '']))
      planned = new Set(names.keys())
      draw()
    } catch {
      // The list reads fine without the recipe names.
    }
  }

  async function load(): Promise<void> {
    try {
      const loaded = await getGroceries()
      if (left) return
      list = loaded
      draw()
      void loadNames()
    } catch (problem) {
      if (!left) body.replaceChildren(pageError(problem instanceof ApiError ? problem.message : 'The grocery list could not be loaded.', () => void load()))
    }
  }

  const makeList = el('button', { type: 'button', class: 'button button--small button--accent' }, icon(ICONS.sparkle, 16), 'Make list')
  makeList.addEventListener('click', generate)
  const share = el('button', { type: 'button', class: 'button button--small', hidden: true }, icon(ICONS.upload, 16), 'Share')
  share.addEventListener('click', async () => {
    try {
      const result = await shareText('Grocery list', await exportGroceries())
      if (result === 'copied') say('Copied the list.')
    } catch (problem) {
      say(problem instanceof Error ? problem.message : 'The list could not be shared.', 'error')
    }
  })
  const clearAll = el('button', { type: 'button', class: 'button button--small button--quiet recipe-delete', hidden: true }, icon(ICONS.trash, 16), 'Clear list')
  clearAll.addEventListener('click', async () => {
    if (!list?.lines.length || !window.confirm('Empty the grocery list, lines you added included?')) return
    try {
      await clearGroceries()
      say('The list is empty.')
      await load()
    } catch (problem) {
      say(problem instanceof ApiError ? problem.message : 'The list could not be cleared.', 'error')
    }
  })
  const clear = el('button', { type: 'button', class: 'button button--small button--quiet recipe-delete', hidden: true }, icon(ICONS.trash, 16), 'Clear checked')
  clear.addEventListener('click', async () => {
    const count = list?.lines.filter(isChecked).length ?? 0
    if (!count || !window.confirm(`Remove ${count} checked line${count === 1 ? '' : 's'} from the list?`)) return
    try {
      const { removed } = await clearCheckedGroceries()
      say(`Removed ${removed} line${removed === 1 ? '' : 's'}.`)
      await load()
    } catch (problem) {
      say(problem instanceof ApiError ? problem.message : 'Checked lines could not be cleared.', 'error')
    }
  })

  const addInput = el('input', { class: 'input', type: 'text', id: 'groceries-add', placeholder: 'Add: 2 lemons, kitchen roll', autocomplete: 'off', enterkeyhint: 'done', maxlength: 300 })
  const addButton = el('button', { type: 'submit', class: 'button', 'aria-label': 'Add to the list' }, icon(ICONS.plus, 18))
  const addForm = el('form', { class: 'groceries-add' },
    el('label', { class: 'visually-hidden', for: 'groceries-add', text: 'Add to the list' }), addInput, addButton)
  addForm.addEventListener('submit', async (event) => {
    event.preventDefault()
    const text = addInput.value.trim()
    if (!text) return
    addButton.disabled = true
    try {
      await addGroceryLine(text)
      addInput.value = ''
      say('')
      await load()
    } catch (problem) {
      say(problem instanceof ApiError ? problem.message : 'It could not be added.', 'error')
    } finally {
      addButton.disabled = false
      addInput.focus()
    }
  })

  const heading = pageHeading(context, { title: 'Groceries' })
  heading.querySelector('.page-title')?.prepend(eyebrow)
  main.replaceChildren(heading,
    el('div', { class: 'groceries-toolbar' }, makeList, share, clear),
    addForm, status, notice, body, el('div', { class: 'groceries-footer' }, clearAll))

  const retry = (): void => queue.flush()
  const onVisible = (): void => { if (!document.hidden) queue.flush() }
  window.addEventListener('online', retry)
  document.addEventListener('visibilitychange', onVisible)
  getPlanProfile().then((loaded) => { profile = loaded }, () => undefined)
  void load()
  return () => {
    left = true
    queue.dispose()
    window.removeEventListener('online', retry)
    document.removeEventListener('visibilitychange', onVisible)
  }
}
