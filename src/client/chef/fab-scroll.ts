// Whether the floating Chef button should be tucked away, from the last two
// scroll positions. Small moves are ignored so a resting finger does not make
// it flicker; near the top of the page it always shows.
export const TOP_ZONE = 120
export const JITTER = 8

export function nextTucked(tucked: boolean, lastY: number, y: number): boolean {
  if (y <= TOP_ZONE) return false
  const moved = y - lastY
  if (moved > JITTER) return true
  if (moved < -JITTER) return false
  return tucked
}
