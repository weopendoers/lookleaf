// Builds one picture request and says what it costs. Pure: it sends nothing.
import { moneyText, textTokens } from './models.mjs'
import { inspirationPrompt, outfitPrompt } from './picture-instructions.mjs'
import { pictureProblem } from './picture-problems.mjs'
import { KEY_INSIDE } from './request.mjs'

// Fixed by the owner on 2026-12-26 after the check in docs/ai-pictures.md. The
// cheaper model made larger people slimmer, so personal photos never use it.
// `grid` describes output tokens, see outputTokens.
const SETTINGS = {
  outfit: { model: 'gpt-image-2.6-sunburst', quality: 'medium', complexity: 'low', grid: size => 1901 * ratio(size) },
  inspiration: { model: 'gpt-image-2.5-flare', quality: 'low', grid: size => 16 * Math.round(16 * ratio(size)) },
}
// US dollars per million tokens, the same for both models. Checked on 2026-12-26
// at https://developers.openai.com/api/docs/pricing
const PRICE = { text: 5, image: 8, output: 30 }
export const MAX_WISH = 1000
export const MAX_ABOUT = 8000 // characters. About $0.04 if all of them are Chinese.
const PICTURE_SIZE = { width: 1152, height: 1536 } // for inspiration
const LONG_SIDE = 1536, STEP = 16
const MAX_IMAGE = 6_000_000
const MAX_PHOTO_TOKENS = 1536
const JPEG = /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/

const ratio = ({ width, height }) => Math.min(width, height) / Math.max(width, height)

// The size of the result, and of the copy that is sent: the photo's own shape,
// 1,536 pixels long, both sides in the steps of 16 that OpenAI accepts.
export function pictureSize({ width, height }) {
  if (![width, height].every(side => Number.isFinite(side) && side > 0)) throw pictureProblem('PHOTO')
  const scale = LONG_SIDE / Math.max(width, height)
  const [w, h] = [width, height].map(side => Math.round(side * scale / STEP) * STEP)
  if (Math.max(w, h) > 3 * Math.min(w, h)) throw pictureProblem('SHAPE')
  return { width: w, height: h }
}
const validSize = size => {
  try { const same = pictureSize(size); return same.width === size.width && same.height === size.height } catch { return false }
}

// OpenAI's table gives two sizes. This rule reproduces both and the size that
// was measured, within 0.3 percent. Other sizes are an estimate.
export const outputTokens = (kind, size) =>
  Math.ceil(SETTINGS[kind].grid(size) * (2e6 + size.width * size.height) / 4e6)

const cost = ({ text, image, output }) => (text * PRICE.text + image * PRICE.image + output * PRICE.output) / 1e6

// kind  'outfit' or 'inspiration'
// size  {width, height} of the photo from copyForPicture, for an outfit
// wish  what is written so far. A long one costs a little more, so ask again as
//       the person types.
// about as for buildInspiration
// Returns {cost, text}.
export function estimatePicture(kind, { size = PICTURE_SIZE, wish = '', about = null } = {}) {
  const outfit = kind === 'outfit'
  const dollars = cost({ text: textTokens(outfit ? outfitPrompt(wish) : inspirationPrompt(wish, aboutText(about))),
    image: outfit ? MAX_PHOTO_TOKENS : 0, output: outputTokens(kind, size) * 1.01 })
  return { cost: dollars, text: 'About ' + moneyText(dollars) }
}

// After the picture. null if OpenAI reported nothing that makes sense.
export function readPictureUsage(kind, usage) {
  const input = usage?.input_tokens, output = usage?.output_tokens
  const { text_tokens: text, image_tokens: image } = usage?.input_tokens_details ?? {}
  if (![input, output, text, image].every(value => Number.isSafeInteger(value) && value >= 0) || text + image !== input) return null
  return { model: SETTINGS[kind].model, input, output, cost: cost({ text, image, output }) }
}

function body(kind, prompt, { width, height }, more) {
  const { model, quality, complexity } = SETTINGS[kind]
  return JSON.stringify({ model, quality, ...(complexity ? { complexity } : {}), size: width + 'x' + height, n: 1,
    output_format: 'jpeg', output_compression: 90, moderation: 'auto', prompt, ...more })
}
function checkWish(wish) {
  if (typeof wish !== 'string' || !wish.trim()) throw pictureProblem('WISH')
  if (wish.length > MAX_WISH) throw pictureProblem('LONG_WISH')
  if (KEY_INSIDE.test(wish)) throw pictureProblem('SECRET')
  return wish.trim()
}

// The part of the request that comes from About Me, for a preview too.
export const aboutText = about => [about?.text, ...(about?.memories ?? [])].map(part => part?.trim()).filter(Boolean).join('\n')

// about  {text, memories: [text]} as for buildRequest, only if the person lets
//        AI use About Me here. Otherwise null, and nothing of it is sent.
export function buildInspiration({ wish, about = null }) {
  const asked = checkWish(wish), known = aboutText(about)
  if (known.length > MAX_ABOUT) throw pictureProblem('LONG_ABOUT')
  if (KEY_INSIDE.test(known)) throw pictureProblem('SECRET_ABOUT')
  return { path: 'generations', body: body('inspiration', inspirationPrompt(asked, known), PICTURE_SIZE) }
}

// photo      from copyForPicture, with its mark. Without the mark it is refused
// confirmed  {self: true, adult: true}: the photo shows the person who asks, and
//            that person is an adult. Anything else is no confirmation.
export function buildOutfit({ wish, photo, confirmed }) {
  if (confirmed?.self !== true || confirmed?.adult !== true) throw pictureProblem('CONFIRM')
  const asked = checkWish(wish)
  if (photo?.ai) throw pictureProblem('ORIGINAL')
  if (photo?.ai !== false || typeof photo.image !== 'string' || photo.image.length > MAX_IMAGE || !JPEG.test(photo.image) || !validSize(photo)) throw pictureProblem('PHOTO')
  // Without store: false, OpenAI may keep an edit for 30 days to continue it.
  return { path: 'edits', body: body('outfit', outfitPrompt(asked), photo, { store: false, images: [{ image_url: photo.image }] }) }
}
