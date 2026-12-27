// What a question sends to OpenAI and what it costs. Shown before sending, and
// at any time from the line below the question.
import { OPENAI_KEEPS } from '../../ai/notice.mjs'
import { moneyText } from '../../ai/models.mjs'
import { button, checkbox, dateText, element, form, group } from '../../ui.mjs'
import { zoom } from '../journal/zoom.mjs'

// The link by a photo in the box.
export const COVER = 'Cover or crop'
const count = (number, one, many) => number === 1 ? one : number + ' ' + many
const list = parts => new Intl.ListFormat('en').format(parts)

function part(title, ...lines) {
  return lines.length ? [element('h3', title), ...lines.map(line => element('p', line, 'sent-text'))] : []
}
// Every word in the request, in readable form. instructions: as they are sent.
function everything({ context, leftOut }, instructions) {
  const photo = ({ photo, worn, note, madeByAI }) => 'Photo ' + photo + (worn ? ', ' + dateText(worn) : '') + (madeByAI ? ', made by AI' : '') + (note ? '. Your note: ' + note : '')
  const earlier = (context.earlier ?? []).map(message => (message.from === 'person' ? 'You: ' : 'AI: ') + message.text + (message.unfinished ? ' (not complete)' : ''))
  if (leftOut) earlier.unshift('Older messages do not go along: ' + leftOut)
  return words(...part('Your question', context.question), ...part('Photos', ...(context.photos ?? []).map(photo)),
    ...part('About Me', ...(context.aboutMe ? [context.aboutMe] : [])), ...part('Remembered', ...(context.remembered ?? [])),
    ...part('Earlier in this conversation', ...earlier), ...part('Today’s date', ...(context.today ? [dateText(context.today)] : [])),
    ...part('Fixed instructions for the AI', instructions))
}
export function words(...nodes) {
  const node = element('details')
  node.append(element('summary', 'See every word that is sent'), group('sent stack', ...nodes))
  return node
}
export const sentWords = part

// The pictures exactly as they are sent, from the request itself, so that
// everybody can check what is covered. A tap makes one larger.
export async function sentPictures(images, signal) {
  const nodes = await Promise.all(images.map(async (source, index) => {
    const name = (images.length > 1 ? 'Photo ' + (index + 1) + ' of ' + images.length : 'The photo') + ', as it is sent', size = element('img')
    size.src = source
    await size.decode()
    const photo = { width: size.naturalWidth, height: size.naturalHeight }
    const frame = () => {
      const image = element('img'), node = group('picture', image)
      Object.assign(image, { src: source, alt: name })
      node.style.aspectRatio = photo.width + ' / ' + photo.height
      return node
    }
    const open = button('', () => zoom(photo, name, { frame }, signal), 'open')
    open.append(frame())
    open.setAttribute('aria-label', 'Enlarge ' + name[0].toLowerCase() + name.slice(1))
    return open
  }))
  return group('sent-pictures' + (nodes.length > 2 ? ' many' : ''), ...nodes)
}

// A dialog about something that is sent. It starts at its title and not at the
// button that sends, and a key that is still held down does nothing, so nobody
// sends by accident. open() resolves to the value it was closed with. The buttons
// stay below the words and never cover them. fill(content, foot, send): send is
// the form's action, if there is one.
export function sendDialog(title, signal) {
  const dialog = element('dialog', '', 'review'), heading = element('h2', title)
  heading.id = 'review-title'
  heading.tabIndex = -1
  dialog.setAttribute('aria-labelledby', heading.id)
  dialog.addEventListener('keydown', event => { if (event.repeat && ['Enter', ' '].includes(event.key)) event.preventDefault() })
  function fill(content, foot, send) {
    const body = group('review-body stack', heading, ...content)
    // Says that there is more to read. At the end it keeps its place, so no button moves.
    const more = button('More below ↓', () => body.scrollBy({ top: body.clientHeight * 0.8 }), 'quiet more-below')
    more.hidden = true
    const look = () => {
      const rest = body.scrollHeight - body.clientHeight
      more.hidden = rest - more.offsetHeight < 2 // Its own line must not be the reason for it.
      more.classList.toggle('held', rest - body.scrollTop < 2)
    }
    body.addEventListener('scroll', look, { passive: true })
    const sizes = new ResizeObserver(look)
    for (const node of [body, ...body.children]) sizes.observe(node)
    dialog.addEventListener('close', () => sizes.disconnect())
    const parts = [body, more, ...foot]
    dialog.append(send ? form(send, ...parts) : group('', ...parts))
  }
  return { dialog, fill, open: () => new Promise(resolve => {
    dialog.addEventListener('close', () => { dialog.remove(); resolve(dialog.returnValue) })
    signal.addEventListener('abort', () => dialog.close(), { once: true })
    document.body.append(dialog)
    dialog.showModal()
    heading.focus()
  }) }
}

// Everything that goes along, in a few words.
function inShort({ photos = [], aboutMe, remembered, earlier }) {
  const worn = photos.filter(photo => photo.worn).length, notes = photos.filter(photo => photo.note).length
  const parts = ['your question', photos.length && count(photos.length, 'one photo', 'photos'), worn && (worn === 1 ? 'the day you wore it' : 'the days you wore them'),
    notes && (notes === 1 ? 'your note' : 'your notes'), (aboutMe || remembered) && 'About Me', earlier && 'the conversation so far'].filter(Boolean)
  const what = list(parts)
  return what[0].toUpperCase() + what.slice(1) + (parts.length > 1 ? ' go' : ' goes') + ' to OpenAI, the company behind the AI.'
}

// Resolves to {send, askAgain}. With confirm false there is only a Close button.
export async function reviewRequest(request, { confirm, signal }) {
  const { context, estimate } = request, { instructions, input: [{ content }] } = JSON.parse(request.body)
  const pictures = await sentPictures(content.filter(item => item.type === 'input_image').map(item => item.image_url), signal)
  const { dialog, open, fill } = sendDialog(confirm ? 'Send this to OpenAI?' : 'What goes to OpenAI', signal), again = checkbox('Don’t ask again', false)
  fill([element('p', inShort(context)), pictures, context.photos && element('p', 'To hide a face, go back and tap “' + COVER + '”.', 'hint'),
    element('p', 'OpenAI charges your account, usually about ' + moneyText(estimate.usual) + ', at most about ' + moneyText(estimate.most) + '.'), element('p', OPENAI_KEEPS, 'hint'),
    // Last, so that opening it moves nothing.
    everything(request, instructions)].filter(Boolean),
  [confirm ? group('foot stack', again.row, group('row', button('Send', () => dialog.close('send'), 'primary'), button('Not now', () => dialog.close()))) : group('row foot', button('Close', () => dialog.close()))])
  return { send: await open() === 'send', askAgain: !again.box.checked }
}
