// Ingredients and steps carry an optional group ("For the sauce"); a group
// is a run of consecutive items with the same name.

// Consecutive items with the same group are shown under one heading.
export function groupItems<T extends { group: string | null }>(items: T[]): Array<{ group: string | null, items: T[] }> {
  const groups: Array<{ group: string | null, items: T[] }> = []
  for (const item of items) {
    const last = groups.at(-1)
    if (last && last.group === item.group) last.items.push(item)
    else groups.push({ group: item.group, items: [item] })
  }
  return groups
}

// Moving an item past the edge of its group moves it into the next group
// instead of swapping, so groups stay together.
export function moveInGroups<T extends { group: string | null }>(items: T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return items
  const next = [...items]
  if (items[target].group !== items[index].group) {
    next[index] = { ...items[index], group: items[target].group }
    return next
  }
  next[index] = items[target]
  next[target] = items[index]
  return next
}

// Renames the run of items with one group, starting at `start`.
export function renameGroup<T extends { group: string | null }>(items: T[], start: number, group: string | null): T[] {
  const old = items[start]?.group
  const next = [...items]
  for (let i = start; i < items.length && items[i].group === old; i++) next[i] = { ...items[i], group }
  return next
}
