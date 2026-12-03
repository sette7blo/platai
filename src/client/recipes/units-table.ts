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

// `original` shows amounts in the units they were written in.
export type UnitSystem = 'original' | 'metric' | 'us'

export const UNITS = new Map((table.units as unknown as UnitDefinition[]).map((unit) => [unit.key, unit]))
export const DISPLAY_UNITS = table.displayUnits as Partial<Record<UnitSystem, Record<string, string[]>>>
