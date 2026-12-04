// Slugs are made once from the name and never change on rename.

const MAX_LENGTH = 80
// Paths that are not recipes: /api/recipes/export, and the web app's
// /recipes/new, /recipes/add and /recipes/inbox.
const RESERVED = new Set(['export', 'new', 'add', 'inbox'])

export function slugify(name) {
  const slug = String(name ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_LENGTH)
    .replace(/-+$/, '')
  return slug || 'recipe'
}

// "pancakes", then "pancakes-2", "pancakes-3", ...
export function uniqueSlug(name, isTaken) {
  const base = slugify(name)
  if (!RESERVED.has(base) && !isTaken(base)) return base
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`
    if (!isTaken(candidate)) return candidate
  }
}
