import { beginGoogle } from '../drive/google.mjs'
import { button, element, group, hint, problem, run } from '../ui.mjs'
import { messageLine } from './entry.mjs'
import { quietLinks } from './info.mjs'

// problem: why the last Google sign-in did not work.
export function welcome(root, { show, client, driveAvailable, tryDemo, message, problem: failed, signal }) {
  const report = problem(), ways = group('ways'), demoReport = problem()
  const demo = tryDemo && button('Try the demo', () => run(demo, 'Opening the demo…', demoReport, () => tryDemo()), 'quiet i-play')
  if (failed) report.show(failed)
  // One main way. Offline, that is this browser. Without Google Drive in this
  // version it is the only one, and nothing mentions Drive.
  function offer() {
    const focused = ways.contains(document.activeElement), drive = navigator.onLine !== false
    if (!driveAvailable) {
      ways.replaceChildren(button('Start your journal', () => show('create'), 'primary'))
      return
    }
    const google = button('Continue with Google', () => run(google, 'Opening Google…', report, () => beginGoogle(client, 'entry')), drive ? 'primary' : '')
    google.disabled = !drive
    const here = button('Use this browser only', () => show('create'), drive ? '' : 'primary')
    const there = group('way', google, !drive && hint('You are offline. Connect to use Google Drive.'), report.node)
    ways.replaceChildren(...(drive ? [there, here] : [here, there]))
    if (focused) ways.querySelector('button').focus()
  }
  offer()
  for (const name of ['online', 'offline']) addEventListener(name, offer, { signal })
  // The headline and the line below it are approved wording, see docs/design.md.
  root.append(element('h1', 'A leaf for every look.'), element('p', 'A private outfit journal you can talk to.'),
    ...[messageLine(message)].filter(Boolean), ways, ...demo ? [demo, demoReport.node] : [], quietLinks(show, button('Open a backup', () => show('restore'), 'quiet')))
}
