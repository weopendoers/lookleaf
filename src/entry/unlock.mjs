import { applyTheme } from '../theme.mjs'
import { ask, button, element, field, form, group, input, problem, run, submit } from '../ui.mjs'
import { deviceAvailable } from '../vault/passkey.mjs'
import { erase, hasDeviceUnlock, unlock as openVault, unlockWithDevice } from '../vault/vault.mjs'
import { messageLine } from './entry.mjs'
import { quietLinks } from './info.mjs'

// The browser can be slow to say what the device offers. The password works anyway.
const offersDevice = () => Promise.race([new Promise(done => setTimeout(done, 1500, false)),
  hasDeviceUnlock().then(on => on && deviceAvailable()).catch(() => false)])

export async function unlock(root, { show, open, google, message, signal }) {
  root.append(element('h1', 'Unlock your journal'), ...[messageLine(message), google && messageLine('Google is connected. Unlock your journal to finish.')].filter(Boolean))
  const withDevice = await offersDevice()
  if (signal.aborted) return
  const report = problem(), password = input('password', { autocomplete: 'current-password', maxLength: 256 }), enter = submit('Unlock')
  const device = withDevice && button('Unlock with this device', () => run(device, 'Waiting for this device…', report, async () => open(await unlockWithDevice(signal), { google })), 'primary')
  if (device) enter.className = ''
  root.append(...[device].filter(Boolean),
    form(() => run(enter, 'Unlocking…', report, async () => {
      try { await open(await openVault(password.value), { google }) }
      catch (error) { password.select(); throw error }
    }), field('Password', password), report.node, enter),
    group('row between', button('Forgot password?', () => show('forgot'), 'quiet'), button('Open another journal', () => show('another'), 'quiet')), quietLinks(show))
  // With the device, a keyboard on the screen would only be in the way.
  if (!device) password.focus()
}

// Deleting the journal is the only way on without the password, and the only
// way to another journal, because this browser keeps one.
function removal({ home, signal, driveAvailable }) {
  const report = problem()
  const remove = button('Delete this journal', () => run(remove, '', report, async () => {
    if (!await ask({ title: 'Delete this journal?', text: ['Every look on this device is deleted for good.', 'Backups you downloaded stay, and still need their password.',
      ...driveAvailable ? ['Files in Google Drive stay too. The journal there needs its password. Ordinary pictures there do not.'] : []],
      confirm: 'Delete journal', danger: true }, signal)) return
    await erase()
    applyTheme({ theme: 'teal', mode: 'auto' }) // The next journal here has its own.
    await home({ message: 'The journal was deleted from this device.' })
  }), 'danger')
  return [remove, report.node]
}
export function forgot(root, app) {
  root.append(button('Back', app.back, 'quiet back'), element('h1', 'Forgot your password?'),
    element('p', 'Nobody can reset it. Look for the words you wrote down. If you turned on unlocking with this device, that still works.'),
    element('p', 'A backup needs the password you had when you made it. If nothing helps, you can only delete this journal and start again.'), ...removal(app))
}
export function another(root, app) {
  root.append(button('Back', app.back, 'quiet back'), element('h1', 'Open another journal'),
    element('p', 'This browser keeps one journal. Delete this one first, then open the other from a backup' + (app.driveAvailable ? ' or Google Drive' : '') + '.'),
    element('p', 'To keep this one, unlock it and download a backup before.'), ...removal(app))
}
