// The recipe as plan entries and template entries show it.
export function toPlanRecipe(ref) {
  if (!ref) return null
  return {
    slug: ref.slug,
    name: ref.name,
    image: ref.image,
    totalMinutes: ref.totalMinutes,
    servings: ref.servings,
    archived: ref.archived
  }
}
