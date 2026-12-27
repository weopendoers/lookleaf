import { createCloud } from '../drive/cloud.mjs'
import { openRemote } from '../drive/remote.mjs'
import { FOLDER_QUESTION, FOLDER_REASON } from '../drive/choices.mjs'
import { chooseParent } from '../drive/choose-parent.mjs'
import { chooseFolder, journalInTrash, restoreFolders, seesFolder } from '../drive/folders.mjs'
import { listJournals } from '../drive/sync.mjs'
import { button, choices, element, field, form, group, hint, input, problem, run, submit, timeText } from '../ui.mjs'
import { accountLine, keepFresh } from './google.mjs'

// After Google sign-in in a browser without a journal. Opens the one in Drive,
// or starts a new one if there is none.
export async function fromDrive(root, app) {
  const { show, back, open, google, justStarted, signal } = app, report = problem()
  const look = button('Try again', () => run(look, 'Looking…', report, find), 'primary')
  root.append(element('h1', 'Google Drive'), element('p', 'Looking for your journal…', 'hint'))
  async function access() {
    await keepFresh(app)
    return createCloud(google.connection.token, signal)
  }

  async function find() {
    const cloud = await access(), journals = await listJournals(cloud)
    signal.throwIfAborted()
    if (!journals.length) {
      const trashed = await journalInTrash(cloud)
      // Two visible folders are a problem that the first sync explains.
      const sees = trashed.length || await seesFolder(cloud).catch(error => { if (error.code !== 'FOLDER_TWICE') throw error; return true })
      signal.throwIfAborted()
      if (trashed.length) offerTrash(trashed)
      else if (sees) show('create', { google })
      else askFolder()
      return
    }
    const password = input('password', { autocomplete: 'current-password', maxLength: 256 }), next = submit('Open journal')
    const which = journals.length > 1 && choices('Which journal?', journals.map((item, index) => ({ value: index, label: 'Last saved ' + timeText(item.saved) })), 0)
    const forgot = element('details')
    forgot.append(element('summary', 'Forgot your password?'), element('p', 'Nobody can reset it. Look for the words you wrote down. You can also start a new journal. The one you have stays in your Google Drive.'),
      button('Start a new journal', () => show('create', { google, another: true })))
    report.clear()
    root.replaceChildren(button('Back', back, 'quiet back'), element('h1', 'Open your journal'), accountLine(app, report),
      ...[justStarted && element('p', 'A journal was just started in this Google Drive on another device. Open it here too, with the password you chose there.', 'notice')].filter(Boolean),
      form(() => run(next, 'Opening…', report, async () => {
        const copy = await openRemote(await access(), journals[which ? which.value : 0], password.value)
        await open(await copy.install({ signal }), { google, enable: true, start: 'journal' })
      }), which?.node, field('Password', password, 'The one you chose in Lookleaf, not your Google password.'), report.node, next), forgot)
    password.focus()
  }
  // Before anything is made, so that there is no second OpenDoers folder.
  function askFolder() {
    const no = button('No', () => show('create', { google }), 'primary')
    const yes = button('Yes, choose the folder', () => run(yes, '', report, async () => {
      const cloud = await access(), { token } = google.connection
      await chooseFolder(cloud, () => chooseParent(token, signal))
      signal.throwIfAborted()
      show('create', { google })
    }))
    report.clear()
    root.replaceChildren(button('Back', back, 'quiet back'), element('h1', FOLDER_QUESTION), element('p', FOLDER_REASON + ' If you find no such folder, choose No.'), report.node, group('row', no, yes), accountLine(app, report))
    no.focus()
  }
  // Otherwise somebody could believe that the journal is gone.
  function offerTrash(trashed) {
    const restore = button('Put it back', () => run(restore, 'Working…', report, async () => {
      await restoreFolders(await access(), trashed)
      await find()
    }), 'primary')
    report.clear()
    root.replaceChildren(button('Back', back, 'quiet back'), element('h1', 'Your journal is in the Trash'), accountLine(app, report),
      element('p', 'Your Google Drive has a Lookleaf journal, but it is in the Trash there. Put it back to open it. Google deletes files in the Trash after 30 days.'),
      report.node, group('row', restore, button('Start a new journal', () => show('create', { google, inTrash: true }))))
    restore.focus()
  }
  try { await find() }
  catch (error) {
    if (signal.aborted) return
    report.show(error)
    root.replaceChildren(button('Back', back, 'quiet back'), element('h1', 'Google Drive'), report.node, accountLine(app, report), look)
  }
}
