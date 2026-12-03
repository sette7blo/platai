// Light or dark, per device. "system" follows the device setting and keeps
// following it while the app is open. index.html applies the stored choice
// before the first paint with the same key and rules.
export type ThemePreference = 'system' | 'light' | 'dark'
export type Theme = 'light' | 'dark'

const KEY = 'platai.theme'
const BAR_COLORS: Record<Theme, string> = { light: '#f5f2ec', dark: '#121110' }

export function parsePreference(value: string | null): ThemePreference {
  return value === 'light' || value === 'dark' ? value : 'system'
}

export function resolveTheme(preference: ThemePreference, systemDark: boolean): Theme {
  if (preference !== 'system') return preference
  return systemDark ? 'dark' : 'light'
}

function stored(): ThemePreference {
  try {
    return parsePreference(localStorage.getItem(KEY))
  } catch {
    return 'system'
  }
}

const media = (): MediaQueryList => window.matchMedia('(prefers-color-scheme: dark)')

function apply(): void {
  const theme = resolveTheme(stored(), media().matches)
  document.documentElement.dataset.theme = theme
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = BAR_COLORS[theme]
}

export function themePreference(): ThemePreference {
  return stored()
}

export function setThemePreference(preference: ThemePreference): void {
  try {
    if (preference === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, preference)
  } catch {
    // Storage blocked: the choice lasts until the page reloads.
  }
  apply()
}

export function startTheme(): void {
  apply()
  media().addEventListener('change', apply)
}
