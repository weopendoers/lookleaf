import { demoNote } from '../../demo/note.mjs'
import { listLooks, today } from '../../journal/edit.mjs'
import { BACKUP_REMINDER, FILE_EXTENSION } from '../../names.mjs'
import { button, element, problem, run, sizeText } from '../../ui.mjs'

export function backup(root, app) {
  if (app.demo) return root.append(demoNote(app, 'You can back up a journal of your own. The demo is not saved.'))
  const { vault, store, hold, driveAvailable } = app
  const report = problem(), done = element('p'), rare = element('details')
  done.setAttribute('role', 'status')
  const save = button('Download backup', () => run(save, 'Preparing…', report, async () => {
    const release = hold('Wait for the backup.')
    try {
      done.textContent = ''
      const { blob, photos, absent, damaged } = await vault.backup(), url = URL.createObjectURL(blob), link = element('a')
      link.href = url
      link.download = 'Lookleaf backup ' + today() + FILE_EXTENSION
      link.click()
      // Large files are still being written after the click.
      setTimeout(() => URL.revokeObjectURL(url), 600_000)
      done.textContent = 'Backup ready: ' + (photos === 1 ? '1 photo' : photos + ' photos') + ', ' + sizeText(blob.size) + '. Check that it is in your downloads.' +
        (absent ? ' ' + (absent === 1 ? '1 photo is' : absent + ' photos are') + ' not on this device yet and not in this backup. Sync first to include ' + (absent === 1 ? 'it.' : 'them.') : '') +
        (damaged ? ' ' + (damaged === 1 ? '1 photo is' : damaged + ' photos are') + ' damaged on this device and not in this backup.' + (driveAvailable ? ' If you use Google Drive, sync to get ' + (damaged === 1 ? 'it' : 'them') + ' back, then make a new backup.' : '') : '')
      await vault.setSecret(BACKUP_REMINDER, true)
    } finally { release() }
  }), 'primary')
  const count = listLooks(store.get()).length
  root.append(element('p', 'One file with ' + (count > 1 ? 'all ' + count + ' looks' : 'your whole journal') + '. Only your password opens it.'),
    save, done, report.node,
    element('p', 'Keep it somewhere other than this device. Nobody can reset your password.'), rare)
  rare.append(element('summary', 'Good to know'),
    element('p', 'It needs the password you have today, even if you change it later.'),
    element('p', 'Your OpenAI key and unsaved chat photos are not in it.'))
}
