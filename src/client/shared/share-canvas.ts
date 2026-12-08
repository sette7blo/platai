// Drawing kit for the images people share from Platai. Every image is the same
// 1080x1350 sheet: kitchen-paper ground, white cards, cast-iron text, condensed
// titles. Colours come from the light design tokens, so the images match the
// app and stay light when the app is dark.

export const SHARE_WIDTH = 1080
export const SHARE_HEIGHT = 1350
export const SHARE_MARGIN = 60
export const SHARE_INNER = SHARE_WIDTH - SHARE_MARGIN * 2

const TOKENS = {
  ground: '--color-bg',
  surface: '--color-surface',
  surfaceStrong: '--color-surface-strong',
  border: '--color-border',
  text: '--color-text',
  muted: '--color-muted',
  mutedStrong: '--color-muted-strong',
  accent: '--color-accent'
} as const

export type SharePalette = Record<keyof typeof TOKENS, string>

export interface ShareSheet {
  canvas: HTMLCanvasElement
  context: CanvasRenderingContext2D
  palette: SharePalette
}

let cachedPalette: SharePalette | null = null

// The light values live on the plain :root rule; dark mode overrides them on
// :root[data-theme="dark"], so the computed style cannot be used while dark.
function lightRoot(): CSSStyleDeclaration | null {
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      continue
    }
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule && rule.selectorText === ':root' && rule.style.getPropertyValue(TOKENS.ground)) return rule.style
    }
  }
  return null
}

export function sharePalette(): SharePalette {
  if (cachedPalette) return cachedPalette
  const style = lightRoot() ?? getComputedStyle(document.documentElement)
  cachedPalette = Object.fromEntries(
    Object.entries(TOKENS).map(([name, token]) => [name, style.getPropertyValue(token).trim()])
  ) as SharePalette
  return cachedPalette
}

// Canvas text uses the app typeface; `condensed` selects the narrow width used for titles.
export function shareFont(weight: number, size: number, condensed = false): string {
  return `${weight} ${condensed ? 'condensed ' : ''}${size}px Archivo, sans-serif`
}

// A canvas falls back silently when a face is not loaded yet, so load every style first.
async function fontsReady(): Promise<void> {
  if (!document.fonts) return
  const sample = 'Platai 0123456789'
  await Promise.all([shareFont(400, 24), shareFont(600, 24), shareFont(700, 24, true), shareFont(800, 64, true)]
    .map((font) => document.fonts.load(font, sample).catch(() => [])))
  await document.fonts.ready
}

export async function createShareSheet(): Promise<ShareSheet> {
  await fontsReady()
  const canvas = document.createElement('canvas')
  canvas.width = SHARE_WIDTH
  canvas.height = SHARE_HEIGHT
  const context = canvas.getContext('2d')
  if (!context) throw new Error('The image could not be made.')
  const palette = sharePalette()
  context.fillStyle = palette.ground
  context.fillRect(0, 0, SHARE_WIDTH, SHARE_HEIGHT)
  context.textBaseline = 'alphabetic'
  return { canvas, context, palette }
}

export function loadShareImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('The picture could not be loaded.'))
    image.src = source
  })
}

// Shortens text with an ellipsis instead of squeezing it to fit.
export function fitText(context: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (context.measureText(text).width <= maxWidth) return text
  let cut = text
  while (cut.length > 1 && context.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1)
  return `${cut.trimEnd()}…`
}

export function drawText(sheet: ShareSheet, text: string, x: number, y: number,
  options: { font: string, color: string, maxWidth?: number, align?: CanvasTextAlign }): void {
  const { context } = sheet
  context.font = options.font
  context.fillStyle = options.color
  context.textAlign = options.align ?? 'left'
  context.fillText(options.maxWidth ? fitText(context, text, options.maxWidth) : text, x, y)
  context.textAlign = 'left'
}

// Breaks text into at most `maxLines` lines; the last one ends with an ellipsis when cut.
export function wrapText(context: CanvasRenderingContext2D, text: string, font: string, maxWidth: number, maxLines: number): string[] {
  context.font = font
  const lines: string[] = []
  let current = ''
  const words = text.split(/\s+/).filter(Boolean)
  for (let index = 0; index < words.length; index++) {
    const next = current ? `${current} ${words[index]}` : words[index]
    if (context.measureText(next).width <= maxWidth || !current) {
      current = next
      continue
    }
    if (lines.length === maxLines - 1) return [...lines, fitText(context, `${current} ${words.slice(index).join(' ')}`, maxWidth)]
    lines.push(current)
    current = words[index]
  }
  if (current) lines.push(fitText(context, current, maxWidth))
  return lines
}

// Fills the box with the image, cropped from its centre like object-fit: cover.
export function drawCover(sheet: ShareSheet, image: HTMLImageElement, x: number, y: number, width: number, height: number): void {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight)
  const sourceWidth = width / scale
  const sourceHeight = height / scale
  sheet.context.drawImage(image,
    (image.naturalWidth - sourceWidth) / 2, (image.naturalHeight - sourceHeight) / 2, sourceWidth, sourceHeight,
    x, y, width, height)
}

export function drawShareCard(sheet: ShareSheet, x: number, y: number, width: number, height: number, radius = 32): void {
  const { context, palette } = sheet
  context.beginPath()
  context.roundRect(x, y, width, height, radius)
  context.fillStyle = palette.surface
  context.fill()
  context.strokeStyle = palette.border
  context.lineWidth = 2
  context.stroke()
}

// The app mark and name at the bottom edge, so a shared image says where it came from.
export async function drawShareSignOff(sheet: ShareSheet): Promise<void> {
  const y = SHARE_HEIGHT - 44
  let x = SHARE_MARGIN
  try {
    const mark = await loadShareImage('/icons/platai-icon-192.png')
    sheet.context.drawImage(mark, x, y - 34, 44, 44)
    x += 58
  } catch { /* The name still says where the image came from. */ }
  drawText(sheet, 'Platai', x, y, { font: shareFont(800, 34, true), color: sheet.palette.text })
}

export async function shareSheetFile(sheet: ShareSheet, name: string): Promise<File> {
  const blob = await new Promise<Blob | null>((resolve) => sheet.canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('The image could not be made.')
  return new File([blob], name, { type: 'image/png' })
}
