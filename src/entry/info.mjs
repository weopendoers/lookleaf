// The links at the end of the start and the lock screen, and what they lead to.
import { APP_VERSION } from '../app/version.mjs'
import { isInstalled, isIPhoneOrIPad, isSafari } from '../device.mjs'
import { FEEDBACK } from '../names.mjs'
import { story, updatesPart } from '../screens/settings/about.mjs'
import { privacy as privacyPage } from '../screens/settings/privacy.mjs'
import { button, element, group } from '../ui.mjs'

export function quietLinks(show, ...first) {
  const privacy = element('a', 'Privacy', 'privacy')
  // A real address, for whoever looks for it before signing in.
  privacy.href = './privacy'
  privacy.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    show('privacy')
  })
  return group('links', ...first, button('About', () => show('about'), 'quiet'), privacy)
}
const page = (title, fill) => (root, app) => {
  root.append(button('Back', app.back, 'quiet back'), element('h1', title))
  fill(root, app)
}
const part = (title, ...content) => {
  const node = element('section')
  node.append(element('h2', title), ...content)
  return node
}

// Said before there is a journal, because it cannot move there by itself later.
export const homeScreenFirst = () => isIPhoneOrIPad && !isInstalled && group('stack', element('strong', 'First, add Lookleaf to your Home Screen'),
  element('p', 'Tap Share, then Add to Home Screen, and start there.' + (isSafari ? ' Safari deletes a journal here if you use Safari for 7 days without Lookleaf.' : '')))

function feedback() {
  const mail = element('a', FEEDBACK), line = element('p', 'Write to ')
  mail.href = 'mailto:' + FEEDBACK + '?subject=Lookleaf%20feedback'
  mail.translate = false
  line.append(mail, '. Never send your password or your OpenAI key.')
  return line
}
// Everything about the app that works without an open journal.
export const about = page('About Lookleaf', (root, app) => {
  const { lines, notes, license } = story(app)
  root.append(...[lines, element('p', 'Lookleaf is free. Only AI costs something: OpenAI charges for it on your own key.'),
    part('Version ' + APP_VERSION, updatesPart(app, { now: true }), notes),
    !isInstalled && part('Install the app', element('p', isIPhoneOrIPad ? 'Tap Share, then Add to Home Screen. The app there keeps its own journal.' : 'In the browser menu, choose Install or Add to Home Screen.')),
    part('Send feedback', feedback(), license)].filter(Boolean))
})
export const privacy = page('How your data is handled', privacyPage)
