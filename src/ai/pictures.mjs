// Makes one picture with the person's own key. One call sends at most one
// picture request, and nothing is ever sent again by itself.
import { checkKey } from './ask.mjs'
import { pictureProblem, pictureRefusal } from './picture-problems.mjs'
import { buildInspiration, buildOutfit, readPictureUsage } from './picture-request.mjs'
import { KEY } from './request.mjs'

export { copyForPicture } from './picture-photo.mjs'
export { estimatePicture } from './picture-request.mjs'

export const PICTURES = 'https://api.openai.com/v1/images/'
export const AI_LABEL = 'Made by AI'
export const AI_NOTE = 'Not a guide to fit. Face and body may differ.'
const LIMIT = 180_000 // ms for the whole answer. OpenAI says up to two minutes.
const MAX_ANSWER = 16_000_000 // bytes. Pictures here are about one million.
const STOPPED = Symbol('stopped')
class Failure extends Error { constructor(problem) { super(problem.message); this.problem = problem } }
const failed = code => new Failure(pictureProblem(code))

// A complete JPEG that really opens. The browser gives its size.
async function readPicture(answer, kind, decode, wait) {
  let bytes
  try { bytes = Uint8Array.from(atob(answer.data[0].b64_json), letter => letter.charCodeAt(0)) } catch { throw failed('BROKEN') }
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) throw failed('BROKEN')
  const blob = new Blob([bytes], { type: 'image/jpeg' })
  const opened = await wait(decode(blob).catch(() => null))
  if (!opened) throw failed('BROKEN')
  const { width, height } = opened
  opened.close()
  return { blob, width, height, ai: true, kind }
}

async function readAnswer(response, wait) {
  if (!response.body) return null
  const reader = response.body.getReader(), decoder = new TextDecoder()
  let text = '', size = 0
  try {
    for (;;) {
      const { done, value } = await wait(reader.read())
      if (done) break
      size += value.length
      if (size > MAX_ANSWER) throw failed('BROKEN')
      text += decoder.decode(value, { stream: true })
    }
  } finally { reader.cancel().catch(() => {}) }
  try { return JSON.parse(text + decoder.decode()) } catch { return null }
}

// Always resolves to
//   state    done | refused (safety check) | stopped | failed
//   picture  {blob, width, height, ai: true, kind}, only when done
//   usage    {model, input, output, cost}, or null if unknown
//   problem  what to tell the person, for refused and failed
//   sent     false if nothing left this device
async function make(kind, build, key, { signal, fetch = globalThis.fetch, decode = blob => createImageBitmap(blob), limit = LIMIT } = {}) {
  let usage = null, sent = false
  const end = (state, more) => ({ state, picture: null, usage, sent, problem: null, ...more })
  let request
  try { request = build() }
  catch (error) { if (error?.code) return end('failed', { problem: error }); throw error }
  if (typeof key !== 'string' || !KEY.test(key)) return end('failed', { problem: pictureProblem('KEY') })
  if (signal?.aborted) return end('stopped')

  const link = new AbortController()
  const stop = () => link.abort(STOPPED)
  const timer = setTimeout(() => link.abort(failed('LATE')), limit)
  const cutOff = new Promise((_, reject) => link.signal.addEventListener('abort', () => reject(link.signal.reason), { once: true }))
  cutOff.catch(() => {})
  const wait = promise => Promise.race([promise, cutOff])
  signal?.addEventListener('abort', stop, { once: true })
  try {
    sent = true
    let response
    try {
      response = await wait(fetch(PICTURES + request.path, { method: 'POST', body: request.body, signal: link.signal,
        credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer',
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' } }))
    } catch {
      if (link.signal.aborted) throw link.signal.reason
      // A browser may hide OpenAI's refusal of a key, see docs/ai.md. This check
      // is free and sends only the key. The picture is not asked for again.
      const reason = await wait(checkKey(key, { signal: link.signal, fetch }).catch(() => null))
      throw failed(reason?.code === 'KEY_REFUSED' ? 'KEY_REFUSED' : 'OFFLINE')
    }
    let answer
    try { answer = await readAnswer(response, wait) }
    catch (error) {
      if (link.signal.aborted) throw link.signal.reason
      if (response.ok) throw error instanceof Failure ? error : failed('BROKEN')
    }
    if (!response.ok) throw new Failure(pictureRefusal(response.status, answer?.error))
    usage = readPictureUsage(kind, answer?.usage)
    const picture = await readPicture(answer, kind, decode, wait)
    if (link.signal.aborted) throw link.signal.reason
    return end('done', { picture })
  } catch (error) {
    if (error === STOPPED) return end('stopped')
    if (!(error instanceof Failure)) throw error // a mistake in this app
    return end(error.problem.code === 'BLOCKED' ? 'refused' : 'failed', { problem: error.problem })
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
    link.abort(STOPPED) // ends the connection in every case
  }
}

// options: {signal, fetch, decode, limit}
// about: {text, memories}, only if the person lets AI use About Me, or null.
export const createInspiration = ({ wish, about = null }, key, options) =>
  make('inspiration', () => buildInspiration({ wish, about }), key, options)

// photo from copyForPicture, confirmed {self: true, adult: true}. Without both,
// nothing is sent.
export const changeOutfit = ({ wish, photo, confirmed }, key, options) =>
  make('outfit', () => buildOutfit({ wish, photo, confirmed }), key, options)
