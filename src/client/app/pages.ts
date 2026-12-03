import type { Capabilities } from './capabilities.js'

// What the shell gives a page while it is shown.
export interface PageContext {
  path: string
  params: Record<string, string>
  query: URLSearchParams
  capabilities: Capabilities
  // Moves to another page inside the app.
  navigate: (path: string, options?: { replace?: boolean }) => void
  setTitle: (title: string) => void
  // The way back for a page reached through another one; the phone top bar
  // shows it instead of the logo.
  setBack: (back: { href: string, label: string } | null) => void
  // Asked before leaving the page: return a message to ask the user to
  // confirm (unsaved changes), or null to leave freely.
  setLeaveGuard: (guard: (() => string | null) | null) => void
  // Recounts navigation badges (after an import, an approval, ...).
  refreshBadges: () => void
  // The latest count of each badge, for pages that show it too.
  badgeCount: (path: string) => number
}

// A page a feature mounts. `pattern` uses :name for path segments
// ("/recipes/:slug"). `render` may return a cleanup function.
export interface PageRoute {
  pattern: string
  render: (main: HTMLElement, context: PageContext) => void | (() => void)
}

// A count shown on a primary destination ("/recipes" shows pending inbox items).
export interface Badge {
  path: string
  count: () => Promise<number>
}

export interface PageMatch {
  route: PageRoute
  params: Record<string, string>
}

// Literal segments beat parameters, so /recipes/new wins over /recipes/:slug.
function score(pattern: string): number[] {
  return pattern.split('/').filter(Boolean).map((part) => (part.startsWith(':') ? 1 : 2))
}

function compare(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (b[i] ?? 0) - (a[i] ?? 0)
    if (difference) return difference
  }
  return 0
}

export function matchPage(routes: PageRoute[], path: string): PageMatch | null {
  const parts = path.replace(/\/+$/, '').split('/').filter(Boolean)
  const ordered = [...routes].sort((a, b) => compare(score(a.pattern), score(b.pattern)))
  for (const route of ordered) {
    const pattern = route.pattern.split('/').filter(Boolean)
    if (pattern.length !== parts.length) continue
    const params: Record<string, string> = {}
    let matched = true
    for (let i = 0; i < pattern.length; i++) {
      if (pattern[i].startsWith(':')) {
        try {
          params[pattern[i].slice(1)] = decodeURIComponent(parts[i])
        } catch {
          matched = false
          break
        }
      } else if (pattern[i] !== parts[i]) {
        matched = false
        break
      }
    }
    if (matched) return { route, params }
  }
  return null
}
