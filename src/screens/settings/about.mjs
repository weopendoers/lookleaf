import { APP_VERSION, RELEASE_NOTES } from '../../app/version.mjs'
import { isIPhoneOrIPad } from '../../device.mjs'
import { FEEDBACK } from '../../names.mjs'
import { button, element, group, run } from '../../ui.mjs'

// Whether a newer version is there, and what to do about it. now: look at once.
export function updatesPart({ updates, signal }, { now = false } = {}) {
  let checked = ''
  const box = group('stack')
  // The answer is often the same as before, so the time shows that it is new.
  const check = button('Check for updates', () => run(check, 'Checking…', null, async () => {
    await updates.check({ manual: true })
    checked = ' Checked at ' + new Date().toLocaleTimeString('en-US', { timeStyle: 'medium' }) + '.'
    show()
  }))
  function show() {
    const { state } = updates, status = element('p', (state.supported === false ? 'This browser cannot keep the app for offline use. Reload the page to get the newest version.' :
      state.status || 'Getting ready for offline use…') + (state.checking ? '' : checked))
    status.setAttribute('role', 'status')
    box.replaceChildren(status, group('row',
      state.ready ? button('Update now', updates.updateNow, 'primary') : state.supported === false ? null : check,
      state.current && !state.offlineReady ? button('Repair', updates.verify) : null,
      state.previous ? button('Go back to version ' + state.previous.version, updates.rollback) : null))
  }
  updates.subscribe(show, signal)
  show()
  if (now && updates.state.supported !== false) check.click()
  return box
}
// What this is and what is new. The start's About page shows it too.
export function story({ signal, say }) {
  const notes = element('details'), list = element('ul')
  list.append(...RELEASE_NOTES.map(text => element('li', text)))
  notes.append(element('summary', 'What’s new'), list)
  const license = element('details'), terms = element('p', '', 'hint terms')
  // Its license asks to keep this text with the font.
  license.append(element('summary', 'Font license'), terms)
  license.addEventListener('toggle', async () => {
    if (!license.open || terms.textContent) return
    try {
      const response = await fetch('./bodoni-moda-ofl.txt', { signal })
      if (!response.ok) throw Error()
      terms.textContent = await response.text()
    } catch { if (!signal.aborted) { license.open = false; say('Connect to the internet to read this.') } }
  })
  return { lines: group('stack', element('p', 'A leaf for every look.', 'lead'), element('p', 'A private outfit journal you can talk to.')), notes, license }
}

export function about(root, app) {
  const { lines, notes, license } = story(app)
  root.append(lines, element('p', 'Version ' + APP_VERSION), updatesPart(app), notes, license)
}

// The app on the Home Screen keeps its own journal, apart from Safari's.
export const install = root => root.append(...isIPhoneOrIPad ? [
  element('p', 'Tap Share, then Add to Home Screen.'),
  element('p', 'The Home Screen app starts empty. To move there, make a backup here and open it in the app.')] :
  [element('p', 'In the browser menu, choose Install or Add to Home Screen.')])

export function feedback(root) {
  const mail = element('a', FEEDBACK), line = element('p', 'Write to ')
  mail.href = 'mailto:' + FEEDBACK + '?subject=Lookleaf%20feedback'
  mail.translate = false
  line.append(mail, '.')
  root.append(line, element('p', 'Nothing from your journal is added. Never send your password or your OpenAI key.'))
}
