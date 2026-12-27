import { createCloud } from '../drive/cloud.mjs'
import { openRemote } from '../drive/remote.mjs'
import { listJournals } from '../drive/sync.mjs'
import { newPasswordFields } from '../new-password-fields.mjs'
import { button, choices, element, form, hint, problem, run, submit } from '../ui.mjs'
import { create as createVault } from '../vault/vault.mjs'
import { accountLine, keepFresh } from './google.mjs'
import { homeScreenFirst } from './info.mjs'

// The same choice as in Settings, with only the chosen one explained.
function photoChoice() {
  const about = { ordinary: 'Anyone who gets into your Google account can open them. File names show the date.',
    encrypted: 'Only Lookleaf can open them, with your password.' }
  const line = hint(about.ordinary), photos = choices('Photos in Google Drive', [{ value: 'ordinary', label: 'Ordinary' }, { value: 'encrypted', label: 'Encrypted' }], 'ordinary',
    value => { line.textContent = about[value] })
  line.setAttribute('role', 'status')
  photos.node.classList.add('photos')
  photos.node.append(line)
  return photos
}

// google is set if the person signed in first. another: Drive holds a journal,
// and this one becomes a second one next to it. inTrash: the other one is there.
export function create(root, app) {
  const { show, back, open, google, another, inTrash, say, signal } = app
  const report = problem({ calm: true }), password = newPasswordFields(), save = submit('Create journal')
  const photos = google && photoChoice()
  // Another device can have started a journal while somebody chose a password
  // here. Often it is the same password, so that the journal just opens.
  async function openInstead(value) {
    const cloud = createCloud(google.connection.token, signal)
    const journals = await listJournals(cloud).catch(() => [])
    signal.throwIfAborted()
    if (!journals.length) return false
    const copy = journals.length === 1 && await openRemote(cloud, journals[0], value).catch(() => null)
    signal.throwIfAborted()
    if (!copy) { show('fromDrive', { google, justStarted: true }); return true }
    await open(await copy.install({ signal }), { google, enable: true, start: 'journal' })
    say('You had just started a journal on another device. Now both use the same one.', { keep: true })
    return true
  }
  const node = form(() => run(save, 'Creating…', report, async () => {
    const value = password.read()
    // Without a connection the journal still starts here, and sync says so.
    if (google) await keepFresh(app).catch(() => {})
    if (google && !another && await openInstead(value)) return
    const vault = await createVault(value)
    await open(vault, google ? { google, enable: { photos: photos.value, apart: another, replace: inTrash } } : { resume: false })
  }), password.node, photos?.node, report.node,
  save)
  // What can lose the journal is said here, once: where it is, and the password.
  const kept = inTrash ? 'This starts a new journal. The old one stays in the Trash of your Google Drive until Google deletes it.' :
    another ? 'This starts a second journal. The one you have stays in your Google Drive.' : !google && 'Clearing browser data deletes this journal.'
  root.append(...[button('Back', back, 'quiet back'), element('h1', 'Create your journal'), !google && homeScreenFirst(),
    google && accountLine(app, report, another || inTrash ? undefined : 'No journal yet in '), kept && element('p', kept),
    element('p', 'Save your password. Nobody can reset it.'), node].filter(Boolean))
}
