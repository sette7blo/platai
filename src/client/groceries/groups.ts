// How the list is laid out. Pure: no DOM.
import { groupByCategory, type CategoryGroup } from '../shared/shopping.js'
import type { GroceryLine } from './api.js'

// What a line reads as: generated lines as amount and food, lines typed by
// hand as typed.
export function lineText(line: Pick<GroceryLine, 'display' | 'food' | 'text' | 'manual'>): string {
  if (line.manual || line.food === null) return line.text
  return `${line.display} ${line.food}`.trim()
}

// Lines to buy by shopping category; checked lines go to the end of their
// group. Lines from the pantry have their own section.
export function groupLines(lines: GroceryLine[], checked: (line: GroceryLine) => boolean = (line) => line.checked): Array<CategoryGroup<GroceryLine>> {
  return groupByCategory(lines.filter((line) => !line.pantry)).map((group) => ({
    ...group,
    items: [...group.items.filter((line) => !checked(line)), ...group.items.filter(checked)]
  }))
}

// The recipes a line is for, from the plan entries' recipe names, once each.
export function sourceNames(line: Pick<GroceryLine, 'sources'>, names: Map<number, string>): string[] {
  const result: string[] = []
  for (const source of line.sources) {
    const name = names.get(source.entryId)
    if (name && !result.includes(name)) result.push(name)
  }
  return result
}

// A generated line whose plan entries are all gone from the plan (the meal
// was removed or moved out of the range): the list is out of date.
export function isStale(line: Pick<GroceryLine, 'manual' | 'sources'>, planned: Set<number>): boolean {
  return !line.manual && line.sources.length > 0 && line.sources.every((source) => !planned.has(source.entryId))
}

// Lines the pantry is assumed to cover, unchecked first, in list order.
export function pantryLines(lines: GroceryLine[], checked: (line: GroceryLine) => boolean = (line) => line.checked): GroceryLine[] {
  const from = lines.filter((line) => line.pantry)
  return [...from.filter((line) => !checked(line)), ...from.filter(checked)]
}

// The small line under a food: what the pantry has, then the recipes.
export function detailText(line: Pick<GroceryLine, 'pantryHas'>, recipes: string[]): string {
  return [line.pantryHas ? `Pantry has ${line.pantryHas}` : '', recipes.join(', ')].filter(Boolean).join(' \u00b7 ')
}
