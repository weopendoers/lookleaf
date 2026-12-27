import { listLooks } from '../journal/edit.mjs'
import { FILE_EXTENSION } from '../names.mjs'
import { button, element, field, form, input, problem, run, sizeText, submit, timeText } from '../ui.mjs'
import { openCopy } from '../vault/vault.mjs'

// Two steps: open the file, look at what is in it, then restore it.
export function restore(root, { show, back, open, signal, say }) {
  const report = problem(), file = input('file', { accept: FILE_EXTENSION + ',application/octet-stream' })
  const password = input('password', { autocomplete: 'current-password', maxLength: 256 }), next = submit('Open backup')
  root.append(button('Back', back, 'quiet back'), element('h1', 'Open a backup'), element('p', 'Choose a Lookleaf backup and enter the password it was saved with.'),
    form(() => run(next, 'Opening…', report, async () => {
      if (!file.files[0]) { report.show('Choose a backup file first.'); return }
      review(await openCopy(file.files[0], password.value), file.files[0].size)
    }), field('Backup file', file, 'Its name ends in ' + FILE_EXTENSION + '.'), field('Password', password), report.node,
    next))

  function review(copy, size) {
    const count = listLooks(copy.journal).length, problemLine = problem()
    const go = button('Restore', () => run(go, 'Restoring…', problemLine, async () => {
      const vault = await copy.install({ signal, progress(done, total) { go.textContent = 'Restoring ' + done + ' of ' + total + '…' } })
      await open(vault, { start: 'journal' })
      say('Your backup was restored.')
    }), 'primary')
    const missing = Object.values(copy.journal.looks).flatMap(look => Object.keys(look.photos)).filter(id => !copy.photos.has(id)).length
    root.replaceChildren(button('Back', () => show('restore'), 'quiet back'), element('h1', 'Restore this backup?'),
      element('p', (count === 1 ? '1 look' : count + ' looks') + ', saved ' + timeText(copy.saved) + ', ' + sizeText(size) + '.'),
      ...(missing ? [element('p', (missing === 1 ? '1 photo was' : missing + ' photos were') + ' not on the device when this backup was made.', 'notice')] : []),
      problemLine.node, go)
    root.querySelector('h1').tabIndex = -1
    root.querySelector('h1').focus()
  }
}
