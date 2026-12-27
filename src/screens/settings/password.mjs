// Changing the password. The list in Settings leads here.
import { demoNote } from '../../demo/note.mjs'
import { newPasswordFields } from '../../new-password-fields.mjs'
import { element, field, form, input, problem, run, submit } from '../../ui.mjs'

export function password(root, app) {
  if (app.demo) return root.append(demoNote(app, 'A journal of your own has a password.'))
  const { vault, store, say, drive, hold, back } = app
  const report = problem(), old = input('password', { autocomplete: 'current-password', maxLength: 256 }), save = submit('Change password'), next = newPasswordFields()
  root.append(element('p', 'Nobody can reset it. Write it down.'), form(() => run(save, 'Changing…', report, async () => {
    const chosen = next.read(), release = hold('Wait for the new password.')
    try { await vault.changePassword({ password: old.value, next: chosen }) }
    finally { release() }
    store.changed('here')
    say('Your password was changed.', { keep: true })
    back('settings')
  }), field('Current password', old), next.node, report.node, save),
  element('p', (['off', 'setup'].includes(drive.state.status) ? '' : 'Your other devices get the new password when they sync. ') +
    'Old backups keep the old one. If someone may know it, delete those backups: with one, they can also open your current journal.'))
}
