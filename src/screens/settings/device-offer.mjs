// Offers unlocking with this device once, after the first look that is saved
// here. By then people know the journal, and that the password is long.
import { DEVICE_OFFER } from '../../names.mjs'
import { button, element, field, form, group, input, problem, run, submit } from '../../ui.mjs'
import { deviceAvailable } from '../../vault/passkey.mjs'

export async function offerDevice({ vault, say }) {
  if (await vault.secret(DEVICE_OFFER) || !await deviceAvailable() || await vault.hasDeviceUnlock()) return
  if (document.querySelector('dialog[open]')) return // Next time.
  await vault.setSecret(DEVICE_OFFER, true)
  if (vault.journal) await askDevice({ vault, say }) // It can be locked meanwhile.
}

// Asks for the password and turns it on. Ends when the dialog is closed.
export function askDevice({ vault, say }) {
  const dialog = element('dialog'), title = element('h2', 'Open it without typing?'), report = problem(), closed = new AbortController()
  const password = input('password', { autocomplete: 'current-password', maxLength: 256 }), on = submit('Turn on')
  title.id = 'device-offer'
  dialog.setAttribute('aria-labelledby', title.id)
  dialog.append(title, element('p', 'Your fingerprint, face or device code can open your journal on this device. So can anyone else who knows that code.'),
    form(() => run(on, 'Follow your device…', report, async () => {
      await vault.enableDeviceUnlock(password.value, closed.signal)
      dialog.close()
      say('You can now unlock with this device.')
    }), field('Password', password, 'Once more, to turn it on. You still need it on another device and for a backup.'), report.node,
    group('row', on, button('Not now', () => dialog.close()))))
  dialog.addEventListener('close', () => { closed.abort(); dialog.remove() }, { once: true })
  document.body.append(dialog)
  dialog.showModal()
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(), { once: true }))
}
