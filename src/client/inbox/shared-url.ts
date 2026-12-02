// Apps share a page as a URL, as text with a URL in it ("Look at this
// https://..."), or both; the first web address wins.
export function findUrl(...values: Array<string | null | undefined>): string {
  for (const value of values) {
    const match = /https?:\/\/[^\s<>"']+/i.exec(value ?? '')
    if (match) return match[0].replace(/[),.;!?]+$/, '')
  }
  return ''
}
