// A wish for a picture by AI: other clothes on the person's own photo, or an
// idea without one. What it says before it is sent, and what is sent.
import { OPENAI_KEEPS } from '../../ai/notice.mjs'
import { copyForPicture, estimatePicture } from '../../ai/pictures.mjs'
import { inspirationPrompt, outfitPrompt } from '../../ai/picture-instructions.mjs'
import { aboutText, pictureSize } from '../../ai/picture-request.mjs'
import { preference, setPreference } from '../../journal/edit.mjs'
import { failure } from '../../journal/model.mjs'
import { button, checkbox, element, group, problem, run, submit } from '../../ui.mjs'
import { aboutMe, photoBlob } from './prepare.mjs'
import { sendDialog, sentPictures, sentWords, words } from './review.mjs'

// The assistant names these two buttons, see instructions.mjs.
export const OUTFIT = 'Try on other clothes', IDEA = 'Show me an idea'
export const IDEA_HINT = 'Shows clothes only, not you.'
// Stays by the wish, because the confirmation is asked for only once.
export const OWN_PHOTOS = 'Use only a clear photo of yourself, head to toe.'
export const nameOf = photo => photo ? OUTFIT : IDEA
export const EXAMPLES = photo => photo ? ['Something warmer', 'For dinner'] : ['A rainy day at the office', 'A summer wedding']

// What goes along from About Me, or null. Only with an idea, never with a photo.
// use: whether the person lets it.
export const aboutFor = (store, photo, use) => use && !photo ? aboutMe(store.get()) : null

// The expected cost, such as “about $0.055”. photo: null for an idea. A long
// wish and About Me cost more. about: from aboutFor.
export function costOf(photo, wish, about) {
  try { return estimatePicture(photo ? 'outfit' : 'inspiration', { wish, about, ...(photo ? { size: pictureSize(photo) } : {}) }).text.replace('About', 'about') }
  catch { return '' } // An impossible shape. copyForPicture explains it.
}

// What goes out for a wish. copy: from copyOf. about: from aboutFor.
async function wishDialog(title, { signal }, { photo, copy, wish, about }) {
  const { dialog, open, fill } = sendDialog(title, signal)
  dialog.classList.add('wish-notice')
  const cost = costOf(photo, wish, about), asked = wish.trim() || '…', lines = photo ?
    ['The whole photo and your wish go to OpenAI, the company behind the AI. Your original stays.', 'Your face and body may look different. Not a guide to fit.'] :
    [(about ? 'Your wish and About Me go' : 'Your wish goes') + ' to OpenAI, the company behind the AI. No photo is sent.']
  lines.push('OpenAI charges you' + (cost ? ' ' + cost + '.' : ' for it.'))
  // The photo is among the words, so that all of it fits on a phone.
  const content = [group('wish-what', copy && await sentPictures([copy.image], signal), ...lines.map(line => element('p', line))), element('p', OPENAI_KEEPS, 'hint')]
  return { dialog, open, fill, content, all: words(...sentWords((about ? 'Your wish and About Me' : 'Your wish') + ', inside the fixed instructions for the AI', photo ? outfitPrompt(asked) : inspirationPrompt(asked, aboutText(about)))) }
}
export async function showWish(app, what) {
  const { dialog, open, fill, content, all } = await wishDialog('What goes to OpenAI', app, what)
  fill([...content, all], [group('row foot', button('Close', () => dialog.close()))])
  await open()
}

// Resolves to true if the person wants to go on. Whoever changes a photo has to
// say that it shows them and that they are an adult. pictureNotice is false only
// after that, and Settings can ask for it again.
export async function agree(app, what) {
  const { store, signal } = app, { photo } = what, name = photo ? 'pictureNotice' : 'askBeforeSending'
  if (!preference(store.get(), name)) return true
  const { dialog, open, fill, content, all } = await wishDialog(photo ? 'Let AI change your photo?' : 'Send this to OpenAI?', app, what), report = problem()
  const tick = photo ? checkbox('Every photo that I change this way shows me, and I am an adult.', false, 'Tick this to go on. Asked only once.') : checkbox('Don’t ask again', false, 'You can turn this question back on in Settings.')
  const go = submit('Make picture')
  if (photo) {
    const allow = () => { go.disabled = !tick.box.checked }
    tick.box.addEventListener('change', allow)
    allow()
  }
  // The button waits for the tick, so the two stay together.
  fill([...content, all], [group('foot stack', tick.row, report.node, group('row', go, button('Not now', () => dialog.close())))], () => run(go, '', report, async () => {
    if (tick.box.checked) await store.update((journal, clock) => setPreference(journal, clock, name, false))
    dialog.close('go')
  }))
  return await open() === 'go' && !signal.aborted
}

// The copy that is sent, or null for an idea.
export async function copyOf(app, photo, conversation) {
  if (!photo) return null
  const blob = await photoBlob(app, photo, conversation)
  if (!blob) throw failure('PHOTO_MISSING', 'This photo is not on this device.')
  return copyForPicture(blob, { ai: photo.ai === true, signal: app.signal })
}
