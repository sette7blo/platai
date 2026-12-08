// The recipe card people share: the dish photo, name, time and servings, and
// the ingredients. Steps do not fit a picture; sharing as text carries them.
import {
  SHARE_HEIGHT, SHARE_INNER, SHARE_MARGIN, SHARE_WIDTH, createShareSheet, drawCover, drawShareCard,
  drawShareSignOff, drawText, loadShareImage, shareFont, shareSheetFile, wrapText, type ShareSheet
} from '../shared/share-canvas.js'
import type { Recipe } from './api.js'
import { categoryLabel } from './categories.js'
import { ingredientText, recipeTime, scaledIngredients, servingsText } from './recipe-text.js'
import type { UnitSystem } from './units-table.js'

const PHOTO_HEIGHT = 500
const LINE_HEIGHT = 46
const CARD_PADDING = 40

// Only pictures served by Platai itself: a picture from another site would
// taint the canvas and the image could not be saved.
async function dishPhoto(source: string | null): Promise<HTMLImageElement | null> {
  if (!source) return null
  try {
    if (new URL(source, window.location.href).origin !== window.location.origin) return null
    return await loadShareImage(source)
  } catch {
    return null
  }
}

// Fills one or two columns; when even two cannot hold every line, the last
// place says how many are left out.
export function cardLines(lines: string[], rows: number): { columns: string[][], more: string | null } {
  if (rows < 1) return { columns: [], more: null }
  if (lines.length <= rows) return { columns: [lines], more: null }
  const room = rows * 2
  if (lines.length <= room) return { columns: [lines.slice(0, rows), lines.slice(rows)], more: null }
  return { columns: [lines.slice(0, rows), lines.slice(rows, room - 1)], more: `and ${lines.length - room + 1} more` }
}

// The card is as tall as its lines need, up to the space left.
function drawIngredients(sheet: ShareSheet, lines: string[], top: number, bottom: number): void {
  const firstLine = top + 128
  const rows = Math.floor((bottom - CARD_PADDING - firstLine) / LINE_HEIGHT) + 1
  const { columns, more } = cardLines(lines, rows)
  const used = Math.max(...columns.map((column) => column.length), more ? rows : 0)
  drawShareCard(sheet, SHARE_MARGIN, top, SHARE_INNER, Math.min(bottom, firstLine + (used - 1) * LINE_HEIGHT + CARD_PADDING + 16) - top)
  drawText(sheet, 'Ingredients', SHARE_MARGIN + CARD_PADDING, top + 64, { font: shareFont(700, 34, true), color: sheet.palette.text })
  const gap = 32
  const width = (SHARE_INNER - CARD_PADDING * 2 - (columns.length - 1) * gap) / Math.max(columns.length, 1)
  const left = (index: number): number => SHARE_MARGIN + CARD_PADDING + index * (width + gap)
  columns.forEach((column, index) => {
    column.forEach((line, row) => {
      drawText(sheet, `\u2022  ${line}`, left(index), firstLine + row * LINE_HEIGHT, { font: shareFont(400, 28), color: sheet.palette.mutedStrong, maxWidth: width })
    })
  })
  if (more) drawText(sheet, more, left(1), firstLine + (rows - 1) * LINE_HEIGHT, { font: shareFont(600, 28), color: sheet.palette.muted, maxWidth: width })
}

export async function recipeCardFile(recipe: Recipe, servings: number, system: UnitSystem): Promise<File> {
  const sheet = await createShareSheet()
  const { palette } = sheet
  const photo = await dishPhoto(recipe.image)
  let y = 140
  if (photo) {
    drawCover(sheet, photo, 0, 0, SHARE_WIDTH, PHOTO_HEIGHT)
    y = PHOTO_HEIGHT + 76
  }

  const eyebrow = [categoryLabel(recipe.category), recipe.cuisine].filter(Boolean).join(' · ')
  if (eyebrow) {
    drawText(sheet, eyebrow.toUpperCase(), SHARE_MARGIN, y, { font: shareFont(600, 24), color: palette.accent, maxWidth: SHARE_INNER })
    y += 80
  } else {
    y += 40
  }
  // A long name steps down a size before it is cut.
  const sizes = [76, 64]
  let title: string[] = []
  let size = sizes[0]
  for (size of sizes) {
    title = wrapText(sheet.context, recipe.name, shareFont(800, size, true), SHARE_INNER, 2)
    if (!title.at(-1)?.endsWith('\u2026')) break
  }
  for (const line of title) {
    drawText(sheet, line, SHARE_MARGIN, y, { font: shareFont(800, size, true), color: palette.text })
    y += size + 4
  }
  const meta = [servingsText(servings), recipeTime(recipe)].filter(Boolean).join(' · ')
  drawText(sheet, meta, SHARE_MARGIN, y - 18, { font: shareFont(400, 30), color: palette.mutedStrong, maxWidth: SHARE_INNER })

  const lines = scaledIngredients(recipe, servings).map((line) => ingredientText(line, system, { notes: false })).filter(Boolean)
  if (lines.length) drawIngredients(sheet, lines, y + 22, SHARE_HEIGHT - 104)
  await drawShareSignOff(sheet)
  return shareSheetFile(sheet, `${recipe.slug}.png`)
}
