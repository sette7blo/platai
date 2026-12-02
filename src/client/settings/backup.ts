import { el } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { BACKUP_URL, restoreBackup } from './api.js'

export function backupSection(): HTMLElement {
  const result = el('div', { role: 'status' })
  const file = el('input', { type: 'file', accept: '.platai,application/vnd.platai.backup,application/gzip', class: 'visually-hidden', id: 'settings-restore-file' })
  const choose = el('label', { class: 'button', for: 'settings-restore-file', text: 'Restore from a backup...' })

  file.addEventListener('change', async () => {
    const selected = file.files?.[0]
    file.value = ''
    if (!selected) return
    const confirmed = window.confirm(
      `Restore "${selected.name}"? Every recipe, plan and setting is replaced with the backup. ` +
      'A safety backup of the current data is saved first.'
    )
    if (!confirmed) return
    result.replaceChildren(el('p', { class: 'message', text: 'Restoring...' }))
    try {
      const restored = await restoreBackup(selected)
      result.replaceChildren(el('p', { class: 'message message--success',
        text: `Restored, with ${restored.mediaFiles} image${restored.mediaFiles === 1 ? '' : 's'}. The previous data was saved as ${restored.safetyBackup}. Reload the page to see it.` }))
    } catch (error) {
      result.replaceChildren(el('p', { class: 'message message--error',
        text: `Nothing was changed. ${error instanceof ApiError ? error.message : 'The restore failed.'}` }))
    }
  })

  return el('section', { class: 'card stack', 'aria-labelledby': 'settings-backup' },
    el('h2', { id: 'settings-backup', text: 'Backup and restore' }),
    el('p', { class: 'muted', text: 'One file with every recipe, plan, setting and image. Keep it somewhere private: it is your personal data.' }),
    el('div', { class: 'row' },
      el('a', { class: 'button button--primary', href: BACKUP_URL, download: true, text: 'Download a backup' }),
      choose, file),
    result)
}
