// Calories per serving (ADR 008): an estimate reads "about".
export function formatCalories(calories: number, estimated: boolean, short = false): string {
  if (short) return `${estimated ? '~' : ''}${calories} kcal`
  return `${estimated ? 'About ' : ''}${calories} kcal per serving`
}
