// One message of a conversation.
import { replyNodes } from '../../ai/format.mjs'
import { wornOn } from '../../journal/edit.mjs'
import { button, dateText, element, group } from '../../ui.mjs'
import { isWish } from '../../journal/conversations.mjs'
import { madeByAI } from './made-by-ai.mjs'
import { OUTFIT, nameOf } from './wish.mjs'

const STATEMENT = 160 // characters. The thin headline font is not for reading at length.

function dayWorn(app, photo) {
  const worn = wornOn(app.store.get(), photo)
  return worn ? dateText(worn) : ''
}
// notch: a word or the number that the reply uses for the photo, in its corner.
// again: the photo is only repeated here, so it needs no buttons.
function figure({ pictures, conversation, saver, change, open }, photo, text, alt, { notch = '', again = false, tryOn = false } = {}) {
  const node = element('figure'), under = element('figcaption'), large = button('', () => open(photo, alt), 'open'), frame = pictures.frame({ ...photo, conversation }, alt)
  if (notch) frame.append(element('span', String(notch), 'notch' + (Number(notch) ? ' big' : '')))
  large.append(frame)
  node.style.setProperty('--ratio', photo.width / photo.height)
  large.setAttribute('aria-label', 'Enlarge ' + alt[0].toLowerCase() + alt.slice(1))
  const tools = group('row', !again && !photo.look && saver(photo, 'Save to Journal', 'quiet i-save'),
    !again && tryOn && button(OUTFIT, event => change(photo, event.currentTarget), 'quiet i-hanger'))
  if (text) under.append(element('span', text))
  if (tools.children.length) under.append(tools)
  node.append(large, ...(under.children.length ? [under] : []))
  return node
}

// view: {app, pictures, conversation, saver(photo, text, class) for a button,
// change(photo, button), another(picture, button), askAbout(picture, button), open(photo, name), find(photo ID)}. numbers: Map of photo
// ID to number. numbered: a question was about several photos, so the reply can
// name them by number. changeable: Map of photo ID to the message with the button
// for other clothes, empty while the box below has it. shown: IDs of photos that an earlier message shows.
export function messageNode(view, message, { numbers, numbered, changeable }, shown) {
  const own = message.role === 'user', node = element('article', '', own ? 'asked' : 'answered')
  node.dataset.message = message.id
  node.append(element('h2', own ? 'You asked' : 'AI replied', 'unseen'))
  const photos = message.photos ?? [], tryOn = photo => changeable.get(photo.id) === message.id
  if (!own && photos.some(photo => photo.ai)) node.append(madeByAI(view, photos, figure, { number: photo => numbered && 'Photo ' + numbers.get(photo.id) }))
  else if (isWish(message)) {
    // Small, because it comes again next to the result.
    node.classList.add('wish')
    node.append(...photos.map(photo => figure(view, photo, '', 'The photo to change', { again: true })), element('p', nameOf(photos[0]), 'hint'))
  }
  else {
    const fresh = photos.filter(photo => !shown.has(photo.id)), again = photos.filter(photo => shown.has(photo.id))
    if (fresh.length) {
      node.append(group('photos-asked', ...fresh.map(photo => figure(view, photo, dayWorn(view.app, photo), numbered ? 'Photo ' + numbers.get(photo.id) : 'The photo you asked about', { notch: numbered ? numbers.get(photo.id) : '', tryOn: tryOn(photo) }))))
      node.lastChild.dataset.count = fresh.length
    }
    if (again.length) node.append(element('p', again.length === numbers.size ? (again.length === 1 ? 'With the same photo' : 'With the same photos') : !numbered ? 'With an earlier photo' : 'With photo ' + new Intl.ListFormat('en').format(again.map(photo => String(numbers.get(photo.id)))), 'hint'))
  }
  if (message.text) node.append(own ? element('p', message.text, 'question' + (message.text.length <= STATEMENT ? ' lead' : '')) : replyBody(message.text))
  if (message.stopped) node.append(element('p', 'This reply is not complete.', 'hint'))
  return node
}
export function replyBody(text) {
  const node = element('div', '', 'reply')
  node.append(...replyNodes(text))
  return node
}
