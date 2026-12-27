// Builds one request from what the screen has chosen. Pure: it reads no journal
// and sends nothing.
import { instructions } from './instructions.mjs'
import { estimate, MAX_OUTPUT, MODEL, photoTokens, textTokens } from './models.mjs'
import { problem } from './problems.mjs'

export const MAX_PHOTOS = 8
export const MAX_QUESTION = 4000
export const MAX_EARLIER = { messages: 20, characters: 32_000 }
const MAX_TEXT = 100_000
const MAX_IMAGE = 3_000_000
const JPEG = /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
export const KEY = /^sk-[A-Za-z0-9_-]{20,500}$/
// Inside other text. A key has a long run of letters and digits. An address such
// as /dusk-blue-linen-shirt-dress or /sk-soft-knit-long-cardigan has not.
export const KEY_INSIDE = /(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]*?[A-Za-z0-9]{20}/

// A photo keeps its number for the whole conversation, so that "Photo 2" in an
// earlier reply stays true. Earlier messages come first, then the new photos.
export function numberPhotos(earlier, photos) {
  const numbers = new Map()
  for (const { id } of [...earlier.flatMap(message => message.photos ?? []), ...photos]) {
    if (!numbers.has(id)) numbers.set(id, numbers.size + 1)
  }
  return numbers
}

// The newest messages that fit, oldest first.
function newest(messages) {
  const kept = []
  let characters = 0
  for (const message of messages.toReversed()) {
    characters += message.text.length
    if (kept.length === MAX_EARLIER.messages || characters > MAX_EARLIER.characters) break
    kept.unshift(message)
  }
  // A reply without its question says little.
  while (kept[0]?.role === 'assistant') kept.shift()
  return kept
}

// question  text
// photos    [{id, date?, note?, ai?, image, width, height}], image from copyForAI.
//           date is the day of the look. Leave it out if there is no look
// earlier   the conversation's messages as the journal keeps them, oldest first
// about     {text, memories: [text]}, or null when it is left out
// remember  may the reply suggest a memory?
export function buildRequest({ question, photos = [], earlier = [], about = null, remember = false, today }) {
  if (typeof question !== 'string' || !question.trim()) throw problem('QUESTION')
  if (question.length > MAX_QUESTION) throw problem('LONG_QUESTION')
  if (photos.length > MAX_PHOTOS) throw problem('PHOTOS')
  if (new Set(photos.map(photo => photo.id)).size !== photos.length || photos.some(({ date, image, width, height }) =>
    date != null && !DATE.test(date) || typeof image !== 'string' || image.length > MAX_IMAGE || !JPEG.test(image) ||
    ![width, height].every(side => Number.isInteger(side) && side > 0))) throw problem('PHOTO')

  const numbers = numberPhotos(earlier, photos), kept = newest(earlier)
  const context = {}
  if (today) context.today = today
  if (about?.text?.trim()) context.aboutMe = about.text.trim()
  if (about?.memories?.length) context.remembered = about.memories
  if (kept.length) context.earlier = kept.map(({ role, text, photos: used, stopped }) => ({
    from: role === 'assistant' ? 'you' : 'person', text,
    ...(used?.length ? { photos: used.map(({ id }) => numbers.get(id)) } : {}),
    ...(stopped ? { unfinished: true } : {}),
  }))
  if (photos.length) context.photos = photos.map(({ id, date, note, ai }) => ({
    photo: numbers.get(id), ...(date ? { worn: date } : {}), ...(note?.trim() ? { note: note.trim() } : {}), ...(ai ? { madeByAI: true } : {}),
  }))
  context.question = question.trim()

  const text = JSON.stringify(context)
  if (text.length > MAX_TEXT) throw problem('TOO_MUCH')
  for (const [where, part] of [['question', context.question], ['note', context.photos], ['about', [context.aboutMe, context.remembered]], ['earlier', context.earlier]]) {
    if (KEY_INSIDE.test(JSON.stringify(part))) throw problem('SECRET', { where })
  }
  const rules = instructions({ remember })
  // Everything a person or an earlier reply wrote travels in one user message.
  // Nothing returns as the assistant's own words, and there are no tools.
  const body = JSON.stringify({
    model: MODEL, store: false, stream: true, max_output_tokens: MAX_OUTPUT, reasoning: { effort: 'low' }, instructions: rules,
    input: [{ role: 'user', content: [{ type: 'input_text', text }, ...photos.flatMap(({ id, date, image }) => [
      { type: 'input_text', text: 'Photo ' + numbers.get(id) + (date ? ', ' + date : ', no date') },
      { type: 'input_image', image_url: image, detail: 'high' },
    ])] }],
  })
  const tokens = textTokens(rules + text) + photos.reduce((sum, photo) => sum + photoTokens(photo) + 15, 0)
  return {
    body, remember: remember === true, known: about?.memories ?? [],
    // All the person wrote in this conversation, to judge a memory suggestion.
    said: [...earlier.filter(message => message.role === 'user').map(message => message.text), context.question].join('\n'),
    context, // the text that is sent, for a preview
    leftOut: earlier.length - kept.length, // older messages the AI will not see
    estimate: estimate(tokens),
  }
}
