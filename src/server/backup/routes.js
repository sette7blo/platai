import { readRequestBuffer, sendJson } from '../shared/http.js'

const MAX_BACKUP_BYTES = 512 * 1024 * 1024
const ARCHIVE_TYPES = new Set(['application/vnd.platai.backup', 'application/gzip', 'application/octet-stream'])

export function createBackupRoutes(backupService) {
  async function handle(req, res, url) {
    if (url.pathname === '/api/backup') {
      if (req.method !== 'GET') {
        sendJson(res, 405, { error: 'Method not allowed' })
        return true
      }
      const date = new Date().toISOString().slice(0, 10)
      res.writeHead(200, {
        'Content-Type': 'application/vnd.platai.backup',
        'Content-Disposition': `attachment; filename="platai-backup-${date}.platai"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      })
      try {
        await backupService.writeBackup(res)
      } catch (error) {
        // Headers are already sent, so a failed backup can only end the
        // download; the client sees an incomplete file.
        console.error('Backup failed:', error)
        res.destroy()
      }
      return true
    }

    if (url.pathname === '/api/backup/restore') {
      if (req.method !== 'POST') {
        sendJson(res, 405, { error: 'Method not allowed' })
        return true
      }
      const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
      if (!ARCHIVE_TYPES.has(type)) {
        sendJson(res, 415, { error: 'Restore takes a Platai backup archive (Content-Type: application/vnd.platai.backup)' })
        return true
      }
      // A restore replaces everything; the header makes that a deliberate act.
      if (req.headers['x-platai-restore-confirm'] !== 'replace') {
        sendJson(res, 400, { error: 'Restore needs the header X-Platai-Restore-Confirm: replace' })
        return true
      }
      const buffer = await readRequestBuffer(req, { maxBytes: MAX_BACKUP_BYTES, tooLargeMessage: 'Backup must be 512 MB or smaller' })
      sendJson(res, 200, { restored: true, ...(await backupService.restoreBackup(buffer)) })
      return true
    }

    return false
  }

  return { handle }
}
