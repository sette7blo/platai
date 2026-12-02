export interface PrimaryRoute {
  path: string
  label: string
}

// The primary destinations, in navigation order. Each feature owns the
// routes below its path (for example /recipes/:slug belongs to Recipes).
export const PRIMARY_ROUTES: PrimaryRoute[] = [
  { path: '/today', label: 'Today' },
  { path: '/recipes', label: 'Recipes' },
  { path: '/plan', label: 'Plan' },
  { path: '/groceries', label: 'Groceries' },
  { path: '/pantry', label: 'Pantry' },
  { path: '/settings', label: 'Settings' }
]

// Maps any path to the primary destination that owns it.
export function primaryRouteFor(path: string): PrimaryRoute {
  const clean = path.replace(/\/+$/, '') || '/'
  if (clean === '/') return PRIMARY_ROUTES[0]
  return PRIMARY_ROUTES.find((route) => clean === route.path || clean.startsWith(`${route.path}/`)) ?? PRIMARY_ROUTES[0]
}
