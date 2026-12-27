// Entering the OpenAI key right where it is needed.
import { checkKey } from '../../ai/ask.mjs'
import { instructions } from '../../ai/instructions.mjs'
import { estimate, moneyText, photoTokens, textTokens } from '../../ai/models.mjs'
import { copySize } from '../../ai/photo-copy.mjs'
import { button, checkbox, element, field, form, group, input, problem, run, submit } from '../../ui.mjs'
import { demoNote } from '../../demo/note.mjs'
import { findKey, saveKey } from '../../journal/keys.mjs'

// What a first question with one photo of a phone costs.
const USUAL = moneyText(estimate(textTokens(instructions({ remember: false })) + photoTokens(copySize({ width: 3000, height: 4000 }))).usual)

// next() runs once the key is saved, cancel() if the person does not want to.
// again: OpenAI refused the key that is there. wish: the key is for a picture.
export function keyPanel(app, { again = false, wish = false, next, cancel }) {
  if (app.demo) {
    const node = demoNote(app, 'AI answers in a journal of your own.', { example: wish ? 'picture' : 'chat', cancel })
    return { node, focus() { node.scrollIntoView({ block: 'center' }); node.querySelector('button').focus({ preventScroll: true }) } }
  }
  const { drive, signal } = app, report = problem(), save = submit('Save key'), title = element('h2', again ? 'Use another key' : 'Add your OpenAI key')
  const key = input('password', { autocomplete: 'off', spellcheck: false, translate: false, autocapitalize: 'off', placeholder: 'sk-…' })
  // The same words as in Settings.
  const remember = checkbox('Remember on this device', true, 'Otherwise you paste it again after each lock.')
  const sync = checkbox('Sync to my other devices', false, 'Encrypted, for every device that opens this journal.')
  const showRemember = () => { remember.row.hidden = sync.box.checked } // Syncing includes this device.
  const link = element('a', 'Get a key ↗', 'get-key')
  Object.assign(link, { href: 'https://platform.openai.com/api-keys', target: '_blank', rel: 'noopener noreferrer', ariaLabel: 'Get a key at OpenAI (opens a new tab)' })
  sync.row.hidden = ['off', 'setup'].includes(drive.state.status)
  sync.box.addEventListener('change', showRemember)
  // Another key goes where the refused one is.
  const placed = again ? findKey(app).then(old => {
    if (!old) return
    remember.box.checked = old.place !== 'lock'
    sync.box.checked = old.place === 'sync'
    if (sync.box.checked) sync.row.hidden = false
    showRemember()
  }) : null
  title.tabIndex = -1
  const node = group('key-panel stack', title,
    element('p', 'The AI comes from OpenAI, which charges the owner of the key. A question with a photo usually costs about ' + USUAL + ', well under one cent. A picture costs more.'),
    link, form(() => run(save, 'Checking the key…', report, async () => {
      const text = key.value.trim(), wrong = await checkKey(text, { signal })
      if (wrong) { key.focus(); throw wrong }
      await placed
      await saveKey(app, text, { remember: remember.box.checked, sync: sync.box.checked })
      signal.throwIfAborted()
      key.value = ''
      next()
    }), field('OpenAI key', key), remember.row, sync.row, report.node, group('row', save, button('Not now', cancel))))
  return { node, focus: () => { node.scrollIntoView({ block: 'nearest' }); key.focus({ preventScroll: false }) } }
}
