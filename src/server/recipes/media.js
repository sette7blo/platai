// Recipe images under <data>/media/recipes/. instruction.md 5.4,
// security.md 7. Files are stored as uploaded after a content check: no
// resizing or re-encoding without an image library.
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

import { httpError } from '../shared/http.js'

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
export const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000
export const MEDIA_PREFIX = '/media/recipes/'

const EXTENSIONS = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp']
])
const CONTENT_TYPES = new Map([...EXTENSIONS].map(([type, extension]) => [extension, type]))

// Names storeImage gives files: "<base36 time>-<16 hex>.<ext>".
const STORED_NAME = /^[a-z0-9]+-[0-9a-f]{16}\.(?:jpg|png|webp)$/

export function mediaRoot(dataDir) {
  return path.resolve(dataDir, 'media', 'recipes')
}

export function sniffImageType(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg'
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png'
  }
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp'
  }
  return null
}

// Returns the URL path of the stored image, e.g. /media/recipes/abc-0123.jpg.
export function storeImage(dataDir, buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw httpError('Image is required', 400)
  if (buffer.length > MAX_IMAGE_BYTES) throw httpError('Image must be 10 MB or smaller', 413)
  const type = sniffImageType(buffer)
  if (!type) throw httpError('Image must be JPEG, PNG or WebP', 415)

  const root = mediaRoot(dataDir)
  fs.mkdirSync(root, { recursive: true })
  const name = `${Date.now().toString(36)}-${randomBytes(8).toString('hex')}${EXTENSIONS.get(type)}`
  fs.writeFileSync(path.join(root, name), buffer, { flag: 'wx' })
  return `${MEDIA_PREFIX}${name}`
}

// The file for a /media/recipes/<name> path, or null. Only stored names
// directly inside the folder resolve, so no path reaches outside it.
export function resolveImage(dataDir, pathname) {
  if (typeof pathname !== 'string' || !pathname.startsWith(MEDIA_PREFIX)) return null
  const name = pathname.slice(MEDIA_PREFIX.length)
  if (!STORED_NAME.test(name)) return null
  const filePath = path.join(mediaRoot(dataDir), name)
  try {
    return fs.lstatSync(filePath).isFile() ? filePath : null
  } catch {
    return null
  }
}

export function sendImage(res, filePath, method) {
  res.writeHead(200, {
    'Content-Type': CONTENT_TYPES.get(path.extname(filePath)),
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff'
  })
  if (method === 'HEAD') {
    res.end()
    return
  }
  // A file removed after it was resolved must not take the server down.
  const stream = fs.createReadStream(filePath)
  stream.on('error', () => res.destroy())
  stream.pipe(res)
}

// Deletes stored images no reference names. Only files with a stored name,
// directly in the folder and older than the grace period are touched, so an
// image uploaded in an editor that is still open survives until it is saved.
export function sweepOrphanedImages(dataDir, referencedUrls, { graceMs = ORPHAN_GRACE_MS, now = Date.now() } = {}) {
  const referenced = new Set([...referencedUrls].map((url) => String(url).split(/[?#]/)[0]))
  const root = mediaRoot(dataDir)
  let entries
  try {
    entries = fs.readdirSync(root, { withFileTypes: true })
  } catch {
    return []
  }
  const removed = []
  for (const entry of entries) {
    if (!entry.isFile() || !STORED_NAME.test(entry.name)) continue
    if (referenced.has(`${MEDIA_PREFIX}${entry.name}`)) continue
    const filePath = path.join(root, entry.name)
    try {
      if (now - fs.lstatSync(filePath).mtimeMs < graceMs) continue
      fs.unlinkSync(filePath)
      removed.push(entry.name)
    } catch {
      // Gone already or not removable: the next sweep tries again.
    }
  }
  return removed
}
