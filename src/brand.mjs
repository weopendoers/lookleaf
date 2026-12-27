// The one lockup for every screen: logo, name, and who makes the app.
// privacy.html has the same markup. home opens the first screen of an open
// journal. Without a journal the name leads nowhere.
import { SITE } from './names.mjs'
import { element } from './ui.mjs'

export function brand(home) {
  const node = element('div', '', 'brand'), name = element(home ? 'a' : 'span', 'Lookleaf', 'home'), logo = element('img'), credit = element('a', 'by OpenDoers', 'credit')
  node.translate = false
  Object.assign(logo, { src: './logo.svg', alt: '', width: 35, height: 40 })
  name.prepend(logo)
  if (home) {
    name.href = './'
    name.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      home()
    })
  }
  // A new tab, so the journal and any unfinished work stay as they are.
  Object.assign(credit, { href: SITE, target: '_blank', rel: 'noopener noreferrer' })
  credit.setAttribute('aria-label', 'by OpenDoers (opens in a new tab)')
  node.append(name, credit)
  return node
}
