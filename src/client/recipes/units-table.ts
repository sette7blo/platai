import table from '../../shared/units.json' with { type: 'json' }

// The unit table shared with the server (src/shared/units.json).
export interface UnitDefinition {
  key: string
  dimension: 'mass' | 'volume' | 'count' | 'none'
  system: 'metric' | 'us' | 'both'
  factor?: number
  min?: number
  label: string[]
}

export type UnitSystem = 'metric' | 'us'

export const UNITS = new Map((table.units as unknown as UnitDefinition[]).map((unit) => [unit.key, unit]))
export const DISPLAY_UNITS = table.displayUnits as Record<UnitSystem, Record<string, string[]>>
