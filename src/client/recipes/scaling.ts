// Scaling is display only: the stored recipe never changes.

export interface ScalableLine {
  quantity: number | null
  quantityMax: number | null
}

export function scaleFactor(baseServings: number, servings: number): number {
  if (!(baseServings > 0) || !(servings > 0)) return 1
  return servings / baseServings
}

export function scaleLine<T extends ScalableLine>(line: T, factor: number): T {
  if (factor === 1) return line
  return {
    ...line,
    quantity: line.quantity === null ? null : line.quantity * factor,
    quantityMax: line.quantityMax === null ? null : line.quantityMax * factor
  }
}

// The servings stepper: whole steps, halves below 2, never below 1/2.
export function stepServings(servings: number, direction: 1 | -1): number {
  const step = servings < 2 || (servings === 2 && direction === -1) ? 0.5 : 1
  const next = direction === 1 ? Math.floor(servings / step) * step + step : Math.ceil(servings / step) * step - step
  return Math.min(1000, Math.max(0.5, Number(next.toFixed(2))))
}
